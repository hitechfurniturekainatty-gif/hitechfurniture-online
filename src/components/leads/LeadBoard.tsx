import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { DndContext, MouseSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, useDraggable, useDroppable, type DragEndEvent } from "@dnd-kit/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { indiaDateKey } from "@/lib/deliveryPlanning";
import { leadSourceLabel, LOST_REASONS, followUpInDays } from "@/lib/leadSource";

export type BoardLead = {
  id: string; lead_code: string; customer_name: string; customer_phone: string | null; customer_place: string | null;
  requirement: string | null; source: string; status: string; stage?: string | null; assigned_to: string | null;
  next_follow_up_at: string | null; converted_quotation_id: string | null; lost_reason?: string | null;
  updated_at?: string | null; created_at: string;
};
export type LeadCol = "new" | "contacted" | "showroom_visit" | "measurement" | "quotation" | "order" | "lost";

export const LEAD_COLUMNS: { id: LeadCol; title: string; hint: string; tone: string }[] = [
  { id: "new", title: "🆕 പുതിയത്", hint: "ഇതുവരെ വിളിച്ചിട്ടില്ല", tone: "border-sky-300" },
  { id: "contacted", title: "📞 വിളിച്ചു", hint: "സംസാരിച്ചു, follow-up നടക്കുന്നു", tone: "border-indigo-300" },
  { id: "showroom_visit", title: "🏬 Showroom visit", hint: "വരാമെന്ന് പറഞ്ഞു / വന്നു", tone: "border-amber-300" },
  { id: "measurement", title: "📏 Measurement", hint: "അളവിന് ആളെ വിട്ടു, കാത്തിരിക്കുന്നു", tone: "border-teal-300" },
  { id: "quotation", title: "📄 Quotation", hint: "Quotation ഉണ്ട്, customer confirm കാത്ത്", tone: "border-purple-300" },
  { id: "order", title: "✅ Order", hint: "Confirm / advance കിട്ടി, Quotations & Orders-ൽ", tone: "border-green-400" },
  { id: "lost", title: "❌ Lost", hint: "കാരണം രേഖപ്പെടുത്തിയവ", tone: "border-red-300" },
];
const RECENT_DAYS = 45; // Order and Lost columns show only recent leads so the board stays light
const isOpen = (l: BoardLead) => ["pending", "contacted"].includes(l.status);

/** Where a lead stands, in the Sales Board's words. One rule, used by the board and the report. */
export function leadColumn(l: BoardLead, measuring: Set<string>): LeadCol {
  if (["lost", "cancelled"].includes(l.status)) return "lost";
  if (l.status === "converted") return "order";
  if (measuring.has(l.id)) return "measurement";
  if (l.converted_quotation_id) return "quotation";
  if (l.stage === "showroom_visit") return "showroom_visit";
  if (l.status === "contacted" || (l.stage && l.stage !== "new")) return "contacted";
  return "new";
}
const waLink = (phone: string | null) => { const d = String(phone ?? "").replace(/\D/g, ""); return d ? `https://wa.me/${d.length === 10 ? `91${d}` : d}` : null; };

