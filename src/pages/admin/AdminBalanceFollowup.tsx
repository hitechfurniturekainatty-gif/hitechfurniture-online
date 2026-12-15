import { Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import ReceivableFollowupCRM from "@/components/admin/ReceivableFollowupCRM";
import OrderReceivablesPanel from "@/components/admin/OrderReceivablesPanel";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useReceivablesSalesman } from "@/hooks/useReceivablesSalesman";

/** Balance follow-up for a salesman: only his own customers' balances, no PIN. Admins use Backlog & Receivables. */
export default function AdminBalanceFollowup() {
  const { loading, user, isAdmin } = useAuth();
  const team = useReceivablesSalesman();
  if (loading || team.loading) return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>;
  if (!user) return <Navigate to="/auth" replace />;
  if (isAdmin) return <Navigate to="/admin/receivables" replace />;
  if (!team.isSalesman) return <Navigate to="/admin" replace />;
  return (
    <AdminShell>
      <div className="space-y-8">
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="p-4">
            <p className="text-sm font-semibold">Balance follow-up · {team.name}</p>
            <p className="mt-1 text-xs text-muted-foreground">Only your customers' balances show here. Call or WhatsApp them, save the date they promise, and record what you receive. The office checks every payment.</p>
          </CardContent>
        </Card>
        <ReceivableFollowupCRM />
        <section className="space-y-3 border-t border-border pt-8"><OrderReceivablesPanel /></section>
      </div>
    </AdminShell>
  );
}
