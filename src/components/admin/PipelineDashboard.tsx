import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { journeyStep } from "@/components/admin/QuotationJourney";
import { leadSourceLabel } from "@/lib/leadSource";
import { HUBS, ROUTES, nodeById, type NodeId, type PipelineRoute, type RouteKey } from "@/lib/pipelineRoutes";
import { cn } from "@/lib/utils";
import { SectionErrorBoundary } from "@/components/AppErrorBoundary";
import { ArrowDown, ArrowRight, ChevronDown } from "lucide-react";

type Item = { id: string; label: string; sub?: string; to: string };
type Waiting = { key: string; label: string; count: number; to: string; tone: "red" | "amber" | "teal" };
type Activity = { id: string; title: string; body: string | null; created_at: string };
export type PipelineLive = {
  items: Partial<Record<NodeId, Item[]>>;
  counts: Partial<Record<NodeId, number>>;
  sources: { source: string; count: number }[];
  waiting: Waiting[];
  activity: Activity[];
  loaded: boolean;
};

const todayKey = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const shortDate = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/**
 * Live state of the pipeline, worked out with the same rules the app uses:
 * the quotation progress bar (journeyStep), lead status, check-round calls,
 * supplier order dates and the app's own pipeline notifications.
 */
export function usePipelineLive(): PipelineLive {
  const [live, setLive] = useState<PipelineLive>({ items: {}, counts: {}, sources: [], waiting: [], activity: [], loaded: false });
  useEffect(() => {
    let alive = true;
    (async () => {
      const db = supabase as any;
      const [qs, ls, so, pn] = await Promise.all([
        db.from("quotations").select("id,quotation_id,party_name,party_place,status,commercial_status,pipeline_stage,confirmed_at,delivered_at,billed_at,document_type,expected_delivery_date,updated_at").is("deleted_at", null).neq("commercial_status", "lead").eq("held_in_lead", false).order("updated_at", { ascending: false }).limit(5000),
        db.from("sales_leads").select("id,lead_code,customer_name,customer_place,status,converted_quotation_id,duplicate_of,next_follow_up_at,source,created_at").is("deleted_at", null).order("created_at", { ascending: false }).limit(5000),
        db.from("supplier_orders").select("id,quotation_id,supplier_name,item_text,expected_on,next_followup_on,received_on,status,details_sent_at").is("received_on", null).limit(5000),
        db.from("pipeline_notifications").select("id,title,body,created_at").order("created_at", { ascending: false }).limit(8),
      ]);
      const items: Partial<Record<NodeId, Item[]>> = {};
      const add = (k: NodeId, it: Item) => { (items[k] ??= []).push(it); };
      const today = todayKey();
      const monthAgo = Date.now() - 30 * 864e5;
      let deliveryLate = 0, readyToBill = 0;
      for (const q of qs.data ?? []) {
        if ((q.document_type ?? "quotation") === "po") continue;
        const st = String(q.status ?? "").toLowerCase();
        const it: Item = { id: q.id, label: q.party_name || "Customer", sub: [q.quotation_id, q.party_place].filter(Boolean).join(" · "), to: `/admin/quotations/${q.id}` };
        if (st === "rejected") { if (new Date(q.updated_at).getTime() >= monthAgo) add("rejected", it); continue; }
        const j = journeyStep(q);
        if (st === "delivered" || j >= 6) { if (q.delivered_at && new Date(q.delivered_at).getTime() >= monthAgo) add("done", it); continue; }
        const node = (["quote", "order", "creditor", "billing", "delivery"] as NodeId[])[Math.max(0, j - 1)] ?? "quote";
        add(node, it);
        if (node === "billing" && !q.billed_at) readyToBill++;
        if (j >= 2 && q.expected_delivery_date && q.expected_delivery_date < today) deliveryLate++;
      }
      const leads = (ls.data ?? []).filter((l: any) => !l.duplicate_of);
      const open = leads.filter((l: any) => ["pending", "contacted"].includes(l.status)); // a lead with a draft waiting behind it is still a lead
      let checked = new Set<string>();
      if (open.length) {
        const f = await db.from("sales_lead_followups").select("lead_id").in("lead_id", open.map((l: any) => l.id)).in("outcome", ["interested", "showroom_visit", "quotation_requested", "measurement_assigned", "measurement_done"]);
        if (!f.error) checked = new Set((f.data ?? []).map((x: any) => x.lead_id));
      }
      let followLate = 0;
      for (const l of open) {
        add(checked.has(l.id) ? "check" : "lead", { id: l.id, label: l.customer_name || "Customer", sub: [l.lead_code, leadSourceLabel(l.source)].filter(Boolean).join(" · "), to: `/admin/leads?open=${l.id}` });
        if (l.next_follow_up_at && new Date(l.next_follow_up_at).getTime() < Date.now()) followLate++;
      }
      for (const l of leads) if (["lost", "cancelled"].includes(l.status) && new Date(l.created_at).getTime() >= monthAgo) add("lost", { id: l.id, label: l.customer_name || "Customer", sub: l.lead_code, to: `/admin/leads?open=${l.id}` });
      const srcMap: Record<string, number> = {};
      for (const l of leads) if (new Date(l.created_at).getTime() >= monthAgo) srcMap[l.source] = (srcMap[l.source] ?? 0) + 1;
      const unsentJobs = new Set((so.data ?? []).filter((s: any) => s.status === "ordered" && !s.details_sent_at).map((s: any) => `${s.quotation_id}|${String(s.supplier_name).trim().toLowerCase()}`)).size;
      const creditorLate = (so.data ?? []).filter((s: any) => (s.next_followup_on || s.expected_on) && (s.next_followup_on || s.expected_on) <= today).length;
      const counts = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v!.length])) as Partial<Record<NodeId, number>>;
      const waiting: Waiting[] = [
        { key: "follow", label: "Lead follow-up സമയം കഴിഞ്ഞു", count: followLate, to: "/admin/leads", tone: "red" as const },
        { key: "check", label: "Check round കാത്തിരിക്കുന്ന leads", count: counts.lead ?? 0, to: "/admin/leads", tone: "amber" as const },
        { key: "unsent", label: "Creditor-ന് details അയച്ചതായി tick ഇല്ല", count: unsentJobs, to: "/admin/supplier-orders?tab=creditor", tone: "amber" as const },
        { key: "creditor", label: "Creditor-നെ ഇന്ന് വിളിക്കണം", count: creditorLate, to: "/admin/supplier-orders?tab=creditor", tone: "red" as const },
        { key: "bill", label: "ബിൽ ചെയ്യാൻ ready", count: readyToBill, to: "/admin/billing", tone: "teal" as const },
        { key: "late", label: "Delivery തീയതി കഴിഞ്ഞ orders", count: deliveryLate, to: "/admin/order-board", tone: "red" as const },
      ].filter((w) => w.count > 0);
      if (!alive) return;
      setLive({
        items, counts, waiting, loaded: true,
        sources: Object.entries(srcMap).map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
        activity: pn.error ? [] : pn.data ?? [],
      });
    })();
    return () => { alive = false; };
  }, []);
  return live;
}