function Card({ lead, col, names, today, onOpen }: { lead: BoardLead; col: LeadCol; names: Record<string, string>; today: string; onOpen: () => void }) {
  const locked = col === "order";
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: lead.id, disabled: locked });
  const due = lead.next_follow_up_at ? indiaDateKey(new Date(lead.next_follow_up_at)) : null;
  const overdue = isOpen(lead) && due !== null && due < today;
  const dueToday = isOpen(lead) && due === today;
  return <div ref={setNodeRef} style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 50 } : undefined}
    className={`rounded-lg border bg-card p-2 text-sm shadow-sm ${isDragging ? "opacity-70 ring-2 ring-primary" : ""} ${locked ? "" : "cursor-grab touch-none"}`} {...(locked ? {} : listeners)} {...attributes}>
    <div className="flex items-start justify-between gap-1">
      <p className="font-semibold leading-tight">{lead.customer_name}</p>
      <span className="shrink-0 text-[10px] text-muted-foreground">{lead.lead_code.replace(/^LD-\d{4}-/, "#")}</span>
    </div>
    <p className="text-xs text-muted-foreground">{[lead.customer_place, lead.customer_phone].filter(Boolean).join(" · ")}</p>
    {lead.requirement && <p className="mt-1 line-clamp-2 text-xs">{lead.requirement}</p>}
    <div className="mt-1 flex flex-wrap gap-1">
      <Badge variant="secondary" className="text-[10px]">{leadSourceLabel(lead.source).split(" ·")[0]}</Badge>
      {lead.assigned_to && <Badge variant="outline" className="text-[10px]">{(names[lead.assigned_to] || "Staff").split(" ")[0]}</Badge>}
      {overdue && <Badge variant="destructive" className="text-[10px]">Overdue</Badge>}
      {dueToday && <Badge className="bg-amber-500 text-[10px]">ഇന്ന്</Badge>}
      {col === "lost" && lead.lost_reason && <Badge variant="outline" className="text-[10px]">{lead.lost_reason.split(" ·")[0]}</Badge>}
    </div>
    <div className="mt-2 flex flex-wrap gap-1" onPointerDown={e => e.stopPropagation()}>
      {lead.customer_phone && <Button asChild size="sm" variant="outline" className="h-8 px-2 text-xs"><a href={`tel:${lead.customer_phone}`}>Call</a></Button>}
      {waLink(lead.customer_phone) && <Button asChild size="sm" variant="outline" className="h-8 px-2 text-xs"><a href={waLink(lead.customer_phone)!} target="_blank" rel="noreferrer">WA</a></Button>}
      {lead.converted_quotation_id && <Button asChild size="sm" variant="outline" className="h-8 px-2 text-xs"><Link to={`/admin/quotations/${lead.converted_quotation_id}`}>Quote</Link></Button>}
      {col === "order"
        ? <Button asChild size="sm" variant="outline" className="h-8 px-2 text-xs"><Link to="/admin/order-board">Order Board</Link></Button>
        : <Button size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={onOpen}>Open</Button>}
    </div>
  </div>;
}

function Column({ col, leads, names, today, onOpen }: { col: typeof LEAD_COLUMNS[number]; leads: BoardLead[]; names: Record<string, string>; today: string; onOpen: (l: BoardLead) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: col.id });
  return <div ref={setNodeRef} className={`flex w-64 shrink-0 flex-col rounded-xl border-t-4 bg-muted/40 p-2 ${col.tone} ${isOver ? "ring-2 ring-primary" : ""}`}>
    <div className="mb-2"><p className="font-semibold">{col.title} <span className="text-muted-foreground">({leads.length})</span></p><p className="text-[11px] text-muted-foreground">{col.hint}</p></div>
    <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto pr-1">{leads.map(l => <Card key={l.id} lead={l} col={col.id} names={names} today={today} onOpen={() => onOpen(l)} />)}{!leads.length && <p className="py-4 text-center text-xs text-muted-foreground">ഇവിടേക്ക് card വലിച്ചിടുക</p>}</div>
  </div>;
}

type Move = { lead: BoardLead; to: LeadCol };

/**
 * Sales Board inside Leads (Harshid, 31 Dec 2026): one place where staff see every lead's stage and move it on.
 * Measurement and Order open the same dialogs as the lead card, so the Leads-first rules stay the same:
 * a lead reaches Quotations & Orders only after "Customer confirm ചെയ്തു" or "Advance കിട്ടി".
 */
