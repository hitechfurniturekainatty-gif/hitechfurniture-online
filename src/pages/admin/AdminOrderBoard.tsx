import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarClock, ClipboardList, IndianRupee, Loader2, PackageSearch, RefreshCw } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatINR } from "@/lib/brand";
import { indiaDateKey } from "@/lib/deliveryPlanning";
import {
  deliveryBucket, isWaiting, itemState, STATE_LABEL,
  type BoardItem, type BoardJob, type BoardSupplierOrder, type ItemState,
} from "@/lib/orderBoard";

// Order Board: one page that answers, salesman by salesman, which order still waits on an
// item, which creditor piece has not reached the shop, what each customer still owes and
// which day each order goes out. Nothing here changes data; every row links to its quotation.

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- some tables are newer than the generated types
const db = supabase as any;

type Quote = {
  id: string; quotation_id: string | null; party_name: string | null; party_place: string | null; party_phone: string | null;
  created_by: string | null; salesperson_name: string | null; expected_delivery_date: string | null;
  total: number | null; advance_amount: number | null; status: string | null; commercial_status: string | null; pipeline_stage: number | null;
};
type Kind = "deliver" | "follow" | "done";
type Row = {
  q: Quote & { delivered_at?: string | null }; salesman: string; isOrder: boolean; kind: Kind; balance: number; bucket: ReturnType<typeof deliveryBucket>;
  items: { item: BoardItem; state: ItemState; supplier?: string; expected_on?: string; lateDays?: number }[];
};
type Show = Kind;
const READY: ItemState[] = ["in_stock", "arrived", "made", "delivered"];

const CLOSED = ["cancelled", "lost", "rejected", "delivered", "completed", "closed"];
const confirmed = (q: Quote) => ["finalized", "delivered", "completed"].includes(q.status ?? "")
  || ["confirmed", "delivered", "payment_pending", "closed"].includes(q.commercial_status ?? "")
  || (q.pipeline_stage ?? 1) >= 5;
const fmt = (d: string | null | undefined) => d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "No date";
const CUSTOM_PREFIX = /^\s*custom\s*[-–:]?\s*/i;
const itemName = (i: BoardItem) => (i.description ?? "Item").replace(CUSTOM_PREFIX, "").trim() || "Item";

const CHIP: Record<ItemState, string> = {
  delivered: "border-muted bg-muted text-muted-foreground",
  in_stock: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  arrived: "border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-100",
  made: "border-emerald-300 bg-emerald-100 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-100",
  with_creditor: "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200",
  creditor_late: "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200",
  not_ordered: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
};

function DateTag({ bucket, date }: { bucket: Row["bucket"]; date: string | null }) {
  const cls = bucket === "passed" ? "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-200"
    : bucket === "today" ? "bg-primary text-primary-foreground"
      : bucket === "week" ? "bg-sky-100 text-sky-900 dark:bg-sky-950/50 dark:text-sky-200"
        : "bg-muted text-muted-foreground";
  const word = bucket === "passed" ? `Date passed · ${fmt(date)}` : bucket === "today" ? "Delivery today" : bucket === "none" ? "No delivery date" : `Delivery ${fmt(date)}`;
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{word}</span>;
}