/** One plain sentence per stage for the first screen: who does it, in everyday words. */
const PLAIN: Partial<Record<NodeId, string>> = {
  lead: "Website, Instagram, Facebook, WhatsApp, കടയിൽ വന്നവർ, phone",
  check: "Salesman വിളിച്ച് ആവശ്യം ഉറപ്പിക്കുന്നു",
  quote: "Salesman വില ഇട്ട് customer-ന് അയക്കുന്നു",
  order: "Customer ok പറഞ്ഞു, order ഉറപ്പായി",
  shop: "കടയിലുള്ള സാധനം മാറ്റിവെക്കും",
  creditor: "കടയിൽ ഇല്ലാത്തത് creditor-ക്ക് കൊടുക്കും",
  billing: "എല്ലാം എത്തി, ബിൽ ഉണ്ടാക്കും",
  delivery: "വണ്ടിയിൽ കയറ്റി customer-ന് എത്തിക്കും",
  done: "പണം ഉറപ്പാക്കും, review ചോദിക്കും",
};

type Row = { ids: NodeId[]; arrow?: (on: (k: RouteKey) => boolean) => string };
const ROWS: Row[] = [
  { ids: ["lead"], arrow: (on) => on("lead_direct_quote") ? "വിളിക്കുക (വിളിക്കാതെ നേരെ quotation-ഉം ആകാം)" : "വിളിക്കുക" },
  { ids: ["check"], arrow: () => "ഉറപ്പിച്ചാൽ" },
  { ids: ["quote"], arrow: (on) => on("quote_order_advance") && on("quote_order_no_advance") ? "Customer ok പറഞ്ഞാൽ (advance ഉണ്ടെങ്കിലും ഇല്ലെങ്കിലും)" : on("quote_order_advance") ? "Advance വാങ്ങിയാൽ മാത്രം" : "Advance ഇല്ലാതെ മാത്രം" },
  { ids: ["order"], arrow: (on) => on("order_creditor") ? "കടയിൽ ഉണ്ടെങ്കിൽ 5A, ഇല്ലെങ്കിൽ 5B creditor" : "കടയിലെ stock മാത്രം (creditor വഴി off)" },
  { ids: ["shop", "creditor"], arrow: (on) => on("bill_before_arrival") ? "എല്ലാം എത്തിയാൽ (എത്തും മുമ്പും ബിൽ ആകാം)" : "Creditor എല്ലാം എത്തിച്ച്, Arrived ആയാൽ മാത്രം" },
  { ids: ["billing"], arrow: () => "Billed" },
  { ids: ["delivery"], arrow: () => "Deliver ചെയ്താൽ" },
  { ids: ["done"] },
];

