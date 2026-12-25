import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { journeyStep } from "@/components/admin/QuotationJourney";
import { leadSourceLabel } from "@/lib/leadSource";
import { HUBS, ROUTES, nodeById, type NodeId, type PipelineRoute, type RouteKey } from "@/lib/pipelineRoutes";
import { ArrowRight, X } from "lucide-react";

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
        db.from("quotations").select("id,quotation_id,party_name,party_place,status,commercial_status,pipeline_stage,confirmed_at,delivered_at,billed_at,document_type,expected_delivery_date,updated_at").is("deleted_at", null).neq("commercial_status", "lead").order("updated_at", { ascending: false }).limit(5000),
        db.from("sales_leads").select("id,lead_code,customer_name,customer_place,status,converted_quotation_id,duplicate_of,next_follow_up_at,source,created_at").is("deleted_at", null).order("created_at", { ascending: false }).limit(5000),
        db.from("supplier_orders").select("id,quotation_id,supplier_name,item_text,expected_on,next_followup_on,received_on,status").is("received_on", null).limit(5000),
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
      const open = leads.filter((l: any) => !l.converted_quotation_id && ["pending", "contacted"].includes(l.status));
      let checked = new Set<string>();
      if (open.length) {
        const f = await db.from("sales_lead_followups").select("lead_id").in("lead_id", open.map((l: any) => l.id)).in("outcome", ["interested", "showroom_visit", "quotation_requested"]);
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
      const creditorLate = (so.data ?? []).filter((s: any) => (s.next_followup_on || s.expected_on) && (s.next_followup_on || s.expected_on) <= today).length;
      const counts = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v!.length])) as Partial<Record<NodeId, number>>;
      const waiting: Waiting[] = [
        { key: "follow", label: "Lead follow-up സമയം കഴിഞ്ഞു", count: followLate, to: "/admin/leads", tone: "red" as const },
        { key: "check", label: "Check round കാത്തിരിക്കുന്ന leads", count: counts.lead ?? 0, to: "/admin/leads", tone: "amber" as const },
        { key: "creditor", label: "Creditor-നെ ഇന്ന് വിളിക്കണം", count: creditorLate, to: "/admin/incoming", tone: "red" as const },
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

const C = { bg: "#17110c", panel: "#211913", line: "#3a2c20", text: "#f3e8dc", muted: "#a89582" };
const CX = 200, CY = 200, R = 112;
// Short names inside the ring so neighbouring stages do not overlap on a phone; the stage panel shows the full name.
const RING_LABEL: Partial<Record<NodeId, string>> = { lead: "Lead", check: "Check", quote: "Quotation", order: "Order", shop: "Shop stock", creditor: "Creditor", billing: "Billing", delivery: "Delivery", done: "Delivered" };
const rad = (d: number) => (d * Math.PI) / 180;

export function PipelineDashboard({ live, isOn, renderRoute }: { live: PipelineLive; isOn: (k: RouteKey) => boolean; renderRoute: (r: PipelineRoute) => ReactNode }) {
  const [sel, setSel] = useState<NodeId | null>(null);
  const pos = useMemo(() => Object.fromEntries(HUBS.map((h, i) => {
    const a = -90 + (360 / HUBS.length) * i;
    return [h.id, { a, x: CX + R * Math.cos(rad(a)), y: CY + R * Math.sin(rad(a)) }];
  })) as Record<string, { a: number; x: number; y: number }>, []);
  const hub = sel ? HUBS.find((h) => h.id === sel) ?? null : null;
  const hubEdges = ROUTES.filter((r) => pos[r.from] && pos[r.to]);
  const activeOrders = (live.counts.order ?? 0) + (live.counts.creditor ?? 0) + (live.counts.billing ?? 0) + (live.counts.delivery ?? 0);

  return (
    <div className="space-y-3 rounded-2xl p-3 sm:p-4" style={{ background: C.bg, color: C.text }}>
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: C.muted }}>Lead വരുന്ന വഴികൾ · കഴിഞ്ഞ 30 ദിവസം</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {live.sources.length ? live.sources.map((s) => (
            <span key={s.source} className="rounded-md border px-2 py-1 text-xs" style={{ borderColor: C.line, background: C.panel }}>{leadSourceLabel(s.source)} <b className="ml-1" style={{ color: "#e07a8a" }}>{s.count}</b></span>
          )) : <span className="text-xs" style={{ color: C.muted }}>{live.loaded ? "പുതിയ lead ഇല്ല" : "Loading…"}</span>}
        </div>
      </div>

      <svg viewBox="0 0 400 400" className="mx-auto block h-auto w-full max-w-lg select-none" role="img" aria-label="Pipeline dashboard: stages in a ring">
        <defs>
          <radialGradient id="pdglow"><stop offset="0%" stopColor="#c2410c" stopOpacity="0.35" /><stop offset="100%" stopColor="#c2410c" stopOpacity="0" /></radialGradient>
        </defs>
        <circle cx={CX} cy={CY} r="70" fill="url(#pdglow)" />
        {hubEdges.map((r) => {
          const a = pos[r.from], b = pos[r.to];
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          const k = 0.35;
          const qx = mx + (CX - mx) * k, qy = my + (CY - my) * k;
          const on = isOn(r.key);
          const lit = sel && (r.from === sel || r.to === sel);
          const color = HUBS.find((h) => h.id === r.from)!.color;
          return <path key={r.key} d={`M${a.x} ${a.y} Q ${qx} ${qy} ${b.x} ${b.y}`} fill="none" stroke={on ? color : "#6b5a4a"} strokeOpacity={sel && !lit ? 0.15 : on ? (r.locked ? 0.55 : 0.95) : 0.6} strokeWidth={lit ? 2.4 : r.locked ? 1.2 : 1.8} strokeDasharray={on ? undefined : "3 4"} />;
        })}
        {HUBS.map((h) => {
          const p = pos[h.id];
          const extra = [...h.sides.map((s) => ({ kind: "side" as const, on: true })), ...ROUTES.filter((r) => r.from === h.id && !r.locked).map((r) => ({ kind: "route" as const, on: isOn(r.key) }))];
          const dots = [...h.steps.map(() => ({ kind: "step" as const, on: true })), ...extra];
          const spread = Math.min(34, 6 + dots.length * 3.2);
          const dim = sel && sel !== h.id;
          return (
            <g key={h.id} opacity={dim ? 0.35 : 1} onClick={() => setSel(sel === h.id ? null : h.id)} className="cursor-pointer">
              {dots.map((d, i) => {
                const t = dots.length === 1 ? 0 : i / (dots.length - 1) - 0.5;
                const ang = p.a + t * 2 * spread;
                const dist = R + 34 + (i % 2) * 16;
                const x = CX + dist * Math.cos(rad(ang)), y = CY + dist * Math.sin(rad(ang));
                const r = d.kind === "side" ? 4.2 : 3;
                return (
                  <g key={i}>
                    <line x1={p.x} y1={p.y} x2={x} y2={y} stroke={h.color} strokeOpacity={0.45} strokeWidth="0.8" />
                    <circle cx={x} cy={y} r={r} fill={d.kind === "route" && !d.on ? "none" : d.kind === "step" ? "#f3e8dc" : h.color} stroke={h.color} strokeWidth={d.kind === "route" && !d.on ? 1 : 0} strokeDasharray={d.kind === "route" && !d.on ? "1.5 1.5" : undefined} />
                  </g>
                );
              })}
              <circle cx={p.x} cy={p.y} r="26" fill="transparent" />
              <circle cx={p.x} cy={p.y} r={sel === h.id ? 19 : 16} fill={C.bg} stroke={h.color} strokeWidth={sel === h.id ? 3 : 2} />
              <text x={p.x} y={p.y + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill={h.color} style={{ fontFamily: "ui-monospace, monospace" }}>{h.code}</text>
              {live.counts[h.id] ? <g><circle cx={p.x + 14} cy={p.y - 14} r="8" fill={h.color} /><text x={p.x + 14} y={p.y - 10.5} textAnchor="middle" fontSize="9" fontWeight="700" fill={C.bg}>{live.counts[h.id]}</text></g> : null}
              <text x={CX + (R - 36) * Math.cos(rad(p.a))} y={CY + (R - 36) * Math.sin(rad(p.a)) + 3} textAnchor="middle" fontSize="8.5" fontWeight="600" fill={C.muted}>{RING_LABEL[h.id] ?? nodeById(h.id).title}</text>
            </g>
          );
        })}
        <text x={CX} y={CY - 2} textAnchor="middle" fontSize="26" fontWeight="700" fill={C.text}>{live.loaded ? activeOrders : "…"}</text>
        <text x={CX} y={CY + 13} textAnchor="middle" fontSize="8.5" fill={C.muted}>നടക്കുന്ന orders</text>
      </svg>
      <p className="text-center text-[11px]" style={{ color: C.muted }}>ഒരു number-ൽ തൊട്ടാൽ ആ stage തുറക്കും · ● ചെയ്യുന്ന പണികൾ · ○ off ആയ വഴി</p>

      {hub && (() => {
        const n = nodeById(hub.id);
        const here = [...(live.items[hub.id] ?? []), ...hub.sides.flatMap((s) => (live.items[s] ?? []).map((it) => ({ ...it, sub: `${nodeById(s).title} · ${it.sub ?? ""}` })))];
        const routes = ROUTES.filter((r) => r.from === hub.id || r.to === hub.id || hub.sides.includes(r.from) || hub.sides.includes(r.to));
        return (
          <div className="space-y-3 rounded-xl border p-3" style={{ borderColor: hub.color, background: C.panel }}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-2xl font-bold leading-none" style={{ color: hub.color }}>{hub.code} <span className="font-sans text-lg" style={{ color: C.text }}>{n.title}</span></p>
                <p className="mt-1 text-xs" style={{ color: C.muted }}>ആര്: {n.who}{live.counts[hub.id] ? ` · ഇപ്പോൾ ${live.counts[hub.id]}` : ""}</p>
              </div>
              <button type="button" aria-label="Close stage" onClick={() => setSel(null)} className="rounded-md p-1.5" style={{ color: C.muted }}><X className="h-4 w-4" /></button>
            </div>
            <div className="flex gap-1">{HUBS.map((h) => <span key={h.id} className="h-1 flex-1 rounded-full" style={{ background: h.color, opacity: h.id === hub.id ? 1 : 0.25 }} />)}</div>
            <p className="text-sm">{n.what}</p>
            {n.screen && <Link to={n.screen.to} className="inline-flex items-center rounded-md px-3 py-2 text-sm font-medium" style={{ background: hub.color, color: C.bg }}>{n.screen.label} തുറക്കുക<ArrowRight className="ml-1 h-4 w-4" /></Link>}
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: C.muted }}>ഇവിടെ ചെയ്യുന്നത്</p>
              <div className="grid grid-cols-2 gap-1.5">
                {hub.steps.map((s, i) => <div key={s} className="rounded-md border px-2 py-1.5 text-xs" style={{ borderColor: C.line, borderRightColor: hub.color, borderRightWidth: 3 }}><span className="mr-1 font-mono" style={{ color: C.muted }}>{String(i + 1).padStart(2, "0")}</span>{s}</div>)}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: C.muted }}>വഴികൾ (arrows)</p>
              <div className="space-y-1.5 text-foreground">{routes.map((r) => <div key={r.key}><p className="mb-0.5 text-[11px]" style={{ color: C.muted }}>{nodeById(r.from).title} →</p>{renderRoute(r)}</div>)}</div>
            </div>
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: C.muted }}>ഇപ്പോൾ ഈ stage-ൽ{hub.id === "done" ? " (30 ദിവസം)" : ""}</p>
              {here.length ? <ul className="space-y-1">{here.slice(0, 8).map((it) => <li key={it.id}><Link to={it.to} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-sm" style={{ borderColor: C.line }}><span className="min-w-0 truncate">{it.label}<span className="ml-1 text-xs" style={{ color: C.muted }}>{it.sub}</span></span><ArrowRight className="h-3.5 w-3.5 shrink-0" style={{ color: C.muted }} /></Link></li>)}{here.length > 8 && <li className="text-xs" style={{ color: C.muted }}>+{here.length - 8} കൂടി</li>}</ul> : <p className="text-sm" style={{ color: C.muted }}>ഇപ്പോൾ ഒന്നുമില്ല.</p>}
            </div>
          </div>
        );
      })()}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border p-3" style={{ borderColor: C.line, background: C.panel }}>
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: C.muted }}>Scoreboard · ഇപ്പോൾ</p>
          <div className="grid grid-cols-3 gap-1.5">
            {([["Leads", (live.counts.lead ?? 0) + (live.counts.check ?? 0), "#e07a8a"], ["Quotation", live.counts.quote ?? 0, "#d8c25a"], ["Order", live.counts.order ?? 0, "#6fbf8e"], ["Creditor", live.counts.creditor ?? 0, "#6aa3d8"], ["Billing", live.counts.billing ?? 0, "#8f8fe0"], ["Delivery", live.counts.delivery ?? 0, "#b88ad8"]] as const).map(([l, v, c]) => (
              <div key={l} className="rounded-md border p-2" style={{ borderColor: C.line }}><p className="text-[10px]" style={{ color: C.muted }}>{l}</p><p className="text-xl font-bold" style={{ color: c }}>{live.loaded ? v : "…"}</p></div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border p-3" style={{ borderColor: C.line, background: C.panel }}>
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: C.muted }}>ആരെങ്കിലും ചെയ്യാൻ കാത്തിരിക്കുന്നത്</p>
          {live.waiting.length ? <ul className="space-y-1.5">{live.waiting.map((w) => <li key={w.key}><Link to={w.to} className="flex items-center justify-between rounded-md border px-2 py-1.5 text-sm" style={{ borderColor: w.tone === "red" ? "#8a3a32" : w.tone === "amber" ? "#8a6a2a" : "#2f6b63" }}><span>{w.label}</span><b style={{ color: w.tone === "red" ? "#f08a7a" : w.tone === "amber" ? "#e5b35a" : "#6fd0c0" }}>{w.count}</b></Link></li>)}</ul> : <p className="text-sm" style={{ color: C.muted }}>{live.loaded ? "ഒന്നും വൈകിയിട്ടില്ല." : "Loading…"}</p>}
        </div>
      </div>

      <div className="rounded-xl border p-3" style={{ borderColor: C.line, background: C.panel }}>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em]" style={{ color: C.muted }}>അവസാനം നടന്നത്</p>
        {live.activity.length ? <ul className="space-y-1">{live.activity.map((a) => <li key={a.id} className="flex gap-2 text-xs"><span className="w-24 shrink-0 font-mono" style={{ color: C.muted }}>{shortDate(a.created_at)}</span><span className="min-w-0"><span className="font-medium">{a.title}</span>{a.body ? <span className="block truncate" style={{ color: C.muted }}>{a.body.split("\n")[0]}</span> : null}</span></li>)}</ul> : <p className="text-sm" style={{ color: C.muted }}>{live.loaded ? "ഒന്നുമില്ല" : "Loading…"}</p>}
      </div>
    </div>
  );
}
