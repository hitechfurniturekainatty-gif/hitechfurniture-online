import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, Ruler } from "lucide-react";

type LeadLite = { id: string; customer_name: string; customer_place: string | null; requirement: string | null; converted_quotation_id: string | null };
type Person = { user_id: string; display_name: string | null; role: string };

const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); if (d.getDay() === 0) d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };

/**
 * Send a lead to the measurement staff (Harshid, 31 Dec 2026).
 * The lead stays a lead: its items go to a quotation draft that waits behind it, the staff member
 * gets the job in Measurement Tasks, and their reply comes back to this lead as "അളവ് കിട്ടി".
 */
export function LeadMeasurementDialog({ lead, onClose, onDone }: { lead: LeadLite | null; onClose: () => void; onDone: () => void }) {
  const [people, setPeople] = useState<Person[]>([]);
  const [routes, setRoutes] = useState<{ id: string; name: string }[]>([]);
  const [staffId, setStaffId] = useState("");
  const [routeId, setRouteId] = useState("");
  const [visitOn, setVisitOn] = useState(tomorrow());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!lead) return;
    setVisitOn(tomorrow()); setRouteId("");
    void (async () => {
      const [r, p, d] = await Promise.all([
        supabase.from("user_roles").select("user_id,role").in("role", ["measurement_staff", "staff", "admin"]),
        supabase.from("profiles").select("user_id,display_name"),
        (supabase as any).from("delivery_routes").select("id,name").eq("is_active", true).is("deleted_at", null).order("name"),
      ]);
      const names = Object.fromEntries((p.data ?? []).map((x) => [x.user_id, x.display_name]));
      const best = new Map<string, Person>();
      for (const row of r.data ?? []) {
        const prev = best.get(row.user_id);
        if (!prev || row.role === "measurement_staff") best.set(row.user_id, { user_id: row.user_id, role: row.role, display_name: names[row.user_id] ?? null });
      }
      const list = [...best.values()].sort((a, b) => (a.role === "measurement_staff" ? 0 : 1) - (b.role === "measurement_staff" ? 0 : 1) || (a.display_name ?? "").localeCompare(b.display_name ?? ""));
      setPeople(list);
      setStaffId((s) => s || list.find((x) => x.role === "measurement_staff")?.user_id || "");
      setRoutes(d.data ?? []);
    })();
  }, [lead]);

  const send = async () => {
    if (!lead || busy) return;
    if (!staffId) return toast.error("ആർക്കാണ് കൊടുക്കുന്നത് എന്ന് തിരഞ്ഞെടുക്കുക");
    setBusy(true);
    const { error } = await (supabase as any).rpc("assign_lead_measurement", { p_lead_id: lead.id, staff_id: staffId, route_id: routeId || null, visit_on: visitOn || null });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Measurement-ന് കൊടുത്തു · Measurement Tasks-ൽ കാണാം");
    onDone();
  };

  return (
    <Dialog open={!!lead} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2"><Ruler className="h-5 w-5" />Measurement-ന് കൊടുക്കുക</DialogTitle>
          <p className="text-sm text-muted-foreground">{lead?.customer_name}{lead?.customer_place ? ` · ${lead.customer_place}` : ""}. Lead ഇവിടെ തന്നെ നിൽക്കും; അളവ് കിട്ടിയാൽ ഈ lead-ൽ "അളവ് കിട്ടി" എന്ന് വരും, follow-up ഇന്നത്തേക്ക് ആകും.</p>
        </DialogHeader>
        {lead?.requirement && <p className="line-clamp-3 rounded-lg bg-muted/50 px-3 py-2 text-sm">{lead.requirement}</p>}
        <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">ആർക്ക്</span>
          <select aria-label="Measurement staff" className="h-11 w-full rounded-md border bg-background px-2" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">തിരഞ്ഞെടുക്കുക…</option>
            {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name || "Staff"}{p.role === "measurement_staff" ? " (Measurement)" : ""}</option>)}
          </select></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">പോകേണ്ട ദിവസം</span><Input type="date" className="h-11" value={visitOn} onChange={(e) => setVisitOn(e.target.value)} /></label>
          <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-muted-foreground">Route</span>
            <select aria-label="Route" className="h-11 w-full rounded-md border bg-background px-2" value={routeId} onChange={(e) => setRouteId(e.target.value)}>
              <option value="">പിന്നീട്</option>{routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select></label>
        </div>
        <div className="flex gap-2 pt-1">
          <Button variant="outline" className="h-11" disabled={busy} onClick={onClose}>വേണ്ട</Button>
          <Button className="h-11 flex-1" disabled={busy || !staffId} onClick={send}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Confirm · Measurement-ന് കൊടുക്കുക</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
