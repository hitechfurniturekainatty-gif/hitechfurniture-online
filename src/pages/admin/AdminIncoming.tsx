import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { CalendarClock, CheckCircle2, FileDown, Hammer, Loader2, MessageCircle, Phone, RefreshCw, Search, Truck } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { indiaDateKey } from "@/lib/deliveryPlanning";
import { openWhatsAppApp } from "@/lib/whatsapp";
import { downloadBlob } from "@/lib/downloadBlob";
import { firstUrl } from "@/lib/firstUrl";
import { creditorPdfForOrder, sanitizeCreditorWorkPdf } from "@/lib/creditorOrderPdf";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type IncomingRow = {
  kind: "worker" | "supplier"; ref_id: string; job_id: string | null; quotation_id: string | null;
  quotation_code: string | null; party_name: string | null; party_phone: string | null; party_place: string | null;
  item_text: string; qty: number; done_qty: number | null; maker_name: string | null; maker_phone: string | null;
  ordered_on: string | null; due_on: string | null; next_followup_on: string | null; last_followup_on: string | null;
  followup_note: string | null; image_url: string | null; expected_delivery_date: string | null;
};

const shortDate = (v: string | null) => v ? new Date(v + "T12:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "—";
const code = (r: IncomingRow) => (r.quotation_code ?? "").split(" / ")[0] || (r.quotation_id ? "Order" : "Shop stock");

/** What a row needs today: late, call due today, or fine. */
export function incomingState(r: IncomingRow, today: string): "late" | "call" | "ok" {
  if (r.due_on && r.due_on < today) return "late";
  if ((r.next_followup_on && r.next_followup_on <= today) || (r.due_on && r.due_on <= today)) return "call";
  return "ok";
}

/** Message to the worker / supplier. Never the customer's phone, amounts or the customer's delivery date. */
export function makerMessage(r: IncomingRow): string {
  return [
    `Hi ${r.maker_name ?? ""},`.trim(),
    `Hitech Furniture order ${code(r)}:`,
    `${r.item_text} × ${Number(r.qty)}`,
    r.due_on ? `ഞങ്ങളുടെ shop-ൽ എത്തിക്കേണ്ട തീയതി: ${shortDate(r.due_on)}` : null,
    "പണി എവിടെ എത്തി? ഒന്ന് അറിയിക്കാമോ?",
  ].filter(Boolean).join("\n");
}

/** Group rows by quotation, so each quotation shows its own pending items (never mixed with another quotation). */
export type IncomingGroup = { key: string; head: IncomingRow; rows: IncomingRow[]; firstDue: string | null };
export function groupByQuotation(rows: IncomingRow[]): IncomingGroup[] {
  const map = new Map<string, IncomingGroup>();
  for (const r of rows) {
    const key = r.quotation_id ?? `shop-${r.kind}-${r.ref_id}`;
    const g = map.get(key) ?? { key, head: r, rows: [], firstDue: null };
    g.rows.push(r);
    if (r.due_on && (!g.firstDue || r.due_on < g.firstDue)) g.firstDue = r.due_on;
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => (a.firstDue ?? "9999").localeCompare(b.firstDue ?? "9999") || code(a.head).localeCompare(code(b.head)));
}

export default function AdminIncoming() {
  const [rows, setRows] = useState<IncomingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"all" | "today" | "worker" | "supplier">("all");
  const [maker, setMaker] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [follow, setFollow] = useState<{ row: IncomingRow; note: string; next: string; due: string } | null>(null);
  const [arrive, setArrive] = useState<IncomingRow | null>(null);
  const today = indiaDateKey();

  const load = async () => {
    setLoading(true);
    const { data, error } = await db.rpc("items_to_arrive");
    if (error) toast.error(error.message);
    else setRows(((data ?? []) as IncomingRow[]).map((r) => ({ ...r, qty: Number(r.qty), done_qty: r.done_qty == null ? null : Number(r.done_qty) })));
    setLoading(false);
  };
  useEffect(() => { void load(); }, []);

  const makers = useMemo(() => [...new Set(rows.map((r) => r.maker_name).filter(Boolean))].sort() as string[], [rows]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => view === "all" || (view === "today" ? incomingState(r, today) !== "ok" : r.kind === view))
      .filter((r) => !maker || r.maker_name === maker)
      .filter((r) => !q || [r.quotation_code, r.party_name, r.party_phone, r.item_text, r.maker_name].filter(Boolean).join(" ").toLowerCase().includes(q))
      .sort((a, b) => (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999") || code(a).localeCompare(code(b)));
  }, [rows, view, maker, search, today]);
  const dueToday = rows.filter((r) => incomingState(r, today) !== "ok").length;
  const groups = useMemo(() => groupByQuotation(shown), [shown]);
  const quoteCount = useMemo(() => new Set(rows.map((r) => r.quotation_id ?? r.ref_id)).size, [rows]);

  async function saveFollow() {
    if (!follow) return;
    setBusy(follow.row.ref_id);
    const { row, note, next, due } = follow;
    const dueChanged = !!due && due !== row.due_on;
    const res = row.kind === "worker"
      ? await db.rpc("save_job_followup", { p_job_id: row.job_id, p_note: note, p_next: next || null, p_due: dueChanged ? due : null })
      : await db.from("supplier_orders").update({ followup_note: note.trim() || null, next_followup_on: next || null, last_followup_on: today, ...(dueChanged ? { expected_on: due } : {}) }).eq("id", row.ref_id);
    setBusy(null);
    if (res.error) return toast.error(res.error.message);
    toast.success([dueChanged ? `Due date now ${shortDate(due)}.` : null, next ? `Next call on ${shortDate(next)}.` : null].filter(Boolean).join(" ") || "Follow-up saved.");
    setFollow(null); void load();
  }

  async function markArrived() {
    if (!arrive) return;
    const row = arrive;
    setBusy(row.ref_id);
    const res = row.kind === "worker"
      ? await db.rpc("mark_job_item_arrived", { p_job_item_id: row.ref_id })
      : await db.from("supplier_orders").update({ status: "received" }).eq("id", row.ref_id).eq("status", "ordered");
    setBusy(null);
    if (res.error) return toast.error(res.error.message);
    toast.success("Arrived. It now shows in Warehouse as ready, and in Billing once the whole order is in.");
    setArrive(null); void load();
  }

  /** One PDF per maker per quotation: everything given to them on that order, photos and notes included. */
  async function makerPdf(r: IncomingRow) {
    if (!r.quotation_id) return toast.info("Shop stock purchase: no order PDF.");
    setBusy("pdf-" + r.ref_id);
    try {
      const { generateJobWorkPdf } = await import("@/lib/quotationPdf");
      let blob: Blob; let name: string;
      if (r.kind === "supplier") {
        const { data, error } = await db.from("supplier_orders")
          .select("quotation_id,quotation_item_id,supplier_name,status,qty,expected_on,ordered_on,note,item_text,quotations(quotation_id),quotation_items(description,item_notes,item_image_url,measurement,measurement_image_url,catalog_text,catalog_image_url,sketch_url,site_photos,fulfillment_route,stock_decision,display_order)")
          .eq("quotation_id", r.quotation_id).in("status", ["ordered", "received"]);
        if (error) throw new Error(error.message);
        const info = creditorPdfForOrder(data ?? [], r.maker_name ?? "", r.quotation_id);
        blob = await generateJobWorkPdf(info); name = info.worker_name;
      } else {
        const { data: job } = await db.from("job_work_orders").select("worker_id").eq("id", r.job_id).maybeSingle();
        const { data: jobs, error } = await db.from("job_work_orders")
          .select("id,due_at,notes,created_at,job_work_order_items(assigned_qty,quotation_items(description,item_notes,item_image_url,measurement,measurement_image_url,catalog_text,catalog_image_url,sketch_url,site_photos,fulfillment_route,stock_decision))")
          .eq("quotation_id", r.quotation_id).eq("worker_id", job?.worker_id).is("deleted_at", null);
        if (error) throw new Error(error.message);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const list = (jobs ?? []) as any[];
        const dues = [...new Set(list.map((j) => j.due_at ? indiaDateKey(new Date(j.due_at)) : null).filter(Boolean))];
        const info = sanitizeCreditorWorkPdf({
          quotation_id: r.quotation_code ?? code(r), worker_name: r.maker_name ?? "Worker",
          date: indiaDateKey(new Date(list.map((j) => j.created_at).sort()[0] ?? Date.now())),
          required_by: dues.length === 1 ? shortDate(dues[0] as string) : null,
          notes: [...new Set(list.map((j) => j.notes).filter(Boolean))].join("\n") || null,
          items: list.flatMap((j) => (j.job_work_order_items ?? []).map((ji: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
            ...(ji.quotation_items ?? {}), description: ji.quotation_items?.description ?? "Item",
            item_notes: [ji.quotation_items?.item_notes, dues.length > 1 && j.due_at ? `Required by: ${shortDate(indiaDateKey(new Date(j.due_at)))}` : null].filter(Boolean).join("\n") || null,
            quantity: Number(ji.assigned_qty),
          }))),
        });
        blob = await generateJobWorkPdf(info); name = info.worker_name;
      }
      const fileName = ["Work", name, code(r)].join("-").replace(/[^\p{L}\p{N}_-]+/gu, "-") + ".pdf";
      const file = new File([blob], fileName, { type: "application/pdf" });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: fileName }); return; } catch (e) { if (e instanceof Error && e.name === "AbortError") return; }
      }
      downloadBlob(blob, fileName);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not make the PDF.");
    } finally { setBusy(null); }
  }

  return (
    <AdminShell>
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl">Incoming items · വരാനുള്ളത്</h1>
            <p className="text-sm text-muted-foreground">Quotation by quotation: what each order is still waiting for from workers and suppliers. Call, note the reply, and tap Arrived when an item comes.</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className="mr-1 h-4 w-4" />Refresh</Button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Quotations waiting</p><p className="text-2xl font-bold">{quoteCount}</p><p className="text-[11px] text-muted-foreground">{rows.length} item line(s)</p></CardContent></Card>
          <Card className={dueToday ? "border-amber-400" : ""}><CardContent className="p-3"><p className="text-xs text-muted-foreground">Call today / late</p><p className="text-2xl font-bold">{dueToday}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-xs text-muted-foreground">Makers</p><p className="text-2xl font-bold">{makers.length}</p></CardContent></Card>
        </div>

        <div className="flex flex-wrap gap-2">
          {([["all", "All"], ["today", `Call today (${dueToday})`], ["worker", "Workers"], ["supplier", "Suppliers"]] as const).map(([id, label]) => (
            <Button key={id} size="sm" variant={view === id ? "default" : "outline"} onClick={() => setView(id)}>{label}</Button>
          ))}
          <select className="h-9 rounded-md border bg-background px-2 text-sm" value={maker} onChange={(e) => setMaker(e.target.value)} aria-label="Filter by worker or supplier">
            <option value="">All makers</option>
            {makers.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <div className="relative min-w-[180px] flex-1">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="h-9 pl-8" placeholder="Quotation, customer, phone, item…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>

        {loading ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
          : shown.length === 0 ? <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">Nothing waiting here.</p>
          : <div className="space-y-3">
            {groups.map((g) => {
              const h = g.head;
              const late = g.rows.some((r) => incomingState(r, today) === "late");
              const call = !late && g.rows.some((r) => incomingState(r, today) === "call");
              return (
                <Card key={g.key} className={late ? "border-red-300" : call ? "border-amber-300" : ""}>
                  <CardContent className="space-y-2 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-x-1.5 text-base font-semibold">
                          {h.quotation_id ? <Link to={`/admin/quotations/${h.quotation_id}`} className="font-mono text-primary underline-offset-2 hover:underline">{code(h)}</Link> : <span className="font-mono">{code(h)}</span>}
                          {h.party_name && <span>· {h.party_name}</span>}
                        </p>
                        <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                          {h.party_phone && <a href={`tel:${h.party_phone}`} className="underline-offset-2 hover:underline">{h.party_phone}</a>}
                          {h.party_place && <span>{h.party_place}</span>}
                          {h.expected_delivery_date && <span>Customer delivery {shortDate(h.expected_delivery_date)}</span>}
                        </p>
                      </div>
                      <Badge variant={late ? "destructive" : "secondary"}>{g.rows.length} item(s) to come</Badge>
                    </div>
                    {g.rows.map((r) => {
                      const st = incomingState(r, today);
                      return (
                        <div key={r.kind + r.ref_id} className={`flex gap-3 rounded-md border p-2 ${st === "late" ? "border-red-200 bg-red-50/50 dark:bg-red-950/20" : st === "call" ? "border-amber-200 bg-amber-50/50 dark:bg-amber-950/20" : "border-border/60"}`}>
                          {firstUrl(r.image_url) ? <img src={firstUrl(r.image_url)!} alt="" decoding="async" className="h-14 w-14 shrink-0 rounded-md bg-muted object-contain" loading="lazy" />
                            : <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-muted">{r.kind === "worker" ? <Hammer className="h-5 w-5 text-muted-foreground" /> : <Truck className="h-5 w-5 text-muted-foreground" />}</div>}
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-sm">{r.item_text} <span className="font-semibold">× {r.qty}</span>{r.kind === "worker" && r.done_qty ? <span className="text-xs text-muted-foreground"> · worker says {r.done_qty} done</span> : null}</p>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <Badge variant="outline" className="gap-1">{r.kind === "worker" ? <Hammer className="h-3 w-3" /> : <Truck className="h-3 w-3" />}{r.maker_name ?? "Not set"}</Badge>
                              <Badge variant={st === "late" ? "destructive" : "secondary"}>{st === "late" ? "Late · was due " : "Due "}{shortDate(r.due_on)}</Badge>
                            </div>
                            {(r.followup_note || r.next_followup_on) && (
                              <p className="text-xs text-muted-foreground"><CalendarClock className="mr-1 inline h-3 w-3" />{r.followup_note ?? ""}{r.next_followup_on ? ` · next call ${shortDate(r.next_followup_on)}` : ""}{r.last_followup_on ? ` · last ${shortDate(r.last_followup_on)}` : ""}</p>
                            )}
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              <Button size="sm" className="h-8" disabled={busy === r.ref_id} onClick={() => setArrive(r)}><CheckCircle2 className="mr-1 h-4 w-4" />Arrived</Button>
                              <Button size="sm" variant="outline" className="h-8" onClick={() => setFollow({ row: r, note: r.followup_note ?? "", next: r.next_followup_on ?? "", due: r.due_on ?? "" })}><CalendarClock className="mr-1 h-4 w-4" />Follow-up / date</Button>
                              {r.maker_phone && <Button size="sm" variant="outline" className="h-8" asChild><a href={`tel:${r.maker_phone}`}><Phone className="mr-1 h-4 w-4" />Call</a></Button>}
                              {r.maker_phone && <Button size="sm" variant="outline" className="h-8" onClick={() => openWhatsAppApp(r.maker_phone, makerMessage(r))}><MessageCircle className="mr-1 h-4 w-4" />WhatsApp</Button>}
                              {r.quotation_id && <Button size="sm" variant="outline" className="h-8" disabled={busy === "pdf-" + r.ref_id} onClick={() => void makerPdf(r)}>{busy === "pdf-" + r.ref_id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FileDown className="mr-1 h-4 w-4" />}Work PDF</Button>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              );
            })}
          </div>}
      </div>

      <Dialog open={!!follow} onOpenChange={(o) => { if (!o) setFollow(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Follow-up · {follow?.row.maker_name}</DialogTitle>
            <DialogDescription>{follow ? `${code(follow.row)} · ${follow.row.item_text} × ${follow.row.qty}` : ""}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>What did they say?</Label><Textarea rows={3} value={follow?.note ?? ""} onChange={(e) => follow && setFollow({ ...follow, note: e.target.value })} placeholder="e.g. polish pending, will bring on Friday" /></div>
            <div className="space-y-1.5">
              <Label>Date it must reach our shop</Label>
              <Input type="date" value={follow?.due ?? ""} onChange={(e) => follow && setFollow({ ...follow, due: e.target.value })} />
              <p className="text-xs text-muted-foreground">Set 2 days before the customer's delivery when the work was given. Change it here any time; the work PDF and WhatsApp message use this date.{follow?.row.expected_delivery_date ? ` Customer delivery: ${shortDate(follow.row.expected_delivery_date)} (not shown to the maker).` : ""}</p>
            </div>
            <div className="space-y-1.5"><Label>Next call on</Label><Input type="date" value={follow?.next ?? ""} min={today} onChange={(e) => follow && setFollow({ ...follow, next: e.target.value })} /></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setFollow(null)}>Cancel</Button><Button onClick={() => void saveFollow()} disabled={!!busy}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!arrive} onOpenChange={(o) => { if (!o) setArrive(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Mark as arrived?</DialogTitle>
            <DialogDescription>{arrive ? `${arrive.item_text} × ${arrive.qty} from ${arrive.maker_name ?? "maker"} for ${code(arrive)}.` : ""}</DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Only tap this when the item is in the shop or godown. It moves to Warehouse as ready.</p>
          <DialogFooter><Button variant="outline" onClick={() => setArrive(null)}>Cancel</Button><Button onClick={() => void markArrived()} disabled={!!busy}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1 h-4 w-4" />}Arrived</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}