/**
 * First screen of the Pipeline map: the main stages in order, one plain line each,
 * a count, and the arrow to the next stage. Everything else opens only on a tap.
 */
export function SimpleMap({ live, isOn, renderRoute }: { live: PipelineLive; isOn: (k: RouteKey) => boolean; renderRoute: (r: PipelineRoute) => ReactNode }) {
  const [open, setOpen] = useState<NodeId | null>(null);
  return (
    <div className="space-y-0">
      {ROWS.map((row, ri) => (
        <div key={row.ids.join("-")}>
          <div className={cn("grid gap-2", row.ids.length > 1 && "grid-cols-2")}>
            {row.ids.map((id) => {
              const hub = HUBS.find((h) => h.id === id)!;
              const n = nodeById(id);
              const count = live.counts[id] ?? 0;
              const off = ROUTES.filter((r) => (r.from === id || hub.sides.includes(r.from)) && !r.locked && !isOn(r.key)).length;
              const isOpen = open === id;
              return (
                <button key={id} type="button" onClick={() => setOpen(isOpen ? null : id)} aria-expanded={isOpen}
                  className={cn("flex w-full items-center gap-3 rounded-2xl border-2 bg-card p-3 text-left shadow-sm transition-colors", isOpen ? "border-primary" : "border-border")}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: hub.color }}>{hub.code.replace(/^0/, "")}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold leading-tight">{n.title}</span>
                    <span className="block text-xs leading-snug text-muted-foreground">{PLAIN[id]}</span>
                    {off > 0 && <span className="mt-0.5 block text-[11px] text-amber-700">{off} വഴി off</span>}
                  </span>
                  <span className="flex shrink-0 flex-col items-center">
                    <span className={cn("text-xl font-bold leading-none", count ? "text-foreground" : "text-muted-foreground/50")}>{live.loaded ? count : "…"}</span>
                    <ChevronDown className={cn("mt-1 h-4 w-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                  </span>
                </button>
              );
            })}
          </div>
          {open && row.ids.includes(open) && <SectionErrorBoundary resetKey={open}><StageDetail id={open} live={live} renderRoute={renderRoute} /></SectionErrorBoundary>}
          {row.arrow && (
            <div className="flex items-center gap-2 py-1.5 pl-4">
              <ArrowDown className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <span className="text-xs font-medium text-muted-foreground">{row.arrow(isOn)}</span>
            </div>
          )}
        </div>
      ))}
      <p className="pt-2 text-center text-xs text-muted-foreground">ഒരു stage-ൽ തൊട്ടാൽ അതിന്റെ വിവരങ്ങളും വഴികളും തുറക്കും. എണ്ണം = ഇപ്പോൾ ആ stage-ൽ ഉള്ളവർ.</p>
    </div>
  );
}

