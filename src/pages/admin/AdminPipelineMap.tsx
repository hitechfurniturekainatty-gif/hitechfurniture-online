import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Link } from "react-router-dom";
import { AdminShell } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Lock, Map as MapIcon, PenLine, Plus, Trash2, X } from "lucide-react";
import { NODES, ROUTES, SOURCES_NOTE, edgeLabelAt, edgePath, nodeById, usePipelineRoutes, type NodeId, type PipelineRoute } from "@/lib/pipelineRoutes";
import { cn } from "@/lib/utils";
import { SimpleMap, WaitingAndActivity, usePipelineLive } from "@/components/admin/PipelineDashboard";

const A_TO_Z: NodeId[] = ["lead", "check", "quote", "order", "shop", "creditor", "billing", "delivery", "done"];
type Event = { id: string; route_key: string; enabled: boolean; changed_at: string };
type RouteRequest = { id: string; from_node: string; to_node: string; purpose: string; status: string; created_at: string };
const code = (id: NodeId) => (id === "shop" ? "5A" : id === "creditor" ? "5B" : nodeById(id).num);
const titleOf = (id: string) => (NODES.some((n) => n.id === id) ? nodeById(id as NodeId).title : id);

/** What a drawn arrow from → to would mean, in plain words, before anything is set up. */
export function drawnArrowMeaning(from: NodeId, to: NodeId): string {
  const a = nodeById(from).title, b = nodeById(to).title;
  const i = A_TO_Z.indexOf(from), j = A_TO_Z.indexOf(to);
  if (i >= 0 && j >= 0 && j > i + 1) return `${a} കഴിഞ്ഞാൽ ഇടയിലുള്ള stage-കൾ (${A_TO_Z.slice(i + 1, j).map((id) => nodeById(id).title).join(", ")}) ഒഴിവാക്കി നേരെ ${b}-ലേക്ക് പോകും.`;
  if (i >= 0 && j >= 0 && j < i) return `${a}-ൽ നിന്ന് തിരിച്ച് ${b}-ലേക്ക് പോകും (ഒരു പടി പിന്നോട്ട്).`;
  return `${a} കഴിഞ്ഞാൽ ${b}-ലേക്ക് പോകും.`;
}