function Tile({ icon: Icon, label, value, tone }: { icon: typeof AlertTriangle; label: string; value: string; tone: string }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground"><Icon className={`h-4 w-4 ${tone}`} />{label}</div>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export default function AdminOrderBoard() {
  const today = indiaDateKey();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState<Show>("deliver");
  const [who, setWho] = useState<string>("all");

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const qRes = await db.from("quotations")
        .select("id, quotation_id, party_name, party_place, party_phone, created_by, salesperson_name, expected_delivery_date, total, advance_amount, status, commercial_status, pipeline_stage")
        .is("deleted_at", null).is("delivered_at", null)
        .not("status", "in", `(${CLOSED.join(",")})`)
        .order("expected_delivery_date", { ascending: true, nullsFirst: false })
        .limit(500);
      if (qRes.error) throw qRes.error;
      // Completed: delivered or closed orders from the last 60 days, newest first.
      const doneRes = await db.from("quotations")
        .select("id, quotation_id, party_name, party_place, party_phone, created_by, salesperson_name, expected_delivery_date, total, advance_amount, status, commercial_status, pipeline_stage, delivered_at")
        .is("deleted_at", null).not("delivered_at", "is", null).gte("delivered_at", new Date(Date.now() - 60 * 86_400_000).toISOString())
        .order("delivered_at", { ascending: false }).limit(200);
      if (doneRes.error) throw doneRes.error;
      const doneIds = new Set(((doneRes.data ?? []) as Quote[]).map((q) => q.id));
      const quotes = [...(qRes.data ?? []) as Quote[], ...((doneRes.data ?? []) as Quote[])].filter((q, i, a) => a.findIndex((x) => x.id === q.id) === i);
      const ids = quotes.map((q) => q.id);
      const people = [...new Set(quotes.map((q) => q.created_by).filter(Boolean))] as string[];
      const none = Promise.resolve({ data: [], error: null });
      const [itemsRes, soRes, jobRes, recRes, profRes] = await Promise.all([
        ids.length ? db.from("quotation_items").select("id, quotation_id, description, quantity, fulfillment_route, stock_decision, product_id, delivered_at").in("quotation_id", ids) : none,
        ids.length ? db.from("supplier_orders").select("quotation_id, quotation_item_id, supplier_name, status, progress, expected_on, planned_delivery_on").in("quotation_id", ids) : none,
        ids.length ? db.from("job_work_orders").select("quotation_id, item_ids, status, warehouse_status").in("quotation_id", ids).is("deleted_at", null) : none,
        ids.length ? db.from("receivables").select("quotation_id, pending_amount").eq("source", "quotation").is("closed_at", null).in("quotation_id", ids) : none,
        people.length ? db.from("profiles").select("user_id, display_name").in("user_id", people) : none,
      ]);
      for (const r of [itemsRes, soRes, jobRes, recRes, profRes]) if (r.error) throw r.error;
      const names = new Map(((profRes.data ?? []) as { user_id: string; display_name: string | null }[]).map((p) => [p.user_id, p.display_name]));
      const ledger = new Map<string, number>();
      for (const r of (recRes.data ?? []) as { quotation_id: string; pending_amount: number }[]) ledger.set(r.quotation_id, (ledger.get(r.quotation_id) ?? 0) + Number(r.pending_amount || 0));
      const itemsBy = new Map<string, (BoardItem & { quotation_id: string })[]>();
      for (const i of (itemsRes.data ?? []) as (BoardItem & { quotation_id: string })[]) itemsBy.set(i.quotation_id, [...(itemsBy.get(i.quotation_id) ?? []), i]);
      const orders = (soRes.data ?? []) as (BoardSupplierOrder & { quotation_id: string | null })[];
      const jobs = (jobRes.data ?? []) as (BoardJob & { quotation_id: string | null })[];

      setRows(quotes.map((q) => {
        const isOrder = confirmed(q);
        const qOrders = orders.filter((o) => o.quotation_id === q.id);
        const qJobs = jobs.filter((j) => j.quotation_id === q.id);
        const items = (itemsBy.get(q.id) ?? []).map((item) => ({ item, ...itemState(item, qOrders, qJobs, today) }));
        const balance = ledger.has(q.id) ? ledger.get(q.id)! : Math.max(Number(q.total ?? 0) - Number(q.advance_amount ?? 0), 0);
        const salesman = q.salesperson_name?.trim() || (q.created_by ? names.get(q.created_by) : null) || "Not assigned";
        const kind: Kind = doneIds.has(q.id) ? "done" : isOrder ? "deliver" : "follow";
        return { q, salesman, isOrder, kind, balance, bucket: deliveryBucket(q.expected_delivery_date, today), items };
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the board.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const salesmen = useMemo(() => [...new Set(rows.map((r) => r.salesman))].sort(), [rows]);
  const visible = useMemo(() => rows.filter((r) =>
    r.kind === show && (who === "all" || r.salesman === who)), [rows, show, who]);

  const stats = useMemo(() => {
    const orders = rows.filter((r) => r.kind === "deliver" && (who === "all" || r.salesman === who));
    return {
      passed: orders.filter((r) => r.bucket === "passed").length,
      week: orders.filter((r) => r.bucket === "today" || r.bucket === "week").length,
      waiting: orders.reduce((n, r) => n + r.items.filter((i) => isWaiting(i.state)).length, 0),
      late: orders.reduce((n, r) => n + r.items.filter((i) => i.state === "creditor_late").length, 0),
      balance: orders.reduce((n, r) => n + r.balance, 0),
    };
  }, [rows, who]);

  const counts = useMemo(() => {
    const mine = rows.filter((r) => who === "all" || r.salesman === who);
    return { deliver: mine.filter((r) => r.kind === "deliver").length, follow: mine.filter((r) => r.kind === "follow").length, done: mine.filter((r) => r.kind === "done").length };
  }, [rows, who]);

  const groups = useMemo(() => {
    const rank = { passed: 0, today: 1, week: 2, later: 3, none: 4 } as const;
    const m = new Map<string, Row[]>();
    for (const r of visible) m.set(r.salesman, [...(m.get(r.salesman) ?? []), r]);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, list]) => ({
      name,
      list: list.sort((a, b) => Number(b.isOrder) - Number(a.isOrder) || rank[a.bucket] - rank[b.bucket] || (a.q.expected_delivery_date ?? "").localeCompare(b.q.expected_delivery_date ?? "")),
    }));
  }, [visible]);

  const chip = (k: Show, label: string) => (
    <Button key={k} size="sm" variant={show === k ? "default" : "outline"} className="h-8" onClick={() => setShow(k)}>{label}</Button>
  );

  return (
    <AdminShell>
      <div className="space-y-4">
        <div className="admin-page-head flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="admin-accent-tile admin-accent-blush flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><ClipboardList className="h-5 w-5" /></div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl">Order Board</h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                ഓരോ salesman-ന്റെയും order ഒറ്റ നോട്ടത്തിൽ: ഏത് സാധനം ഇനി വരാനുണ്ട്, ഏത് creditor-ന്റെ അടുത്താണ്, customer എത്ര തരാനുണ്ട്, ഏത് ദിവസം delivery.
              </p>
            </div>
          </div>
          <Button variant="outline" onClick={() => void load()} disabled={loading}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <><RefreshCw className="mr-2 h-4 w-4" />Refresh</>}</Button>
        </div>

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Tile icon={AlertTriangle} tone="text-red-600" label="Delivery date passed" value={String(stats.passed)} />
          <Tile icon={CalendarClock} tone="text-sky-600" label="Going out this week" value={String(stats.week)} />
          <Tile icon={PackageSearch} tone="text-amber-600" label={stats.late ? `Items still to come · ${stats.late} late` : "Items still to come"} value={String(stats.waiting)} />
          <Tile icon={IndianRupee} tone="text-emerald-700" label="Balance to collect" value={formatINR(stats.balance)} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {chip("deliver", `To deliver (${counts.deliver})`)}{chip("follow", `To follow up (${counts.follow})`)}{chip("done", `Completed (${counts.done})`)}
          <select aria-label="Salesman" className="ml-auto h-8 rounded-md border bg-background px-2 text-sm" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="all">All salesmen</option>
            {salesmen.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        {error && <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        {loading && rows.length === 0 && <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}
        {!loading && !error && groups.length === 0 && <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
          {show === "deliver" ? "Deliver ചെയ്യാനുള്ള order ഒന്നുമില്ല. Advance കിട്ടി confirm ആയ quotation ഇവിടെ വരും." : show === "follow" ? "Follow up ചെയ്യാനുള്ള quotation ഒന്നുമില്ല." : "കഴിഞ്ഞ 60 ദിവസത്തിൽ deliver ചെയ്തത് ഒന്നുമില്ല."}
        </p>}

        {groups.map(({ name, list }) => {
          const owed = list.filter((r) => r.isOrder).reduce((n, r) => n + r.balance, 0);
          const waiting = list.reduce((n, r) => n + r.items.filter((i) => isWaiting(i.state)).length, 0);
          return (
            <section key={name} className="space-y-2">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b pb-1">
                <h2 className="text-lg font-semibold">{name}</h2>
                <span className="text-sm text-muted-foreground">{list.length} {show === "done" ? "done" : "open"} · {waiting} item{waiting === 1 ? "" : "s"} to come · {formatINR(owed)} to collect</span>
              </div>
              {list.map((r) => (
                <div key={r.q.id} className="rounded-xl border bg-card p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/admin/quotations/${r.q.id}`} className="font-medium text-primary hover:underline">{r.q.party_name ?? "Customer"}</Link>
                    <span className="text-sm text-muted-foreground">{[r.q.quotation_id, r.q.party_place].filter(Boolean).join(" · ")}</span>
                    
                    <span className="ml-auto flex flex-wrap items-center gap-2">
                      {r.kind === "done"
                        ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">Delivered {fmt(r.q.delivered_at ?? null)}</span>
                        : <DateTag bucket={r.bucket} date={r.q.expected_delivery_date} />}
                      {r.kind === "deliver" && r.items.length > 0 && (() => {
                        const ready = r.items.filter((i) => READY.includes(i.state)).length;
                        return ready === r.items.length
                          ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">All items ready</span>
                          : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">{ready} of {r.items.length} ready</span>;
                      })()}
                      {r.kind === "done" ? null : r.isOrder
                        ? <span className={`text-sm font-semibold tabular-nums ${r.balance > 0 ? "" : "text-emerald-700"}`}>{r.balance > 0 ? `Balance ${formatINR(r.balance)}` : "Fully paid"}</span>
                        : <span className="text-sm tabular-nums text-muted-foreground">Quote {formatINR(Number(r.q.total ?? 0))}</span>}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {r.items.length === 0 && <span className="text-xs text-muted-foreground">No items on this quotation yet.</span>}
                    {r.items.map(({ item, state, supplier, expected_on, lateDays, plannedDeliveryOn }) => (
                      <span key={item.id} className={`rounded-md border px-2 py-1 text-xs ${CHIP[state]}`}>
                        <span className="font-medium">{itemName(item)}{Number(item.quantity ?? 1) > 1 ? ` × ${Number(item.quantity)}` : ""}</span>
                        {" · "}
                        {state === "with_creditor" ? `${supplier}, by ${fmt(expected_on)}`
                          : state === "creditor_late" ? `${supplier}, ${lateDays} day${lateDays === 1 ? "" : "s"} late`
                            : state === "arrived" && plannedDeliveryOn ? STATE_LABEL[state] + " · delivery planned " + fmt(plannedDeliveryOn)
                            : STATE_LABEL[state]}
                      </span>
                    ))}
                  </div>
                  {r.items.some((i) => ["not_ordered", "creditor_late", "with_creditor", "arrived"].includes(i.state)) && (
                    <Link to={`/admin/supplier-orders?q=${r.q.id}`} className="mt-2 inline-block text-xs font-medium text-primary hover:underline">Open in Supplier Orders →</Link>
                  )}
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </AdminShell>
  );
}
