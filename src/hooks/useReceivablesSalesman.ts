import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/** True when the signed-in user is on the sales team for balance follow-up (receivables_team). */
export function useReceivablesSalesman() {
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = useState<{ loading: boolean; isSalesman: boolean; name: string | null }>({ loading: true, isSalesman: false, name: null });
  useEffect(() => {
    if (authLoading) return;
    if (!user) { setState({ loading: false, isSalesman: false, name: null }); return; }
    let alive = true;
    (supabase as any).from("receivables_team").select("salesman_name").eq("user_id", user.id).maybeSingle()
      .then(({ data }: any) => { if (alive) setState({ loading: false, isSalesman: !!data, name: data?.salesman_name ?? null }); });
    return () => { alive = false; };
  }, [user?.id, authLoading]);
  return state;
}

export type SalesTeamMember = { user_id: string; salesman_name: string };
export async function loadSalesTeam(): Promise<SalesTeamMember[]> {
  const { data } = await (supabase as any).from("receivables_team").select("user_id,salesman_name").order("salesman_name");
  return (data ?? []) as SalesTeamMember[];
}