export function LeadBoard({ leads, measuring, names, onOpen, onMeasure, onConfirm, onChanged }: {
  leads: BoardLead[]; measuring: Set<string>; names: Record<string, string>;
  onOpen: (l: BoardLead) => void; onMeasure: (l: BoardLead) => void; onConfirm: (l: BoardLead) => void; onChanged: () => void;
}) {
  const navigate = useNavigate();
  const today = indiaDateKey();
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }), useSensor(KeyboardSensor));
  const [move, setMove] = useState<Move | null>(null); const [note, setNote] = useState(""); const [next, setNext] = useState(followUpInDays(1)); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false);

  const recent = (l: BoardLead) => (Date.now() - new Date(l.updated_at || l.created_at).getTime()) / 86400000 <= RECENT_DAYS;
  const byCol = useMemo(() => {
    const m: Record<LeadCol, BoardLead[]> = { new: [], contacted: [], showroom_visit: [], measurement: [], quotation: [], order: [], lost: [] };
    for (const l of leads) { const c = leadColumn(l, measuring); if ((c === "order" || c === "lost") && !recent(l)) continue; m[c].push(l); }
    for (const c of ["new", "contacted", "showroom_visit", "measurement", "quotation"] as LeadCol[]) m[c].sort((a, b) => (a.next_follow_up_at ?? "9999").localeCompare(b.next_follow_up_at ?? "9999"));
    return m;
  }, [leads, measuring]);

  const onDragEnd = (e: DragEndEvent) => {
    const to = e.over?.id as LeadCol | undefined; const lead = leads.find(l => l.id === e.active.id);
    if (!to || !lead) return;
    const from = leadColumn(lead, measuring);
    if (from === to) return;
    if (to === "order") return onConfirm(lead);
    if (to === "measurement") return onMeasure(lead);
    if (from === "measurement" && to !== "lost") return toast.info("അളവ് കിട്ടിയാൽ ഇത് തനിയെ Quotation-ലേക്ക് മാറും");
    if (to === "quotation" && lead.converted_quotation_id) return;
    if (lead.converted_quotation_id && ["new", "contacted", "showroom_visit"].includes(to) && isOpen(lead)) return toast.info("ഇതിന് quotation ഉണ്ട്: Quotation column-ൽ തന്നെ നിൽക്കും");
    if (to === "new" && isOpen(lead) && from !== "new") return toast.info("ഈ customer-നെ ഇതിനകം വിളിച്ചതാണ്: New-ലേക്ക് തിരിച്ച് ഇടാൻ പറ്റില്ല");
    setNote(""); setNext(followUpInDays(1)); setReason(""); setMove({ lead, to });
  };

  const confirmMove = async () => {
    if (!move || busy) return; const { lead, to } = move; setBusy(true);
    try {
      if (to === "lost") {
        if (!reason) { toast.error("Lost ആയതിന്റെ കാരണം തിരഞ്ഞെടുക്കുക"); return; }
        const r = await (supabase as any).from("sales_leads").update({ status: "lost", lost_reason: reason, updated_at: new Date().toISOString() }).eq("id", lead.id).in("status", ["pending", "contacted"]).select("id");
        if (r.error) throw r.error;
        if (!r.data?.length) throw new Error("ഈ lead ഇപ്പോൾ open അല്ല");
        if (note.trim()) await (supabase as any).rpc("log_sales_lead_followup", { p_lead_id: lead.id, p_outcome: "not_interested", p_note: note.trim(), p_next_follow_up_at: null });
        toast.success("Lost ആക്കി");
      } else if (to === "quotation") {
        const r = await (supabase as any).rpc("lead_quotation_draft", { p_lead_id: lead.id });
        if (r.error) throw r.error;
        if (note.trim()) await (supabase as any).rpc("log_sales_lead_followup", { p_lead_id: lead.id, p_outcome: "quotation_requested", p_note: note.trim(), p_next_follow_up_at: new Date(next).toISOString() });
        toast.success("Quotation draft ഉണ്ടാക്കി · lead ഇവിടെ തന്നെ", { action: { label: "Open", onClick: () => navigate(`/admin/quotations/${r.data}`) } });
      } else {
        if (!next) { toast.error("അടുത്ത ഫോളോ അപ്പ് തീയതി ഇടുക"); return; }
        if (!isOpen(lead)) { // reopening a lost lead
          const r = await (supabase as any).from("sales_leads").update({ status: to === "new" ? "pending" : "contacted", lost_reason: null, updated_at: new Date().toISOString() }).eq("id", lead.id);
          if (r.error) throw r.error;
        }
        const outcome = to === "showroom_visit" ? "showroom_visit" : to === "contacted" ? "interested" : "note";
        const r = await (supabase as any).rpc("log_sales_lead_followup", { p_lead_id: lead.id, p_outcome: outcome, p_note: note.trim() || (to === "new" ? "Moved back to New on the board" : null), p_next_follow_up_at: new Date(next).toISOString() });
        if (r.error || !r.data?.ok) throw new Error(r.error?.message || r.data?.error || "Could not save");
        const s = await (supabase as any).from("sales_leads").update({ stage: to }).eq("id", lead.id);
        if (s.error) throw s.error;
        toast.success("Saved");
      }
      setMove(null); onChanged();
    } catch (e: any) { toast.error(e.message || "Could not move"); } finally { setBusy(false); }
  };

  const target = move ? LEAD_COLUMNS.find(c => c.id === move.to) : null;
  return <>
    <p className="text-xs text-muted-foreground">Card വലിച്ച് അടുത്ത column-ലേക്ക് ഇടുക, അല്ലെങ്കിൽ Open അമർത്തി result രേഖപ്പെടുത്തുക. ഓരോ നീക്കവും follow-up history-യിൽ save ആകും.</p>
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-3">{LEAD_COLUMNS.map(c => <Column key={c.id} col={c} leads={byCol[c.id]} names={names} today={today} onOpen={onOpen} />)}</div>
    </DndContext>
    <p className="text-xs text-muted-foreground">Order, Lost columns-ൽ കഴിഞ്ഞ {RECENT_DAYS} ദിവസത്തേത് മാത്രം. Order ആയവ Quotations & Orders-ലും Order Board-ലും നോക്കുക.</p>
    <Dialog open={!!move} onOpenChange={o => !o && !busy && setMove(null)}><DialogContent>
      <DialogHeader><DialogTitle>{move?.lead.customer_name} → {target?.title}</DialogTitle></DialogHeader>
      {move?.to === "quotation" ? <p className="text-sm">Quotation draft ഉണ്ടാക്കട്ടെ? Lead Leads-ൽ തന്നെ നിൽക്കും. Customer confirm ചെയ്യുമ്പോഴോ advance തരുമ്പോഴോ "Order"-ലേക്ക് മാറ്റുക.</p>
        : move?.to === "lost" ? <label className="block text-sm">Lost ആയതിന്റെ കാരണം *<select aria-label="Lost reason" className="mt-1 h-11 w-full rounded-md border bg-background px-2" value={reason} onChange={e => setReason(e.target.value)}><option value="">കാരണം തിരഞ്ഞെടുക്കുക…</option>{LOST_REASONS.map(r => <option key={r} value={r}>{r}</option>)}</select>{move.lead.converted_quotation_id && <span className="mt-2 block text-xs text-muted-foreground">ഇതിന്റെ quotation draft-ഉം Rejected ആകും. ഒന്നും delete ആകില്ല.</span>}</label>
        : <div className="space-y-1"><p className="text-sm">അടുത്ത call / meeting *</p>
          <div className="flex flex-wrap gap-1">{([[1, "നാളെ"], [3, "3 ദിവസം"], [7, "1 ആഴ്ച"]] as const).map(([d, l]) => <Button key={d} type="button" size="sm" variant="ghost" onClick={() => setNext(followUpInDays(d))}>{l}</Button>)}</div>
          <Input aria-label="Next follow-up" type="datetime-local" value={next} onChange={e => setNext(e.target.value)} /></div>}
      <Textarea aria-label="Note" placeholder="എന്ത് സംസാരിച്ചു? (ഐച്ഛികം)" value={note} onChange={e => setNote(e.target.value)} />
      <Button disabled={busy} onClick={confirmMove} className="h-11 w-full">{busy ? "Saving…" : move?.to === "quotation" ? "Quotation draft ഉണ്ടാക്കുക" : move?.to === "lost" ? "Lost ആക്കുക" : "Save & move"}</Button>
    </DialogContent></Dialog>
  </>;
}