function StageDetail({ id, live, renderRoute }: { id: NodeId; live: PipelineLive; renderRoute: (r: PipelineRoute) => ReactNode }) {
  const hub = HUBS.find((h) => h.id === id)!;
  const n = nodeById(id);
  const here = [...(live.items[id] ?? []), ...hub.sides.flatMap((s) => (live.items[s] ?? []).map((it) => ({ ...it, sub: `${nodeById(s).title} · ${it.sub ?? ""}` })))];
  const routes = ROUTES.filter((r) => r.from === id || hub.sides.includes(r.from) || (hub.sides.includes(r.to) && r.from !== id));
  const label = "mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";
  return (
    <div className="mt-2 space-y-3 rounded-2xl border bg-muted/30 p-3" style={{ borderColor: hub.color }}>
      <p className="text-sm">{n.what}</p>
      <p className="text-xs text-muted-foreground">ആര്: {n.who}</p>
      {n.screen && <Link to={n.screen.to} className="inline-flex items-center rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">{n.screen.label} തുറക്കുക<ArrowRight className="ml-1 h-4 w-4" /></Link>}
      <div>
        <p className={label}>ഇവിടെ ചെയ്യുന്നത്</p>
        <ol className="grid grid-cols-2 gap-1.5">{hub.steps.map((s, i) => <li key={s} className="rounded-md border bg-background px-2 py-1.5 text-xs"><span className="mr-1 font-mono text-muted-foreground">{i + 1}.</span>{s}</li>)}</ol>
      </div>
      <div>
        <p className={label}>ഇവിടെ നിന്നുള്ള വഴികൾ</p>
        <div className="space-y-1.5">{routes.map((r) => <div key={r.key}>{r.from !== id && <p className="mb-0.5 text-[11px] text-muted-foreground">{nodeById(r.from).title} →</p>}{renderRoute(r)}</div>)}</div>
      </div>
      <div>
        <p className={label}>ഇപ്പോൾ ഈ stage-ൽ{id === "done" ? " (30 ദിവസം)" : ""}</p>
        {here.length ? <ul className="space-y-1">{here.slice(0, 8).map((it) => <li key={it.id}><Link to={it.to} className="flex items-center justify-between gap-2 rounded-md border bg-background px-2 py-1.5 text-sm"><span className="min-w-0 truncate">{it.label}<span className="ml-1 text-xs text-muted-foreground">{it.sub}</span></span><ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /></Link></li>)}{here.length > 8 && <li className="text-xs text-muted-foreground">+{here.length - 8} കൂടി</li>}</ul> : <p className="text-sm text-muted-foreground">ഇപ്പോൾ ഒന്നുമില്ല.</p>}
      </div>
    </div>
  );
}

/** Things someone has to do now, and the latest events. Shown folded, under the map. */
export function WaitingAndActivity({ live }: { live: PipelineLive }) {
  return (
    <details className="rounded-2xl border bg-card p-3">
      <summary className="cursor-pointer text-sm font-semibold">ശ്രദ്ധിക്കേണ്ടത്{live.waiting.length ? ` (${live.waiting.reduce((a, w) => a + w.count, 0)})` : ""} · അവസാനം നടന്നത്</summary>
      <div className="mt-3 space-y-3">
        {live.waiting.length ? <ul className="space-y-1.5">{live.waiting.map((w) => <li key={w.key}><Link to={w.to} className={cn("flex items-center justify-between rounded-md border px-2 py-1.5 text-sm", w.tone === "red" ? "border-red-300 bg-red-50" : w.tone === "amber" ? "border-amber-300 bg-amber-50" : "border-teal-300 bg-teal-50")}><span>{w.label}</span><b>{w.count}</b></Link></li>)}</ul> : <p className="text-sm text-muted-foreground">ഒന്നും വൈകിയിട്ടില്ല.</p>}
        {live.activity.length > 0 && <ul className="space-y-1">{live.activity.map((a) => <li key={a.id} className="flex gap-2 text-xs"><span className="w-24 shrink-0 text-muted-foreground">{shortDate(a.created_at)}</span><span className="min-w-0"><span className="font-medium">{a.title}</span>{a.body ? <span className="block truncate text-muted-foreground">{a.body.split("\n")[0]}</span> : null}</span></li>)}</ul>}
      </div>
    </details>
  );
}
