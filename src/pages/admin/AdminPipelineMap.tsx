import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AdminShell } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { ArrowRight, ChevronLeft, ChevronRight, Lock, Plus, Play, Trash2, Undo2 } from "lucide-react";
import { NODES, ROUTES, SOURCES_NOTE, edgeLabelAt, edgePath, nodeById, usePipelineRoutes, type NodeId, type PipelineRoute, type RouteKey } from "@/lib/pipelineRoutes";
import { cn } from "@/lib/utils";
import { journeyStep } from "@/components/admin/QuotationJourney";

const A_TO_Z: NodeId[] = ["lead", "check", "quote", "order", "shop", "creditor", "billing", "delivery", "done"];
type Event = { id: string; route_key: string; enabled: boolean; changed_at: string };

export default function AdminPipelineMap() {
  const { isAdmin } = useAuth();
  const { isOn, refresh, error } = usePipelineRoutes();
  const [selNode, setSelNode] = useState<NodeId | null>(null);
  const [selRoute, setSelRoute] = useState<RouteKey | null>(null);
  const [showRemoved, setShowRemoved] = useState(true);
  const [confirm, setConfirm] = useState<{ route: PipelineRoute; on: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [events, setEvents] = useState<Event[]>([]);
  const [adding, setAdding] = useState(false);
  const [counts, setCounts] = useState<Partial<Record<NodeId, number>>>({});
  const [audit, setAudit] = useState<{ unknown_keys: string[]; unused_switches: string[] } | null>(null);

  // Live counts, worked out with the same rules the app uses (Quotation progress bar, lead status, check round calls).
  const loadCounts = async () => {
    const db = supabase as any;
    const [qs, ls] = await Promise.all([
      db.from("quotations").select("id,status,commercial_status,pipeline_stage,confirmed_at,delivered_at,document_type").is("deleted_at", null).neq("commercial_status", "lead").limit(5000),
      db.from("sales_leads").select("id,status,converted_quotation_id,duplicate_of").is("deleted_at", null).limit(5000),
    ]);
    if (qs.error || ls.error) return;
    const c: Partial<Record<NodeId, number>> = {};
    const add = (k: NodeId) => { c[k] = (c[k] ?? 0) + 1; };
    const monthAgo = Date.now() - 30 * 864e5;
    for (const q of qs.data ?? []) {
      if ((q.document_type ?? "quotation") === "po") continue;
      const st = String(q.status ?? "").toLowerCase();
      if (st === "rejected") { add("rejected"); continue; }
      const j = journeyStep(q);
      if (st === "delivered" || j >= 6) { if (q.delivered_at && new Date(q.delivered_at).getTime() >= monthAgo) add("done"); continue; }
      add((["quote", "order", "creditor", "billing", "delivery"] as NodeId[])[Math.max(0, j - 1)] ?? "quote");
    }
    const open = (ls.data ?? []).filter((l: any) => !l.duplicate_of && !l.converted_quotation_id && ["pending", "contacted"].includes(l.status));
    (ls.data ?? []).filter((l: any) => !l.duplicate_of && ["lost", "cancelled"].includes(l.status)).forEach(() => add("lost"));
    let checked = new Set<string>();
    if (open.length) {
      const f = await db.from("sales_lead_followups").select("lead_id").in("lead_id", open.map((l: any) => l.id)).in("outcome", ["interested", "showroom_visit", "quotation_requested"]);
      if (!f.error) checked = new Set((f.data ?? []).map((x: any) => x.lead_id));
    }
    for (const l of open) add(checked.has(l.id) ? "check" : "lead");
    setCounts(c);
  };
  const loadAudit = async () => {
    const r = await (supabase as any).rpc("pipeline_map_audit");
    if (!r.error) setAudit(r.data);
  };
  useEffect(() => { void loadCounts(); void loadAudit(); }, []);

  const loadEvents = async () => {
    const r = await (supabase as any).from("pipeline_route_events").select("id,route_key,enabled,changed_at").order("changed_at", { ascending: false }).limit(10);
    if (!r.error) setEvents(r.data ?? []);
  };
  useEffect(() => { if (isAdmin) void loadEvents(); }, [isAdmin]);

  const removed = ROUTES.filter((r) => !isOn(r.key));
  const route = selRoute ? ROUTES.find((r) => r.key === selRoute) ?? null : null;
  const node = selNode ? nodeById(selNode) : null;
  const step = selNode ? A_TO_Z.indexOf(selNode) : -1;
  const lit = useMemo(() => new Set(ROUTES.filter((r) => selNode && (r.from === selNode || r.to === selNode)).map((r) => r.key)), [selNode]);

  const pickNode = (id: NodeId) => { setSelNode(id); setSelRoute(null); };
  const pickRoute = (k: RouteKey) => { setSelRoute(k); setSelNode(null); };
  const go = (d: number) => { const i = step < 0 ? 0 : Math.min(A_TO_Z.length - 1, Math.max(0, step + d)); pickNode(A_TO_Z[i]); };

  const apply = async () => {
    if (!confirm || busy) return;
    setBusy(true);
    const r = await (supabase as any).rpc("set_pipeline_route", { p_key: confirm.route.key, p_enabled: confirm.on });
    setBusy(false);
    const err = r.error?.message || (r.data?.ok ? null : r.data?.error);
    if (err) {
      toast.error(err === "locked" ? "ഈ arrow മാറ്റാൻ പറ്റില്ല" : err === "need_one_order_route" ? "Order confirm ചെയ്യാൻ ഒരു വഴിയെങ്കിലും വേണം (Advance / Advance ഇല്ലാതെ)" : err);
    } else {
      toast.success(confirm.on ? "Arrow ചേർത്തു · ഈ വഴി ഇപ്പോൾ on" : "Arrow മാറ്റി · ഈ വഴി ഇപ്പോൾ off");
      await refresh(); void loadEvents();
    }
    setConfirm(null);
  };

  const label = (k: string) => { const r = ROUTES.find((x) => x.key === k); return r ? `${nodeById(r.from).title} → ${nodeById(r.to).title}${r.label ? ` (${r.label})` : ""}` : k; };

  return (
    <AdminShell>
      <div className="mx-auto max-w-3xl space-y-4">
        <div>
          <h1 className="font-display text-2xl">Pipeline map · വഴികൾ</h1>
          <p className="text-sm text-muted-foreground">Lead മുതൽ delivery വരെ ഒരു order പോകുന്ന വഴി. ഒരു box-ൽ തൊട്ടാൽ ആ stage, ഒരു arrow-ൽ തൊട്ടാൽ ആ വഴി.{isAdmin ? " Arrow മാറ്റിയാൽ app-ൽ ആ വഴി off ആകും, തിരിച്ച് ചേർത്താൽ on ആകും." : ""}</p>
        </div>
        {audit && (audit.unknown_keys.length > 0 || audit.unused_switches.length > 0) && (
          <p role="alert" className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm">⚠ Map app-മായി ഒത്തുപോകുന്നില്ല: {[...audit.unknown_keys.map((k) => `map-ൽ ഇല്ലാത്ത വഴി "${k}"`), ...audit.unused_switches.map((k) => `ഒരു function-ഉം ഉപയോഗിക്കാത്ത arrow "${k}"`)].join(", ")}. Claude-നോട് പറയുക.</p>
        )}
        {error && <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">Pipeline map load ആയില്ല: {error.message}</p>}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => go(step < 0 ? 0 : 1)}><Play className="mr-1 h-4 w-4" />{step < 0 ? "A to Z കാണുക" : "അടുത്തത്"}</Button>
          {step > 0 && <Button size="sm" variant="outline" onClick={() => go(-1)}><ChevronLeft className="mr-1 h-4 w-4" />മുമ്പത്തേത്</Button>}
          {isAdmin && <Button size="sm" variant="outline" onClick={() => setAdding((a) => !a)} disabled={!removed.length}><Plus className="mr-1 h-4 w-4" />Arrow ചേർക്കുക{removed.length ? ` (${removed.length})` : ""}</Button>}
          <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} />മാറ്റിയ arrows കാണിക്കുക</label>
        </div>

        {adding && isAdmin && (
          <div className="space-y-2 rounded-xl border bg-card p-3">
            <p className="text-sm font-medium">ഏത് വഴി ചേർക്കണം?</p>
            {removed.map((r) => (
              <button key={r.key} type="button" onClick={() => { setAdding(false); setConfirm({ route: r, on: true }); }} className="flex w-full items-start gap-2 rounded-lg border p-2 text-left text-sm hover:bg-muted">
                <Plus className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /><span><b>{label(r.key)}</b><span className="block text-xs text-muted-foreground">{r.how}</span></span>
              </button>
            ))}
            <p className="text-xs text-muted-foreground">പുതിയ തരം വഴി (ഈ list-ൽ ഇല്ലാത്തത്) വേണമെങ്കിൽ Claude-നോട് പറയുക, അത് ഉണ്ടാക്കി ഇവിടെ ചേർക്കും.</p>
          </div>
        )}

        <div className="rounded-2xl border bg-card p-2">
          <p className="mx-auto mb-1 max-w-md rounded-lg bg-muted/50 px-3 py-1.5 text-center text-[11px] text-muted-foreground"><Lock className="mr-1 inline h-3 w-3" />Website · App · Instagram · Facebook · Lead form · WhatsApp · Walk-in · Phone ↓</p>
          <svg viewBox="0 0 360 910" className="mx-auto block h-auto w-full max-w-md select-none" role="img" aria-label="Pipeline map: lead to delivery">
            <defs>
              <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#7a4a24" /></marker>
              <marker id="ahsel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#c2410c" /></marker>
              <marker id="ahoff" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="#b8a99a" /></marker>
            </defs>
            <path d="M180 2 L180 10" stroke="#7a4a24" strokeWidth="1.6" markerEnd="url(#ah)" />
            {ROUTES.map((r) => {
              const on = isOn(r.key);
              if (!on && !showRemoved) return null;
              const sel = selRoute === r.key || lit.has(r.key);
              const d = edgePath(r);
              const [lx, ly] = edgeLabelAt(r);
              return (
                <g key={r.key} onClick={() => pickRoute(r.key)} className="cursor-pointer">
                  <path d={d} stroke="transparent" strokeWidth="18" fill="none" />
                  <path d={d} fill="none" stroke={!on ? "#b8a99a" : sel ? "#c2410c" : "#7a4a24"} strokeWidth={sel ? 2.6 : 1.6} strokeDasharray={on ? undefined : "4 4"} markerEnd={`url(#${!on ? "ahoff" : sel ? "ahsel" : "ah"})`} opacity={on ? 1 : 0.8} />
                  {(r.label || !on) && (
                    <text x={lx} y={ly} textAnchor="middle" fontSize="9.5" fill={!on ? "#9a8a7a" : sel ? "#c2410c" : "#5a2d0c"} stroke="#fff" strokeWidth="3" paintOrder="stroke" fontWeight={sel ? 700 : 500}>
                      {!on ? `✕ ${r.label || "off"}` : r.label}
                    </text>
                  )}
                </g>
              );
            })}
            {NODES.map((n) => {
              const sel = selNode === n.id;
              return (
                <g key={n.id} onClick={() => pickNode(n.id)} className="cursor-pointer">
                  <rect x={n.x - n.w / 2} y={n.y - n.h / 2} width={n.w} height={n.h} rx="10" fill={sel ? "#fff1e6" : n.side ? "#faf6f1" : "#ffffff"} stroke={sel ? "#c2410c" : n.side ? "#d9c3a8" : "#7a4a24"} strokeWidth={sel ? 2.4 : 1.3} />
                  {counts[n.id] ? <g><rect x={n.x + n.w / 2 - 24} y={n.y - n.h / 2 - 8} width="26" height="15" rx="7.5" fill="#0f766e" /><text x={n.x + n.w / 2 - 11} y={n.y - n.h / 2 + 3} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#fff">{counts[n.id]}</text></g> : null}
                  {n.num && <g><circle cx={n.x - n.w / 2 + 2} cy={n.y - n.h / 2 + 2} r="9" fill={sel ? "#c2410c" : "#5a2d0c"} /><text x={n.x - n.w / 2 + 2} y={n.y - n.h / 2 + 5.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">{n.num}</text></g>}
                  <foreignObject x={n.x - n.w / 2 + 4} y={n.y - n.h / 2 + 2} width={n.w - 8} height={n.h - 4}>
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
            <span><span className="mr-1 inline-block w-5 border-t-2 border-dashed border-[#b8a99a] align-middle" />മാറ്റിയത് (off)</span>
            <span><Lock className="mr-0.5 inline h-3 w-3" />മാറ്റാൻ പറ്റാത്തത്</span>
            <span><span className="mr-1 inline-block rounded-full bg-[#0f766e] px-1.5 text-[10px] font-bold text-white">3</span>ഇപ്പോൾ ആ stage-ൽ</span>
          </div>
        </div>

        {node && (
          <div className="space-y-3 rounded-2xl border-2 border-primary/30 bg-card p-4">
            <div className="flex items-start gap-3">
              {node.num && <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">{node.num}</span>}
              <div className="min-w-0"><h2 className="text-lg font-semibold">{node.title}</h2><p className="text-sm text-muted-foreground">ആര്: {node.who}</p></div>
              {step >= 0 && <span className="ml-auto text-xs text-muted-foreground">{step + 1} / {A_TO_Z.length}</span>}
            </div>
            <p className="text-sm">{node.what}</p>
            {counts[node.id] ? <p className="text-sm font-medium text-[#0f766e]">ഇപ്പോൾ ഈ stage-ൽ: {counts[node.id]}{node.id === "done" ? " (കഴിഞ്ഞ 30 ദിവസം)" : ""}</p> : null}
            {node.id === "lead" && <p className="rounded-lg bg-muted/50 p-2 text-xs text-muted-foreground"><Lock className="mr-1 inline h-3 w-3" />{SOURCES_NOTE}</p>}
            {node.screen && <Button asChild size="sm" variant="secondary"><Link to={node.screen.to}>{node.screen.label} തുറക്കുക<ArrowRight className="ml-1 h-4 w-4" /></Link></Button>}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase text-muted-foreground">ഇവിടെ നിന്ന് പോകുന്ന വഴികൾ</p>
              {ROUTES.filter((r) => r.from === node.id).map((r) => <RouteRow key={r.key} r={r} on={isOn(r.key)} admin={isAdmin} onPick={() => pickRoute(r.key)} onToggle={(on) => setConfirm({ route: r, on })} />)}
              {!ROUTES.some((r) => r.from === node.id) && <p className="text-sm text-muted-foreground">ഇവിടെ വഴി അവസാനിക്കുന്നു.</p>}
            </div>
            {step >= 0 && step < A_TO_Z.length - 1 && <Button size="sm" onClick={() => go(1)}>അടുത്ത stage<ChevronRight className="ml-1 h-4 w-4" /></Button>}
          </div>
        )}

        {route && (
          <div className="space-y-2 rounded-2xl border-2 border-primary/30 bg-card p-4">
            <h2 className="text-base font-semibold">{nodeById(route.from).title} → {nodeById(route.to).title}{route.label ? ` · ${route.label}` : ""}</h2>
            <RouteRow r={route} on={isOn(route.key)} admin={isAdmin} onToggle={(on) => setConfirm({ route, on })} />
          </div>
        )}

        <div className="space-y-2 rounded-2xl border bg-card p-4">
          <h2 className="font-semibold">എല്ലാ വഴികളും (list)</h2>
          {NODES.filter((n) => ROUTES.some((r) => r.from === n.id)).map((n) => (
            <div key={n.id} className="space-y-1.5">
              <p className="text-sm font-medium">{n.num ? `${n.num}. ` : ""}{n.title}</p>
              {ROUTES.filter((r) => r.from === n.id).map((r) => <RouteRow key={r.key} r={r} on={isOn(r.key)} admin={isAdmin} onPick={() => pickRoute(r.key)} onToggle={(on) => setConfirm({ route: r, on })} />)}
            </div>
          ))}
        </div>

        {isAdmin && events.length > 0 && (
          <div className="rounded-2xl border bg-card p-4">
            <h2 className="mb-2 font-semibold">മാറ്റങ്ങൾ</h2>
            <ul className="space-y-1 text-sm">{events.map((e) => <li key={e.id} className="flex justify-between gap-2"><span>{e.enabled ? "ചേർത്തു" : "മാറ്റി"}: {label(e.route_key)}</span><span className="shrink-0 text-xs text-muted-foreground">{new Date(e.changed_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span></li>)}</ul>
          </div>
        )}
      </div>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.on ? "ഈ arrow ചേർക്കട്ടെ?" : "ഈ arrow മാറ്റട്ടെ?"}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                {confirm && <p className="font-medium text-foreground">{label(confirm.route.key)}</p>}
                {confirm && <p>{confirm.on ? `ഈ വഴി on ആകും: ${confirm.route.how}.` : confirm.route.offMeans}</p>}
                <p className="text-xs">എല്ലാ staff-നും ഉടനെ ബാധകം. Data ഒന്നും delete ആകില്ല, എപ്പോൾ വേണമെങ്കിലും തിരിച്ച് മാറ്റാം.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>വേണ്ട</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void apply(); }} className={confirm?.on ? "" : "bg-destructive text-destructive-foreground hover:bg-destructive/90"}>{confirm?.on ? "Arrow ചേർക്കുക" : "Arrow മാറ്റുക"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminShell>
  );
}

function RouteRow({ r, on, admin, onPick, onToggle }: { r: PipelineRoute; on: boolean; admin: boolean; onPick?: () => void; onToggle: (on: boolean) => void }) {
  return (
    <div className={cn("flex items-start gap-2 rounded-xl border p-2.5", on ? "bg-background" : "border-dashed bg-muted/40")}>
      <button type="button" onClick={onPick} disabled={!onPick} className="min-w-0 flex-1 text-left">
        <p className={cn("text-sm font-medium", !on && "text-muted-foreground line-through")}>→ {nodeById(r.to).num ? `${nodeById(r.to).num}. ` : ""}{nodeById(r.to).title}{r.label ? ` · ${r.label}` : ""}</p>
        <p className="text-xs text-muted-foreground">{r.how}</p>
        {!on && r.offMeans && <p className="text-xs text-amber-700">{r.offMeans}</p>}
      </button>
      {r.locked ? <Badge variant="outline" className="shrink-0 gap-1"><Lock className="h-3 w-3" />എപ്പോഴും</Badge>
        : !admin ? <Badge variant={on ? "secondary" : "outline"} className="shrink-0">{on ? "on" : "off"}</Badge>
        : on ? <Button size="sm" variant="ghost" className="h-9 shrink-0 text-destructive" onClick={() => onToggle(false)} aria-label="Remove arrow"><Trash2 className="mr-1 h-4 w-4" />മാറ്റുക</Button>
        : <Button size="sm" variant="outline" className="h-9 shrink-0" onClick={() => onToggle(true)}><Undo2 className="mr-1 h-4 w-4" />ചേർക്കുക</Button>}
    </div>
  );
}