/** What became of each lead: counts per stage, lost reasons and a line per salesman. */
export function LeadOutcomeReport({ leads, measuring, names }: { leads: BoardLead[]; measuring: Set<string>; names: Record<string, string> }) {
  const [showAll, setShowAll] = useState(false);
  const cols = leads.map(l => [l, leadColumn(l, measuring)] as const);
  const count = (c: LeadCol) => cols.filter(([, x]) => x === c).length;
  const total = leads.length; const orders = count("order"); const lost = count("lost"); const open = total - orders - lost;
  const pct = (n: number) => total ? `${Math.round((n / total) * 100)}%` : "0%";
  const reasons = new Map<string, number>();
  for (const [l, c] of cols) if (c === "lost") { const k = (l.lost_reason || "കാരണം ഇല്ല").split(" ·")[0]; reasons.set(k, (reasons.get(k) ?? 0) + 1); }
  const people = new Map<string, { total: number; order: number; lost: number }>();
  for (const [l, c] of cols) { const k = l.assigned_to || ""; const p = people.get(k) ?? { total: 0, order: 0, lost: 0 }; p.total++; if (c === "order") p.order++; if (c === "lost") p.lost++; people.set(k, p); }
  const label = (c: LeadCol) => LEAD_COLUMNS.find(x => x.id === c)!.title;
  const list = showAll ? cols : cols.slice(0, 30);
  return <div className="space-y-3">
    <div className="grid grid-cols-3 gap-2 text-center">
      <div className="rounded-xl bg-muted/40 p-2"><p className="text-xs text-muted-foreground">ആകെ leads</p><p className="text-2xl font-semibold">{total}</p></div>
      <div className="rounded-xl bg-emerald-50 p-2 dark:bg-emerald-950/30"><p className="text-xs text-muted-foreground">Order ആയി</p><p className="text-2xl font-semibold text-emerald-700">{orders} <span className="text-sm">{pct(orders)}</span></p></div>
      <div className="rounded-xl bg-red-50 p-2 dark:bg-red-950/30"><p className="text-xs text-muted-foreground">Lost</p><p className="text-2xl font-semibold text-red-700">{lost} <span className="text-sm">{pct(lost)}</span></p></div>
    </div>
    <div className="rounded-xl border p-3"><p className="mb-2 text-sm font-semibold">ഇപ്പോൾ എവിടെ നിൽക്കുന്നു · open {open}</p>
      <div className="grid grid-cols-2 gap-1 text-sm sm:grid-cols-3">{LEAD_COLUMNS.map(c => <div key={c.id} className="flex justify-between rounded-md bg-muted/40 px-2 py-1"><span>{c.title}</span><b>{count(c.id)}</b></div>)}</div></div>
    {reasons.size > 0 && <div className="rounded-xl border p-3"><p className="mb-2 text-sm font-semibold">Lost ആയതിന്റെ കാരണം</p>
      {[...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => <div key={k} className="flex justify-between border-t py-1 text-sm first:border-0"><span>{k}</span><b>{n}</b></div>)}</div>}
    <div className="overflow-x-auto rounded-xl border p-3"><p className="mb-2 text-sm font-semibold">Salesman തിരിച്ച്</p>
      <table className="w-full text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Salesman</th><th className="text-right">Leads</th><th className="text-right">Order</th><th className="text-right">Lost</th><th className="text-right">Open</th></tr></thead>
        <tbody>{[...people.entries()].sort((a, b) => b[1].total - a[1].total).map(([k, p]) => <tr key={k || "none"} className="border-t"><td className="py-1">{k ? names[k] || "Staff" : "Not assigned"}</td><td className="text-right">{p.total}</td><td className="text-right text-emerald-700">{p.order}</td><td className="text-right text-red-700">{p.lost}</td><td className="text-right">{p.total - p.order - p.lost}</td></tr>)}</tbody></table></div>
    <div className="rounded-xl border p-3"><p className="mb-2 text-sm font-semibold">ഓരോ lead-ഉം എന്തായി</p>
      <ul className="divide-y text-sm">{list.map(([l, c]) => <li key={l.id} className="flex items-center justify-between gap-2 py-1.5"><span className="min-w-0 truncate">{l.customer_name} <span className="text-xs text-muted-foreground">· {leadSourceLabel(l.source).split(" ·")[0]}{l.assigned_to ? ` · ${(names[l.assigned_to] || "Staff").split(" ")[0]}` : ""}</span></span><span className="shrink-0 text-xs">{label(c)}{c === "lost" && l.lost_reason ? ` · ${l.lost_reason.split(" ·")[0]}` : ""}</span></li>)}</ul>
      {cols.length > 30 && <Button variant="ghost" size="sm" className="mt-1" onClick={() => setShowAll(v => !v)}>{showAll ? "കുറച്ച് കാണിക്കുക" : `എല്ലാം കാണിക്കുക (${cols.length})`}</Button>}</div>
  </div>;
}
