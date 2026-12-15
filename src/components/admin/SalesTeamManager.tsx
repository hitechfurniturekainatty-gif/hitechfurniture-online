import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";

type U = { user_id: string; display_name: string | null; email: string | null; role: string | null };

/** Admin switch: which staff logins get Balance Follow-up for their own customers (salesman-wise). */
export default function SalesTeamManager() {
  const { user } = useAuth();
  const [users, setUsers] = useState<U[]>([]);
  const [team, setTeam] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const load = async () => {
    const [{ data }, t] = await Promise.all([
      supabase.functions.invoke("list-staff-users"),
      (supabase as any).from("receivables_team").select("user_id,salesman_name"),
    ]);
    setUsers((((data as any)?.users ?? []) as U[]).filter((u) => u.role === "staff"));
    const m: Record<string, string> = {};
    for (const r of t.data ?? []) m[r.user_id] = r.salesman_name;
    setTeam(m);
  };
  useEffect(() => { load(); }, []);
  const toggle = async (u: U, on: boolean) => {
    setBusy(u.user_id);
    const name = (u.display_name || u.email || "Salesman").trim();
    const { error } = on
      ? await (supabase as any).from("receivables_team").insert({ user_id: u.user_id, salesman_name: name, added_by: user?.id })
      : await (supabase as any).from("receivables_team").delete().eq("user_id", u.user_id);
    setBusy(null);
    if (error) { toast({ title: "Could not save", description: error.message, variant: "destructive" }); return; }
    toast({ title: on ? `${name} now sees his customers' balances` : `${name} removed from balance follow-up` });
    load();
  };
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div>
          <p className="text-sm font-semibold">Sales team for balance follow-up</p>
          <p className="text-xs text-muted-foreground">A salesman who is switched on sees Balance Follow-up in his menu, with only his own customers' balances (no PIN). Give each balance to a salesman with the Salesman box on it. Others see nothing.</p>
        </div>
        {users.length === 0 ? <p className="text-xs text-muted-foreground">Loading staff…</p> : users.map((u) => (
          <div key={u.user_id} className="flex items-center justify-between gap-3 rounded-lg border p-2.5">
            <div className="min-w-0"><p className="truncate text-sm font-medium">{u.display_name || u.email}</p><p className="truncate text-xs text-muted-foreground">{u.email}</p></div>
            <Switch checked={!!team[u.user_id]} disabled={busy === u.user_id} onCheckedChange={(v) => toggle(u, v)} aria-label={`Balance follow-up for ${u.display_name || u.email}`} />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
