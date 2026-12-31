import { MeasurementReply } from '@/components/admin/MeasurementReply';
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AdminShell } from "@/components/admin/AdminShell";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { Loader2, Plus, MapPin, Phone, Ruler, CheckCircle2, Clock, ArrowRight } from "lucide-react";
import { Trash2 } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ContactPicker } from "@/components/admin/ContactPicker";
import { scrollFocusedIntoView } from "@/lib/mobileFocusScroll";
import { softDelete } from "@/lib/softDelete";

type Task = {
  item_ids?: string[];
  completion_note?: string | null;
  id: string;
  customer_name: string;
  customer_place: string;
  customer_phone: string | null;
  customer_address: string | null;
  requirement: string | null;
  status: string;
  assigned_to: string | null;
  created_at: string;
  completed_at: string | null;
  visit_date?: string | null;
  delivery_route_id?: string | null;
  draft_quotation_id: string | null;
};

type StaffOpt = { user_id: string; email: string | null; display_name: string | null; whatsapp_number: string | null; role: string | null };

const AdminMeasurementTasks = () => {
  const { user, isOfficeStaff, isMeasurementStaff, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [diaryParams] = useSearchParams();
  const [replyTask, setReplyTask] = useState<Task | null>(null);
  const [staffFilter, setStaffFilter] = useState("all");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [staff, setStaff] = useState<StaffOpt[]>([]);
  const [routes, setRoutes] = useState<{id: string; name: string}[]>([]);
  const [routeFilter, setRouteFilter] = useState("all");
  const [dayFilter, setDayFilter] = useState("");
  const [scheduleSaving, setScheduleSaving] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    customer_name: "",
    customer_place: "",
    customer_phone: "",
    customer_address: "",
    requirement: "",
    assigned_to: "",
  });

  const load = async () => {
    setLoading(true);
    const [{ data, error }, routeResult] = await Promise.all([
      supabase.from("measurement_tasks").select("*").is("deleted_at", null).order("created_at", { ascending: false }),
      supabase.from("delivery_routes").select("id,name").eq("is_active", true).is("deleted_at", null).order("name"),
    ]);
    setLoadError(error?.message || routeResult.error?.message || "");
    if (!error) setTasks((data ?? []) as Task[]);
    if (!routeResult.error) setRoutes(routeResult.data ?? []);
    setLoading(false);
  };

  const loadStaff = async () => {
    if (!isOfficeStaff) return;
    const { data, error } = await supabase.functions.invoke("list-staff-users");
    if (error) {
      toast({ title: "Couldn't load staff list", description: error.message, variant: "destructive" });
      return;
    }
    const all = (data?.users ?? []) as StaffOpt[];
    setStaff(all.filter((u) => u.role === "measurement_staff" || u.role === "staff" || u.role === "admin"));
  };

  useEffect(() => {
    load();
    loadStaff();
  }, [isOfficeStaff]);

  const create = async () => {
    if (!form.customer_name || !form.customer_place || !form.assigned_to) {
      toast({ title: "Customer name, place and assignee required", variant: "destructive" });
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("measurement_tasks").insert({
      customer_name: form.customer_name.trim(),
      customer_place: form.customer_place.trim(),
      customer_phone: form.customer_phone.trim() || null,
      customer_address: form.customer_address.trim() || null,
      requirement: form.requirement.trim() || null,
      assigned_to: form.assigned_to,
      created_by: user?.id ?? null,
    });
    setSaving(false);
    if (error) {
      toast({ title: "Create failed", description: error.message, variant: "destructive" });
      return;
    }

    // Auto-open WhatsApp to the assignee with task details
    const assignee = staff.find((s) => s.user_id === form.assigned_to);
    const wa = (assignee?.whatsapp_number || "").replace(/[^0-9]/g, "");
    if (wa) {
      const lines = [
        `Hi ${assignee?.display_name || "team"},`,
        ``,
        `New measurement task assigned:`,
        `• Customer: ${form.customer_name.trim()}`,
        `• Place: ${form.customer_place.trim()}`,
      ];
      if (form.customer_phone.trim()) lines.push(`• Phone: ${form.customer_phone.trim()}`);
      if (form.customer_address.trim()) lines.push(`• Address: ${form.customer_address.trim()}`);
      if (form.requirement.trim()) lines.push(`• Requirement: ${form.requirement.trim()}`);
      lines.push(``, `Please open the app to start measurement.`, `— Hitech Furniture & Interiors`);
      const msg = encodeURIComponent(lines.join("\n"));
      window.open(`https://wa.me/${wa}?text=${msg}`, "_blank");
      toast({ title: "Task assigned", description: `WhatsApp opened for ${assignee?.display_name || "assignee"}` });
    } else {
      toast({
        title: "Task assigned",
        description: assignee ? "No WhatsApp number on file for this staff. Add one in Staff Management." : "Assigned.",
      });
    }

    setOpen(false);
    setForm({ customer_name: "", customer_place: "", customer_phone: "", customer_address: "", requirement: "", assigned_to: "" });
    load();
  };

  const startingMeasurement = useRef(false);
  const [startingTaskId, setStartingTaskId] = useState<string | null>(null);
  const startMeasurement = async (t: Task) => {
    if (t.item_ids?.length) {
      if (t.status === "pending") {
        const { error } = await supabase.from("measurement_tasks").update({ status: "in_progress" }).eq("id", t.id).select("id").single();
        if (error) { toast({ title: "Could not start task", description: error.message, variant: "destructive" }); return; }
        setTasks(list => list.map(x => x.id === t.id ? { ...x, status: "in_progress" } : x));
      }
      setReplyTask({ ...t, status: "in_progress" }); return;
    }
    if (startingMeasurement.current) return;
    startingMeasurement.current = true;
    setStartingTaskId(t.id);
    try {
      if (t.draft_quotation_id) {
        navigate(`/admin/quotations/${t.draft_quotation_id}`);
        return;
      }
      // Recover an already-created draft after a failed link or interrupted request.
      const { data: existing, error: lookupError } = await supabase.from("quotations")
        .select("id").eq("source_task_id", t.id).is("deleted_at", null)
        .order("created_at", { ascending: true }).limit(1).maybeSingle();
      if (lookupError) throw lookupError;
      let q = existing;
      if (!q) {
    // create draft quotation
    const { data: qid, error: qidErr } = await supabase.rpc("next_quotation_id", {
      _party: t.customer_name,
      _place: t.customer_place,
    });
    if (qidErr) {
      toast({ title: "Failed to create draft", description: qidErr.message, variant: "destructive" });
      return;
    }
    const { data: created, error } = await supabase.from("quotations").insert({
      quotation_id: qid as string,
      party_name: t.customer_name,
      party_place: t.customer_place,
      party_phone: t.customer_phone,
      party_address: t.customer_address,
      notes: t.requirement,
      status: "drafted",
      created_by: user?.id ?? null,
      source_task_id: t.id,
      delivery_route_id: t.delivery_route_id,
    }).select("id").single();
    if (error || !created) {
      toast({ title: "Failed to create draft", description: error?.message, variant: "destructive" });
      return;
    }

        q = created;
        // Leads first: a measurement draft waits behind its lead until the customer confirms.
        try { await (supabase as any).rpc("link_quote_lead", { p_quotation_id: created.id }); } catch { /* the draft is saved; the lead link is retried from Leads */ }
      }
      const { data: linked, error: linkError } = await supabase.from("measurement_tasks")
        .update({ draft_quotation_id: q.id, status: "in_progress" })
        .eq("id", t.id).select("id").single();
      if (linkError || !linked) throw linkError || new Error("Task link was not saved");
      navigate(`/admin/quotations/${q.id}`);
    } catch (error) {
      toast({ title: "Could not open measurement", description: "Task link could not be verified. Please retry; any saved draft will be reused.", variant: "destructive" });
    } finally {
      startingMeasurement.current = false;
      setStartingTaskId(null);
    }
  };

  const [profileNames, setProfileNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!isOfficeStaff) return;
    void supabase.from("profiles").select("user_id,display_name").then(({ data }) =>
      setProfileNames(Object.fromEntries((data ?? []).filter((p) => p.display_name).map((p) => [p.user_id, p.display_name as string]))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOfficeStaff]);
  const staffName = (id: string) => {
    const s = staff.find((x) => x.user_id === id);
    return s?.display_name || profileNames[id] || s?.email || id.slice(0, 8);
  };

  const deleteTask = async (t: Task) => {
    if (!confirm(`Delete task for "${t.customer_name}"? It will be moved to Trash for 30 days.`)) return;
    const { error } = await softDelete("measurement_tasks", t.id);
    if (error) {
      toast({ title: "Delete failed", description: error.message, variant: "destructive" });
      return;
    }
    setTasks((prev) => prev.filter((x) => x.id !== t.id));
    toast({ title: "Task moved to Trash" });
  };

  const monitored = tasks.filter(t => staffFilter === "all" || t.assigned_to === staffFilter);
  const myTasks = tasks.filter((t) => t.assigned_to === user?.id);
  const poolTasks = tasks.filter((t) => !t.assigned_to);
  const otherTasks = tasks.filter((t) => t.assigned_to && t.assigned_to !== user?.id);
  const pending = (list: Task[]) => list.filter((t) => t.status !== "completed" && (staffFilter === "all" || t.assigned_to === staffFilter)
    && (routeFilter === "all" || (routeFilter === "unassigned" ? !t.delivery_route_id : t.delivery_route_id === routeFilter))
    && (!dayFilter || t.visit_date === dayFilter))
    .sort((a, b) => (a.visit_date || "9999").localeCompare(b.visit_date || "9999") || a.customer_place.localeCompare(b.customer_place));

  const schedule = async (task: Task, patch: { visit_date?: string | null; delivery_route_id?: string | null }) => {
    setScheduleSaving(task.id);
    const { error } = await supabase.from("measurement_tasks").update(patch as any).eq("id", task.id);
    setScheduleSaving(null);
    if (error) { toast({ title: "Schedule not saved", description: error.message, variant: "destructive" }); return; }
    setTasks((previous) => previous.map((t) => t.id === task.id ? { ...t, ...patch } : t));
    toast({ title: "Visit schedule saved" });
  };
  const done = (list: Task[]) => list.filter((t) => t.status === "completed" && (staffFilter === "all" || t.assigned_to === staffFilter));

  const claimTask = async (t: Task) => {
    if (!user?.id) return;
    const { error } = await supabase
      .from("measurement_tasks")
      .update({ assigned_to: user.id })
      .eq("id", t.id);
    if (error) {
      toast({ title: "Couldn't pick up task", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Task picked up", description: "It's now in your My tasks list." });
    load();
  };

  const TaskCard = ({ t, mine }: { t: Task; mine: boolean }) => (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold truncate">{t.customer_name}</p>
            <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5"><MapPin className="h-3 w-3" />{t.customer_place}</p>
            {t.customer_phone && <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5"><Phone className="h-3 w-3" />{t.customer_phone}</p>}
            {t.completion_note && <p className="mt-2 text-sm">Reply: {t.completion_note}</p>}
            {t.requirement && <p className="text-sm mt-2 text-foreground/80">{t.requirement}</p>}
            {!mine && isOfficeStaff && t.assigned_to && (
              <p className="text-xs mt-2 text-muted-foreground">Assigned to: <span className="font-medium text-foreground">{staffName(t.assigned_to)}</span></p>
            )}
            {!t.assigned_to && (
              <p className="text-xs mt-2 text-amber-600 dark:text-amber-400 font-medium">Unassigned — shared pool</p>
            )}
          </div>
          <Badge variant={t.status === "completed" ? "default" : t.status === "in_progress" ? "secondary" : "outline"}>
            {t.status === "completed" ? <CheckCircle2 className="mr-1 h-3 w-3" /> : <Clock className="mr-1 h-3 w-3" />}
            {t.status}
          </Badge>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <div><Label className="text-xs">Visit date / പോകേണ്ട ദിവസം</Label><Input aria-label={`Visit date for ${t.customer_name}`} type="date" defaultValue={t.visit_date || ""} disabled={scheduleSaving === t.id || t.status === "completed" || !(mine || isOfficeStaff)} onBlur={(event) => { const value = event.target.value || null; if (value !== t.visit_date) void schedule(t, {visit_date: value}); }} /></div>
          <div><Label className="text-xs">Route / റൂട്ട്</Label><Select value={t.delivery_route_id || "unassigned"} disabled={scheduleSaving === t.id || t.status === "completed" || !(mine || isOfficeStaff)} onValueChange={(value) => schedule(t, {delivery_route_id: value === "unassigned" ? null : value})}><SelectTrigger aria-label={`Route for ${t.customer_name}`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="unassigned">Not assigned</SelectItem>{routes.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</SelectContent></Select></div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {(mine || isOfficeStaff) && t.status !== "completed" && (
            <Button size="sm" disabled={startingTaskId !== null} onClick={() => startMeasurement(t)}>
              <Ruler className="mr-1.5 h-3.5 w-3.5" /> {t.draft_quotation_id ? "Continue" : "Start measurement"}
            </Button>
          )}
          {!t.assigned_to && t.status !== "completed" && (isMeasurementStaff || isOfficeStaff) && (
            <Button size="sm" variant="secondary" onClick={() => claimTask(t)}>
              Pick up
            </Button>
          )}
          {t.item_ids?.length && t.status === "completed" ? <Button size="sm" variant="outline" onClick={() => setReplyTask(t)}>View measurement reply</Button> : null}
          {t.draft_quotation_id && (
            <Button size="sm" variant="outline" asChild>
              <Link to={`/admin/quotations/${t.draft_quotation_id}`}>Open draft <ArrowRight className="ml-1 h-3 w-3" /></Link>
            </Button>
          )}
          {isAdmin && (
            <Button size="sm" variant="outline" className="text-destructive ml-auto" onClick={() => deleteTask(t)}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );

  return (
    <AdminShell>
      <MeasurementReply task={replyTask} onClose={() => setReplyTask(null)} onSaved={load} />
      {diaryParams.get("task") && tasks.find(t => t.id === diaryParams.get("task")) && <section className="mb-5 rounded-2xl border-2 border-teal-500 p-3"><p className="mb-2 text-sm font-semibold">Opened from My Diary</p><TaskCard t={tasks.find(t => t.id === diaryParams.get("task"))!} mine={tasks.find(t => t.id === diaryParams.get("task"))?.assigned_to === user?.id} /></section>}
      {isOfficeStaff && <label className="mb-4 block">Monitor staff<select className="ml-3 rounded border p-2" value={staffFilter} onChange={e => setStaffFilter(e.target.value)}><option value="all">All staff</option>{staff.map(s => <option key={s.user_id} value={s.user_id}>{s.display_name || s.email}</option>)}</select></label>}
      {isOfficeStaff && <MeasurementDayReport tasks={monitored} routes={routes} staffName={staffName} />}
      <div className="mb-4 grid grid-cols-3 gap-3">
        {[['Pending', monitored.filter(t => t.status === 'pending').length], ['In progress', monitored.filter(t => t.status === 'in_progress').length], ['Completed', monitored.filter(t => t.status === 'completed').length]].map(([label,count]) => <div key={label} className="rounded-xl border bg-muted/30 p-3"><p className="text-sm">{label}</p><p className="text-2xl font-semibold">{count}</p></div>)}
      </div>
      <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl">Measurement Tasks</h1>
          <p className="mt-1 text-sm text-muted-foreground sm:text-base">Assign field staff to capture customer measurements.</p>
        </div>
        {isOfficeStaff && (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button className="w-full sm:w-auto"><Plus className="mr-2 h-4 w-4" /> New task</Button></DialogTrigger>
            <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-full flex-col gap-0 rounded-none p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:rounded-lg">
              <DialogHeader className="shrink-0 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
                <DialogTitle>Assign measurement task</DialogTitle>
              </DialogHeader>
              <div
                className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6"
                onFocusCapture={scrollFocusedIntoView}
              >
                <div className="flex justify-end">
                  <ContactPicker
                    onPick={({ name, tel, place, address }) =>
                      setForm((f) => ({
                        ...f,
                        customer_name: name || f.customer_name,
                        customer_phone: tel || f.customer_phone,
                        customer_place: place || f.customer_place,
                        customer_address: address || f.customer_address,
                      }))
                    }
                  />
                </div>
                <div className="space-y-1.5"><Label>Customer name *</Label><Input value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Place *</Label><Input value={form.customer_place} onChange={(e) => setForm({ ...form, customer_place: e.target.value })} /></div>
                  <div className="space-y-1.5"><Label>Phone</Label><Input inputMode="tel" value={form.customer_phone} onChange={(e) => setForm({ ...form, customer_phone: e.target.value })} /></div>
                </div>
                <div className="space-y-1.5"><Label>Address</Label><Textarea rows={2} value={form.customer_address} onChange={(e) => setForm({ ...form, customer_address: e.target.value })} /></div>
                <div className="space-y-1.5"><Label>Requirement / brief</Label><Textarea rows={2} value={form.requirement} onChange={(e) => setForm({ ...form, requirement: e.target.value })} placeholder="e.g. L-shape sofa for living room, modular wardrobe..." /></div>
                <div className="space-y-1.5">
                  <Label>Assign to *</Label>
                  <Select value={form.assigned_to} onValueChange={(v) => setForm({ ...form, assigned_to: v })}>
                    <SelectTrigger><SelectValue placeholder="Select staff" /></SelectTrigger>
                    <SelectContent>
                      {staff.map((s) => (
                        <SelectItem key={s.user_id} value={s.user_id}>
                          {s.display_name || s.email} {s.role === "measurement_staff" ? "(Field)" : s.role === "admin" ? "(Admin)" : "(Staff)"}{!s.whatsapp_number ? " — no WhatsApp" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <DialogFooter className="shrink-0 flex-col-reverse gap-2 border-t border-border bg-background px-4 py-3 sm:flex-row sm:px-6 sm:py-4">
                <Button variant="outline" onClick={() => setOpen(false)} className="w-full sm:w-auto">Cancel</Button>
                <Button onClick={create} disabled={saving} className="w-full sm:w-auto">{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Assign</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="mb-4 grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-3">
        <div><Label>Filter by visit date</Label><Input type="date" value={dayFilter} onChange={(event) => setDayFilter(event.target.value)} /></div>
        <div><Label>Filter by route</Label><Select value={routeFilter} onValueChange={setRouteFilter}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All routes</SelectItem><SelectItem value="unassigned">Route not assigned</SelectItem>{routes.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</SelectContent></Select></div>
        <div className="flex items-end"><Button variant="outline" onClick={() => {setDayFilter(""); setRouteFilter("all");}}>Show all pending visits</Button></div>
        <p className="text-xs text-muted-foreground sm:col-span-3">ദിവസവും റൂട്ടും തിരഞ്ഞെടുത്താൽ ആ വഴിയിലുള്ള pending visits കാണാം. തീയതി നൽകാത്ത tasks കാണാൻ date filter clear ചെയ്യുക.</p>
      </div>
      {loadError && <div role="alert" className="mb-3 rounded border border-destructive p-3 text-sm">Tasks/routes could not be loaded: {loadError} <Button variant="outline" size="sm" onClick={load}>Retry</Button></div>}
      {loading ? (
        <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : (
        <Tabs defaultValue="mine">
          <TabsList className="w-full justify-start overflow-x-auto [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:w-auto">
            <TabsTrigger value="mine" className="whitespace-nowrap">My tasks ({pending(myTasks).length})</TabsTrigger>
            <TabsTrigger value="pool" className="whitespace-nowrap">Shared pool ({pending(poolTasks).length})</TabsTrigger>
            {isOfficeStaff && <TabsTrigger value="all" className="whitespace-nowrap">All ({pending(otherTasks).length + pending(myTasks).length})</TabsTrigger>}
            <TabsTrigger value="done" className="whitespace-nowrap">Completed ({done(tasks).length})</TabsTrigger>
          </TabsList>
          <TabsContent value="mine" className="mt-4">
            <div className="grid gap-3 md:grid-cols-2">
              {pending(myTasks).map((t) => <TaskCard key={t.id} t={t} mine />)}
              {pending(myTasks).length === 0 && <p className="col-span-full text-center text-muted-foreground py-8">No pending tasks.</p>}
            </div>
          </TabsContent>
          <TabsContent value="pool" className="mt-4">
            <div className="grid gap-3 md:grid-cols-2">
              {pending(poolTasks).map((t) => <TaskCard key={t.id} t={t} mine={false} />)}
              {pending(poolTasks).length === 0 && <p className="col-span-full text-center text-muted-foreground py-8">No unassigned tasks in the shared pool.</p>}
            </div>
          </TabsContent>
          {isOfficeStaff && (
            <TabsContent value="all" className="mt-4">
              <div className="grid gap-3 md:grid-cols-2">
                {pending(tasks).map((t) => <TaskCard key={t.id} t={t} mine={t.assigned_to === user?.id} />)}
                {pending(tasks).length === 0 && <p className="col-span-full text-center text-muted-foreground py-8">No pending tasks.</p>}
              </div>
            </TabsContent>
          )}
          <TabsContent value="done" className="mt-4">
            <div className="grid gap-3 md:grid-cols-2">
              {done(tasks).map((t) => <TaskCard key={t.id} t={t} mine={t.assigned_to === user?.id} />)}
              {done(tasks).length === 0 && <p className="col-span-full text-center text-muted-foreground py-8">No completed tasks yet.</p>}
            </div>
          </TabsContent>
        </Tabs>
      )}
    </AdminShell>
  );
};

/** Today's measurement work: given today, done today and still pending, per staff member and per route (with a map). */
export function MeasurementDayReport({ tasks, routes, staffName }: { tasks: Task[]; routes: { id: string; name: string }[]; staffName: (id: string) => string }) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const dayOf = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "");
  const given = tasks.filter((t) => dayOf(t.created_at) === today);
  const doneToday = tasks.filter((t) => t.status === "completed" && dayOf(t.completed_at) === today);
  const pending = tasks.filter((t) => t.status !== "completed");
  const people = [...new Set([...given, ...doneToday, ...pending].map((t) => t.assigned_to || ""))];
  const byRoute = new Map<string, Task[]>();
  for (const t of pending) { const k = t.delivery_route_id || ""; byRoute.set(k, [...(byRoute.get(k) ?? []), t]); }
  const routeName = (id: string) => (id ? routes.find((r) => r.id === id)?.name ?? "Route" : "Route ഇട്ടിട്ടില്ല");
  const mapLink = (list: Task[]) => {
    const stops = [...new Set(list.map((t) => (t.customer_address || t.customer_place || "").trim()).filter(Boolean))].slice(0, 9);
    if (!stops.length) return null;
    const dest = stops[stops.length - 1];
    const via = stops.slice(0, -1).map((x) => `${x}, Kerala`).join("|");
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent("Hitech Furniture, Kalpetta")}&destination=${encodeURIComponent(`${dest}, Kerala`)}${via ? `&waypoints=${encodeURIComponent(via)}` : ""}`;
  };
  return (
    <details className="mb-4 rounded-2xl border bg-card p-3" open>
      <summary className="cursor-pointer font-semibold">ഇന്നത്തെ measurement report</summary>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-muted/40 p-2"><p className="text-xs text-muted-foreground">ഇന്ന് കൊടുത്തത്</p><p className="text-2xl font-semibold">{given.length}</p></div>
        <div className="rounded-xl bg-emerald-50 p-2 dark:bg-emerald-950/30"><p className="text-xs text-muted-foreground">ഇന്ന് ചെയ്തത്</p><p className="text-2xl font-semibold text-emerald-700">{doneToday.length}</p></div>
        <div className="rounded-xl bg-amber-50 p-2 dark:bg-amber-950/30"><p className="text-xs text-muted-foreground">ബാക്കി</p><p className="text-2xl font-semibold text-amber-700">{pending.length}</p></div>
      </div>
      {people.length > 0 && (
        <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Staff</th><th className="text-right">കൊടുത്തത്</th><th className="text-right">ചെയ്തത്</th><th className="text-right">ബാക്കി</th></tr></thead>
          <tbody>{people.map((id) => <tr key={id || "pool"} className="border-t"><td className="py-1">{id ? staffName(id) : "Shared pool"}</td><td className="text-right">{given.filter((t) => (t.assigned_to || "") === id).length}</td><td className="text-right">{doneToday.filter((t) => (t.assigned_to || "") === id).length}</td><td className="text-right font-semibold">{pending.filter((t) => (t.assigned_to || "") === id).length}</td></tr>)}</tbody></table>
      )}
      {byRoute.size > 0 && <div className="mt-3 space-y-2"><p className="text-sm font-semibold">Route തിരിച്ച് ബാക്കി</p>
        {[...byRoute.entries()].map(([rid, list]) => { const link = mapLink(list); return (
          <div key={rid || "none"} className="rounded-xl border p-2 text-sm">
            <div className="flex items-center justify-between gap-2"><b>{routeName(rid)} · {list.length}</b>{link && <a href={link} target="_blank" rel="noreferrer" className="rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted">Map-ൽ വഴി കാണുക</a>}</div>
            <p className="mt-1 text-xs text-muted-foreground">{list.map((t) => `${t.customer_name} (${t.customer_place}${t.visit_date ? `, ${new Date(t.visit_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""})`).join(" · ")}</p>
          </div>); })}
      </div>}
    </details>
  );
}

export default AdminMeasurementTasks;