export default function AdminPipelineMap() {
  const { isAdmin } = useAuth();
  const { isOn, refresh, error } = usePipelineRoutes();
  const [view, setView] = useState<"dashboard" | "flow">("dashboard");
  const [total, setTotal] = useState(false);
  const [selNode, setSelNode] = useState<NodeId | null>(null);
  const [confirm, setConfirm] = useState<{ route: PipelineRoute; on: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [events, setEvents] = useState<Event[]>([]);
  const [requests, setRequests] = useState<RouteRequest[]>([]);
  const [drawMode, setDrawMode] = useState(false);
  const [dragFrom, setDragFrom] = useState<NodeId | null>(null);
  const [tapFrom, setTapFrom] = useState<NodeId | null>(null);
  const [pt, setPt] = useState<[number, number] | null>(null);
  const [drawn, setDrawn] = useState<{ from: NodeId; to: NodeId } | null>(null);
  const [purpose, setPurpose] = useState("");
  const [pickTarget, setPickTarget] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const drawRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const live = usePipelineLive();
  const counts = live.counts;
  const [audit, setAudit] = useState<{ unknown_keys: string[]; unused_switches: string[] } | null>(null);

  useEffect(() => { void (async () => { const r = await (supabase as any).rpc("pipeline_map_audit"); if (!r.error) setAudit(r.data); })(); }, []);
  const loadEvents = async () => {
    const r = await (supabase as any).from("pipeline_route_events").select("id,route_key,enabled,changed_at").order("changed_at", { ascending: false }).limit(10);
    if (!r.error) setEvents(r.data ?? []);
  };
  const loadRequests = async () => {
    const r = await (supabase as any).from("pipeline_route_requests").select("id,from_node,to_node,purpose,status,created_at").eq("status", "new").order("created_at", { ascending: false }).limit(20);
    if (!r.error) setRequests(r.data ?? []);
  };
  useEffect(() => { if (isAdmin) { void loadEvents(); void loadRequests(); } }, [isAdmin]);

  const node = selNode ? nodeById(selNode) : null;
  const step = selNode ? A_TO_Z.indexOf(selNode) : -1;
  const outOn = node ? ROUTES.filter((r) => r.from === node.id && isOn(r.key)) : [];
  const outOff = node ? ROUTES.filter((r) => r.from === node.id && !isOn(r.key)) : [];
  useEffect(() => { if (selNode && !total) panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [selNode, total]);
  useEffect(() => { if (drawn) drawRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [drawn]);

  const reset = () => { setConfirm(null); setDrawn(null); setPurpose(""); setPickTarget(false); };
  const pickNode = (id: NodeId) => { setSelNode(id); setTotal(false); setDrawMode(false); setTapFrom(null); reset(); };
  const closeNode = () => { setSelNode(null); reset(); };
  const openTotal = () => { setTotal(true); setSelNode(null); reset(); };
  const go = (d: number) => { const i = step < 0 ? 0 : Math.min(A_TO_Z.length - 1, Math.max(0, step + d)); pickNode(A_TO_Z[i]); };
  const row = (r: PipelineRoute, onPick?: () => void) => <RouteRow key={r.key} r={r} on={isOn(r.key)} admin={isAdmin} onPick={onPick} onToggle={(on) => setConfirm({ route: r, on })} pending={confirm?.route.key === r.key ? confirm.on : null} busy={busy} onConfirm={() => void apply()} onCancel={() => setConfirm(null)} />;

  const apply = async () => {
    if (!confirm || busy) return;
    setBusy(true);
    const r = await (supabase as any).rpc("set_pipeline_route", { p_key: confirm.route.key, p_enabled: confirm.on });
    setBusy(false);
    const err = r.error?.message || (r.data?.ok ? null : r.data?.error);
    if (err) toast.error(err === "locked" ? "ഈ arrow മാറ്റാൻ പറ്റില്ല" : err === "need_one_order_route" ? "Order confirm ചെയ്യാൻ ഒരു വഴിയെങ്കിലും വേണം (Advance / Advance ഇല്ലാതെ)" : err);
    else { toast.success(confirm.on ? "Arrow ചേർത്തു · ഈ വഴി ഇപ്പോൾ on" : "Arrow മാറ്റി · ഈ വഴി ഇപ്പോൾ off"); await refresh(); void loadEvents(); }
    setConfirm(null);
  };

  // A new arrow, drawn on the map or picked from a stage. Nothing changes until Confirm.
  const resolveDraw = (from: NodeId, to: NodeId) => {
    setDragFrom(null); setTapFrom(null); setPt(null); setPickTarget(false); setPurpose("");
    if (from === to) return;
    setDrawn({ from, to });
    const off = ROUTES.find((r) => r.from === from && r.to === to && !isOn(r.key));
    const anyOn = ROUTES.some((r) => r.from === from && r.to === to && isOn(r.key));
    setConfirm(off && !anyOn && isAdmin && !off.locked ? { route: off, on: true } : null);
  };
  const saveRequest = async () => {
    if (!drawn || !purpose.trim() || busy) return;
    setBusy(true);
    const { data: u } = await supabase.auth.getUser();
    const r = await (supabase as any).from("pipeline_route_requests").insert({ from_node: drawn.from, to_node: drawn.to, purpose: purpose.trim(), created_by: u.user?.id });
    setBusy(false);
    if (r.error) { toast.error(r.error.message); return; }
    toast.success("Save ചെയ്തു. Claude ഈ വഴി ഉണ്ടാക്കിയ ശേഷം ഇവിടെ on ആക്കാം.");
    setDrawn(null); setPurpose(""); void loadRequests();
  };

  const svgPoint = (e: RPointerEvent): [number, number] | null => {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  };
  const nodeAt = (p: [number, number] | null): NodeId | null => {
    if (!p) return null;
    const n = NODES.find((x) => Math.abs(p[0] - x.x) <= x.w / 2 + 4 && Math.abs(p[1] - x.y) <= x.h / 2 + 4);
    return n ? n.id : null;
  };
  const onNodeDown = (e: RPointerEvent, id: NodeId) => {
    if (!drawMode) return;
    e.preventDefault();
    if (tapFrom && tapFrom !== id) { resolveDraw(tapFrom, id); return; }
    setDrawn(null); setConfirm(null);
    setDragFrom(id); setPt(svgPoint(e));
    try { svgRef.current?.setPointerCapture?.(e.pointerId); } catch { /* not all browsers */ }
  };
  const onSvgMove = (e: RPointerEvent) => { if (dragFrom) setPt(svgPoint(e)); };
  const onSvgUp = (e: RPointerEvent) => {
    if (!dragFrom) return;
    const to = nodeAt(svgPoint(e));
    if (to && to !== dragFrom) resolveDraw(dragFrom, to);
    else { setTapFrom(dragFrom); setDragFrom(null); setPt(null); }
  };

  const label = (k: string) => { const r = ROUTES.find((x) => x.key === k); return r ? `${nodeById(r.from).title} → ${nodeById(r.to).title}${r.label ? ` (${r.label})` : ""}` : k; };
  const drawFrom = dragFrom ?? tapFrom;

  const drawPanel = drawn && (() => {
    const known = ROUTES.filter((r) => r.from === drawn.from && r.to === drawn.to);
    const onNow = known.filter((r) => isOn(r.key));
    return (
      <div ref={drawRef} className="space-y-3 rounded-2xl border-2 border-orange-500 bg-card p-4">
        <div className="flex items-start gap-2">
          <PenLine className="mt-0.5 h-5 w-5 shrink-0 text-orange-600" />
          <div className="min-w-0 flex-1"><p className="text-xs font-semibold uppercase text-muted-foreground">പുതിയ arrow</p><h2 className="font-semibold">{nodeById(drawn.from).title} → {nodeById(drawn.to).title}</h2></div>
          <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0" onClick={() => { setDrawn(null); setConfirm(null); }} aria-label="Close"><X className="h-5 w-5" /></Button>
        </div>
        {onNow.length > 0 ? (
          <><p className="text-sm">ഈ arrow ഇപ്പോൾ തന്നെ ഉണ്ട്, on ആണ്:</p>{onNow.map((r) => row(r))}</>
        ) : known.length > 0 ? (
          <><p className="text-sm">ഈ വഴി app-ൽ ഉണ്ട്, ഇപ്പോൾ off ആണ്. Confirm അമർത്തിയാൽ മാത്രം on ആകും:</p>{known.map((r) => row(r))}{!isAdmin && <p className="text-xs text-muted-foreground">Admin-ന് മാത്രമേ on ആക്കാൻ പറ്റൂ.</p>}</>
        ) : (
          <>
            <p className="text-sm"><b>ഈ arrow ചെയ്യുന്നത്:</b> {drawnArrowMeaning(drawn.from, drawn.to)}</p>
            <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">ഇങ്ങനെ ഒരു വഴി app-ൽ ഇപ്പോൾ ഇല്ല. ഈ arrow എന്തിനാണെന്ന് എഴുതി save ചെയ്താൽ Claude അത് ഉണ്ടാക്കും. അതുവരെ app-ൽ ഒന്നും മാറില്ല.</p>
            {isAdmin ? <>
              <Textarea value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="ഉദാ: ചെറിയ order-ന് measurement വേണ്ട, നേരെ order confirm-ലേക്ക്" className="min-h-[80px] text-base" aria-label="ഈ arrow എന്തിനാണ്" />
              <div className="flex gap-2">
                <Button className="h-11 flex-1 bg-emerald-600 text-white hover:bg-emerald-700" disabled={busy || !purpose.trim()} onClick={() => void saveRequest()}><Check className="mr-1 h-4 w-4" />{busy ? "..." : "Confirm, save ചെയ്യുക"}</Button>
                <Button variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => setDrawn(null)}>വേണ്ട</Button>
              </div>
            </> : <p className="text-xs text-muted-foreground">Admin-ന് മാത്രമേ പുതിയ arrow ചോദിക്കാൻ പറ്റൂ.</p>}
          </>
        )}
      </div>
    );
  })();

  return (
    <AdminShell>
      <div className="mx-auto max-w-3xl space-y-4">
        <div>
          <h1 className="font-display text-2xl">Pipeline map · വഴികൾ</h1>
          <p className="text-sm text-muted-foreground">ഒരു order lead മുതൽ delivery വരെ പോകുന്ന വഴി, പടി പടിയായി.</p>
        </div>
        {audit && (audit.unknown_keys.length > 0 || audit.unused_switches.length > 0) && (
          <p role="alert" className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm">⚠ Map app-മായി ഒത്തുപോകുന്നില്ല: {[...audit.unknown_keys.map((k) => `map-ൽ ഇല്ലാത്ത വഴി "${k}"`), ...audit.unused_switches.map((k) => `ഒരു function-ഉം ഉപയോഗിക്കാത്ത arrow "${k}"`)].join(", ")}. Claude-നോട് പറയുക.</p>
        )}
        {error && <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">Pipeline map load ആയില്ല: {error.message}</p>}

        <div className="flex gap-1 rounded-lg bg-muted p-1" role="tablist">
          {([["dashboard", "ലളിതം"], ["flow", "മുഴുവൻ map"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => { setView(k); reset(); }} className={cn("min-h-[44px] flex-1 rounded-md px-3 py-2 text-sm font-medium", view === k ? "bg-background shadow-sm" : "text-muted-foreground")}>{l}</button>)}
        </div>
        {view === "dashboard" && <><SimpleMap live={live} isOn={isOn} renderRoute={(r) => row(r)} /><WaitingAndActivity live={live} /></>}

        {view === "flow" && <>
          <div className="rounded-2xl border bg-card p-3">
            <p className="mb-2 text-sm text-muted-foreground">ഒരു stage തൊടുക. അതിന്റെ വഴികൾ മാത്രം താഴെ വരും. എല്ലാം ഒന്നിച്ച് കാണാൻ Total map.</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="group" aria-label="Stages">
              {A_TO_Z.map((id) => {
                const n = nodeById(id); const sel = !total && selNode === id;
                return (
                  <button key={id} type="button" onClick={() => pickNode(id)} aria-pressed={sel} className={cn("relative flex min-h-[56px] flex-col items-start justify-center rounded-xl border px-2.5 py-2 text-left transition-colors", sel ? "border-2 border-primary bg-primary/10" : "bg-background hover:bg-muted")}>
                    <span className="text-[11px] font-bold text-muted-foreground">{code(id)}</span>
                    <span className="text-xs font-semibold leading-tight">{n.title}</span>
                    {counts[id] ? <span className="absolute right-1.5 top-1.5 rounded-full bg-[#0f766e] px-1.5 text-[10px] font-bold text-white">{counts[id]}</span> : null}
                  </button>
                );
              })}
              <button type="button" onClick={openTotal} aria-pressed={total} className={cn("flex min-h-[56px] flex-col items-start justify-center rounded-xl border px-2.5 py-2 text-left", total ? "border-2 border-primary bg-primary/10" : "border-dashed bg-background hover:bg-muted")}>
                <MapIcon className="h-4 w-4 text-muted-foreground" /><span className="text-xs font-semibold">Total map</span>
              </button>
            </div>
          </div>

          {!total && node && (
            <div ref={panelRef} className="scroll-mt-20 space-y-3">
              <FocusMap sel={node.id} isOn={isOn} counts={counts} onPick={pickNode} />
              <div className="space-y-3 rounded-2xl border-2 border-primary bg-card p-4 shadow-sm">
                <div className="flex items-start gap-3">
                  {node.num && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{code(node.id)}</span>}
                  <div className="min-w-0 flex-1"><h2 className="text-lg font-semibold">{node.title}</h2><p className="text-sm text-muted-foreground">ആര്: {node.who}</p></div>
                  <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0" onClick={closeNode} aria-label="Close"><X className="h-5 w-5" /></Button>
                </div>
                <p className="text-sm">{node.what}</p>
                {counts[node.id] ? <p className="text-sm font-medium text-[#0f766e]">ഇപ്പോൾ ഈ stage-ൽ: {counts[node.id]}{node.id === "done" ? " (കഴിഞ്ഞ 30 ദിവസം)" : ""}</p> : null}
                {node.id === "lead" && <p className="rounded-lg bg-muted/50 p-2 text-xs text-muted-foreground"><Lock className="mr-1 inline h-3 w-3" />{SOURCES_NOTE}</p>}
                {node.screen && <Button asChild size="sm" variant="secondary" className="h-10"><Link to={node.screen.to}>{node.screen.label} തുറക്കുക<ArrowRight className="ml-1 h-4 w-4" /></Link></Button>}
              </div>
              <div className="space-y-2 rounded-2xl border bg-card p-3">
                <p className="text-xs font-semibold uppercase text-muted-foreground">ഇവിടെ നിന്ന് പോകുന്ന വഴികൾ</p>
                {outOn.map((r) => row(r, () => pickNode(r.to)))}
                {!outOn.length && <p className="text-sm text-muted-foreground">ഇവിടെ വഴി അവസാനിക്കുന്നു.</p>}
                {outOff.length > 0 && <><p className="pt-2 text-xs font-semibold uppercase text-muted-foreground">ഇപ്പോൾ off ആയ വഴികൾ</p>{outOff.map((r) => row(r))}</>}
                {isAdmin && (
                  <div className="pt-1">
                    {!pickTarget ? (
                      <Button variant="outline" className="h-11 w-full border-dashed" onClick={() => { setPickTarget(true); setDrawn(null); setConfirm(null); }}><Plus className="mr-1 h-4 w-4" />ഇവിടെ നിന്ന് പുതിയ arrow</Button>
                    ) : (
                      <div className="space-y-2 rounded-xl border border-dashed p-3">
                        <p className="text-sm font-medium">{node.title} → എങ്ങോട്ട്?</p>
                        <div className="flex flex-wrap gap-1.5">{NODES.filter((n) => n.id !== node.id).map((n) => <button key={n.id} type="button" onClick={() => resolveDraw(node.id, n.id)} className="min-h-[40px] rounded-full border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">{n.title}</button>)}</div>
                        <Button variant="ghost" size="sm" className="h-10" onClick={() => setPickTarget(false)}>വേണ്ട</Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              {drawPanel}
              <div className="flex gap-2">
                {step > 0 && <Button variant="outline" className="h-11 flex-1" onClick={() => go(-1)}><ChevronLeft className="mr-1 h-4 w-4" />മുമ്പത്തെ stage</Button>}
                {step >= 0 && step < A_TO_Z.length - 1 && <Button className="h-11 flex-1" onClick={() => go(1)}>അടുത്ത stage<ChevronRight className="ml-1 h-4 w-4" /></Button>}
              </div>
            </div>
          )}

          {total && <>
            {isAdmin && (
              <div className={cn("flex flex-wrap items-center gap-2 rounded-xl border p-2", drawMode && "border-orange-500 bg-orange-50")}>
                <Button size="sm" variant={drawMode ? "default" : "outline"} className={cn("h-10", drawMode && "bg-orange-600 text-white hover:bg-orange-700")} onClick={() => { setDrawMode((d) => !d); setTapFrom(null); setDragFrom(null); setDrawn(null); setConfirm(null); }}><PenLine className="mr-1 h-4 w-4" />{drawMode ? "വരയ്ക്കൽ നിർത്തുക" : "Arrow വരയ്ക്കുക"}</Button>
                {drawMode && <p className="flex-1 text-xs text-orange-900">{drawFrom ? `${nodeById(drawFrom).title}-ൽ നിന്ന്: ഇനി എത്തേണ്ട stage തൊടുക` : "ഒരു stage-ൽ നിന്ന് വിരൽ വലിച്ച് മറ്റൊന്നിൽ വിടുക, അല്ലെങ്കിൽ രണ്ടും ഓരോന്നായി തൊടുക"}</p>}
              </div>
            )}
            <div className="rounded-2xl border bg-card p-2">
              <p className="mx-auto mb-1 max-w-md rounded-lg bg-muted/50 px-3 py-1.5 text-center text-[11px] text-muted-foreground"><Lock className="mr-1 inline h-3 w-3" />Website · App · Instagram · Facebook · Lead form · WhatsApp · Walk-in · Phone ↓</p>
              <svg ref={svgRef} viewBox="0 0 360 910" className="mx-auto block h-auto w-full max-w-md select-none" style={{ touchAction: drawMode ? "none" : undefined }} role="img" aria-label="Pipeline map: lead to delivery" onPointerMove={onSvgMove} onPointerUp={onSvgUp} onPointerCancel={() => { setDragFrom(null); setPt(null); }}>
                <defs>
                  <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#7a4a24" /></marker>
                  <marker id="ahoff" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#b8a99a" /></marker>
                  <marker id="ahdraw" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#ea580c" /></marker>
                </defs>
                <path d="M180 2 L180 10" stroke="#7a4a24" strokeWidth="1.6" markerEnd="url(#ah)" />
                {ROUTES.map((r) => {
                  const on = isOn(r.key);
                  const d = edgePath(r);
                  const [lx, ly] = edgeLabelAt(r);
                  return (
                    <g key={r.key} onClick={() => !drawMode && pickNode(r.from)} className={drawMode ? undefined : "cursor-pointer"} opacity={drawMode ? 0.35 : 1}>
                      <path d={d} stroke="transparent" strokeWidth="18" fill="none" />
                      <path d={d} fill="none" stroke={on ? "#7a4a24" : "#b8a99a"} strokeWidth={1.6} strokeDasharray={on ? undefined : "4 4"} markerEnd={`url(#${on ? "ah" : "ahoff"})`} />
                      {(r.label || !on) && <text x={lx} y={ly} textAnchor="middle" fontSize="9.5" fill={on ? "#5a2d0c" : "#9a8a7a"} stroke="#fff" strokeWidth="3" paintOrder="stroke" fontWeight={500}>{on ? r.label : `✕ ${r.label || "off"}`}</text>}
                    </g>
                  );
                })}
                {drawn && (() => { const a = nodeById(drawn.from), b = nodeById(drawn.to); return <path d={`M${a.x} ${a.y} L${b.x} ${b.y}`} stroke="#ea580c" strokeWidth="2.6" strokeDasharray="6 4" fill="none" markerEnd="url(#ahdraw)" />; })()}
                {dragFrom && pt && (() => { const a = nodeById(dragFrom); return <path d={`M${a.x} ${a.y} L${pt[0]} ${pt[1]}`} stroke="#ea580c" strokeWidth="2.6" strokeDasharray="6 4" fill="none" markerEnd="url(#ahdraw)" />; })()}
                {NODES.map((n) => {
                  const from = drawFrom === n.id;
                  return (
                    <g key={n.id} onPointerDown={(e) => onNodeDown(e, n.id)} onClick={() => !drawMode && pickNode(n.id)} className="cursor-pointer">
                      <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx="10" fill={from ? "#ffedd5" : n.side ? "#faf6f1" : "#ffffff"} stroke={from ? "#ea580c" : drawMode ? "#c2410c" : n.side ? "#d9c3a8" : "#7a4a24"} strokeWidth={from ? 2.6 : 1.3} strokeDasharray={drawMode && !from ? "3 2" : undefined} />
                      {counts[n.id] ? <g><rect x={n.x + n.w / 2 - 24} y={n.y - n.h / 2 - 8} width="26" height="15" rx="7.5" fill="#0f766e" /><text x={n.x + n.w / 2 - 11} y={n.y - n.h / 2 + 3} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#fff">{counts[n.id]}</text></g> : null}
                      {n.num && <g><circle cx={n.x - n.w / 2 + 2} cy={n.y - n.h / 2 + 2} r="9" fill="#5a2d0c" /><text x={n.x - n.w / 2 + 2} y={n.y - n.h / 2 + 5.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">{n.num}</text></g>}
                      <foreignObject x={n.x - n.w / 2 + 4} y={n.y - n.h / 2 + 2} width={n.w - 8} height={n.h - 4} style={{ pointerEvents: "none" }}>
                        <div className="flex h-full flex-col items-center justify-center text-center leading-tight" style={{ fontSize: 0 }}>
                          <span style={{ fontSize: n.side ? 10.5 : 12, fontWeight: 700, color: "#3b1d08" }}>{n.title}</span>
                          <span style={{ fontSize: n.side ? 8.5 : 9, color: "#7a6250" }}>{n.ml}</span>
                        </div>
                      </foreignObject>
                    </g>
                  );
                })}
              </svg>
              <div className="mt-1 flex flex-wrap justify-center gap-3 text-[11px] text-muted-foreground">
                <span><span className="mr-1 inline-block h-0.5 w-5 bg-[#7a4a24] align-middle" />on</span>
                <span><span className="mr-1 inline-block w-5 border-t-2 border-dashed border-[#b8a99a] align-middle" />off</span>
                <span><span className="mr-1 inline-block rounded-full bg-[#0f766e] px-1.5 text-[10px] font-bold text-white">3</span>ഇപ്പോൾ ആ stage-ൽ</span>
              </div>
            </div>
            {drawPanel}
            {isAdmin && requests.length > 0 && (
              <div className="space-y-2 rounded-2xl border bg-card p-4">
                <h2 className="font-semibold">ചോദിച്ച പുതിയ arrows ({requests.length})</h2>
                <ul className="space-y-1.5 text-sm">{requests.map((q) => <li key={q.id} className="rounded-lg border border-dashed p-2"><b>{titleOf(q.from_node)} → {titleOf(q.to_node)}</b><span className="block text-xs text-muted-foreground">{q.purpose}</span><span className="text-[11px] text-amber-700">Claude ഉണ്ടാക്കാൻ ബാക്കി</span></li>)}</ul>
              </div>
            )}
            <details className="rounded-2xl border bg-card p-4">
              <summary className="min-h-[32px] cursor-pointer font-semibold">എല്ലാ വഴികളും ഒന്നിച്ച് (list)</summary>
              <div className="mt-3 space-y-3">
                {NODES.filter((n) => ROUTES.some((r) => r.from === n.id)).map((n) => (
                  <div key={n.id} className="space-y-1.5">
                    <p className="text-sm font-medium">{n.num ? `${code(n.id)}. ` : ""}{n.title}</p>
                    {ROUTES.filter((r) => r.from === n.id).map((r) => row(r))}
                  </div>
                ))}
              </div>
            </details>
            {isAdmin && events.length > 0 && (
              <details className="rounded-2xl border bg-card p-4">
                <summary className="min-h-[32px] cursor-pointer font-semibold">മാറ്റങ്ങൾ</summary>
                <ul className="mt-2 space-y-1 text-sm">{events.map((e) => <li key={e.id} className="flex justify-between gap-2"><span>{e.enabled ? "ചേർത്തു" : "മാറ്റി"}: {label(e.route_key)}</span><span className="shrink-0 text-xs text-muted-foreground">{new Date(e.changed_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></li>)}</ul>
              </details>
            )}
          </>}
        </>}
      </div>
    </AdminShell>
  );
}

function RouteRow({ r, on, admin, onPick, onToggle, pending, busy, onConfirm, onCancel }: { r: PipelineRoute; on: boolean; admin: boolean; onPick?: () => void; onToggle: (on: boolean) => void; pending?: boolean | null; busy?: boolean; onConfirm?: () => void; onCancel?: () => void }) {
  const asking = pending === true || pending === false;
  return (
    <div className={cn("rounded-xl border", on ? "bg-background" : "border-dashed bg-muted/40", asking && "border-2 border-solid border-primary")}>
      <div className="flex items-start gap-2 p-2.5">
        <button type="button" onClick={onPick} disabled={!onPick} className="min-w-0 flex-1 text-left">
          <p className={cn("text-sm font-medium", !on && "text-muted-foreground")}>→ {nodeById(r.to).num ? `${code(r.to)}. ` : ""}{nodeById(r.to).title}{r.label ? ` · ${r.label}` : ""}{!on && <span className="ml-1 text-xs font-normal">(ഇപ്പോൾ off)</span>}</p>
          <p className="text-xs text-muted-foreground">{r.how}</p>
        </button>
        {r.locked ? <Badge variant="outline" className="shrink-0 gap-1"><Lock className="h-3 w-3" />എപ്പോഴും</Badge>
          : !admin ? <Badge variant={on ? "secondary" : "outline"} className="shrink-0">{on ? "on" : "off"}</Badge>
          : asking ? null
          : on ? <Button size="sm" variant="ghost" className="h-10 shrink-0 text-destructive" onClick={() => onToggle(false)} aria-label="Remove arrow"><Trash2 className="mr-1 h-4 w-4" />മാറ്റുക</Button>
          : <Button size="sm" variant="outline" className="h-10 shrink-0 border-emerald-600 text-emerald-700" onClick={() => onToggle(true)} aria-label="Add arrow"><Plus className="mr-1 h-4 w-4" />ചേർക്കുക</Button>}
      </div>
      {asking && (
        <div className="space-y-2 border-t bg-primary/5 p-3">
          <p className="text-sm font-semibold">{pending ? "ഈ വഴി ചേർക്കട്ടെ?" : "ഈ വഴി മാറ്റട്ടെ?"}</p>
          <p className="text-sm">{pending ? `ചേർത്താൽ: ${r.how}.` : r.offMeans}</p>
          <p className="text-xs text-muted-foreground">എല്ലാ staff-നും ഉടനെ ബാധകം. Data ഒന്നും delete ആകില്ല, എപ്പോൾ വേണമെങ്കിലും തിരിച്ച് മാറ്റാം.</p>
          <div className="flex gap-2">
            <Button className={cn("h-11 flex-1", pending ? "bg-emerald-600 text-white hover:bg-emerald-700" : "bg-destructive text-destructive-foreground hover:bg-destructive/90")} disabled={busy} onClick={onConfirm}><Check className="mr-1 h-4 w-4" />{busy ? "..." : pending ? "Confirm, ചേർക്കുക" : "Confirm, മാറ്റുക"}</Button>
            <Button variant="outline" className="h-11 flex-1" disabled={busy} onClick={onCancel}>വേണ്ട</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The same lines and arrows as the Total map, cut down to one stage: its own routes and the stages they touch. */
function FocusMap({ sel, isOn, counts, onPick }: { sel: NodeId; isOn: (k: PipelineRoute["key"]) => boolean; counts: Partial<Record<NodeId, number>>; onPick: (id: NodeId) => void }) {
  const routes = ROUTES.filter((r) => r.from === sel || r.to === sel);
  const ids = new Set<NodeId>([sel, ...routes.flatMap((r) => [r.from, r.to])]);
  const nodes = NODES.filter((n) => ids.has(n.id));
  const top = Math.min(...nodes.map((n) => n.y - n.h / 2)) - 22;
  const bottom = Math.max(...nodes.map((n) => n.y + n.h / 2)) + 14;
  return (
    <div className="rounded-2xl border bg-card p-2">
      <svg viewBox={`0 ${top} 360 ${bottom - top}`} className="mx-auto block h-auto w-full max-w-md select-none" role="img" aria-label={`${nodeById(sel).title}: വഴികൾ`}>
        <defs>
          <marker id="fah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#c2410c" /></marker>
          <marker id="fahin" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#7a4a24" /></marker>
          <marker id="fahoff" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#b8a99a" /></marker>
        </defs>
        {sel === "lead" && <path d={`M180 ${top + 4} L180 10`} stroke="#7a4a24" strokeWidth="1.6" markerEnd="url(#fahin)" />}
        {routes.map((r) => {
          const on = isOn(r.key);
          const out = r.from === sel;
          const [lx, ly] = edgeLabelAt(r);
          const color = !on ? "#b8a99a" : out ? "#c2410c" : "#7a4a24";
          return (
            <g key={r.key}>
              <path d={edgePath(r)} fill="none" stroke={color} strokeWidth={out ? 2.4 : 1.6} strokeDasharray={on ? undefined : "4 4"} markerEnd={`url(#${!on ? "fahoff" : out ? "fah" : "fahin"})`} />
              {(r.label || !on) && <text x={lx} y={ly} textAnchor="middle" fontSize="9.5" fill={!on ? "#9a8a7a" : out ? "#c2410c" : "#5a2d0c"} stroke="#fff" strokeWidth="3" paintOrder="stroke" fontWeight={out ? 700 : 500}>{on ? r.label : `✕ ${r.label || "off"}`}</text>}
            </g>
          );
        })}
        {nodes.map((n) => {
          const me = n.id === sel;
          return (
            <g key={n.id} onClick={() => !me && onPick(n.id)} className={me ? undefined : "cursor-pointer"}>
              <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx="10" fill={me ? "#fff1e6" : n.side ? "#faf6f1" : "#ffffff"} stroke={me ? "#c2410c" : n.side ? "#d9c3a8" : "#7a4a24"} strokeWidth={me ? 2.6 : 1.3} />
              {counts[n.id] ? <g><rect x={n.x + n.w / 2 - 24} y={n.y - n.h / 2 - 8} width="26" height="15" rx="7.5" fill="#0f766e" /><text x={n.x + n.w / 2 - 11} y={n.y - n.h / 2 + 3} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#fff">{counts[n.id]}</text></g> : null}
              {n.num && <g><circle cx={n.x - n.w / 2 + 2} cy={n.y - n.h / 2 + 2} r="9" fill={me ? "#c2410c" : "#5a2d0c"} /><text x={n.x - n.w / 2 + 2} y={n.y - n.h / 2 + 5.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">{n.num}</text></g>}
              <foreignObject x={n.x - n.w / 2 + 4} y={n.y - n.h / 2 + 2} width={n.w - 8} height={n.h - 4} style={{ pointerEvents: "none" }}>
                <div className="flex h-full flex-col items-center justify-center text-center leading-tight" style={{ fontSize: 0 }}>
                  <span style={{ fontSize: n.side ? 10.5 : 12, fontWeight: 700, color: "#3b1d08" }}>{n.title}</span>
                  <span style={{ fontSize: n.side ? 8.5 : 9, color: "#7a6250" }}>{n.ml}</span>
                </div>
              </foreignObject>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap justify-center gap-3 text-[11px] text-muted-foreground">
        <span><span className="mr-1 inline-block h-0.5 w-5 bg-[#c2410c] align-middle" />ഇവിടെ നിന്ന് പോകുന്നത്</span>
        <span><span className="mr-1 inline-block h-0.5 w-5 bg-[#7a4a24] align-middle" />ഇങ്ങോട്ട് വരുന്നത്</span>
        <span><span className="mr-1 inline-block w-5 border-t-2 border-dashed border-[#b8a99a] align-middle" />off</span>
      </div>
      <p className="mt-1 text-center text-[11px] text-muted-foreground">മറ്റൊരു stage-ൽ തൊട്ടാൽ അതിലേക്ക് പോകാം</p>
    </div>
  );
}
