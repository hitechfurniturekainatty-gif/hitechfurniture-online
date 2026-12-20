import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { CheckCircle2, FileText, Loader2, Receipt, RefreshCw, Truck, Undo2 } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { formatINR } from "@/lib/brand";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type Line = {
  id: string; quotation_id: string; description: string | null; quantity: number | null; delivered_at: string | null;
  dispatched_at: string | null; quotation_number: string | null; party_name: string | null; party_place: string | null;
  party_phone: string | null; expected_delivery_date: string | null; balance_to_collect: number | null;
  order_confirmed: boolean | null; warehouse_ready: boolean | null; readiness_label: string | null;
};
type Bill = { id: string; billed_at: string | null; bill_no: string | null; delivery_route_id: string | null };
export type BillingOrder = {
  id: string; code: string; party: string; place: string; phone: string | null; due: string | null; balance: number;
  lines: Line[]; ready: number; open: number; billed_at: string | null; bill_no: string | null; route: string | null;
};

/** Group open lines into orders: ready to bill = every undelivered line has arrived / is in stock. */
export function billingOrders(lines: Line[], bills: Map<string, Bill>, routes: Map<string, string>): BillingOrder[] {
  const map = new Map<string, BillingOrder>();
  for (const l of lines) {
    if (l.delivered_at || !l.order_confirmed) continue;
    const b = bills.get(l.quotation_id);
    const o = map.get(l.quotation_id) ?? {
      id: l.quotation_id, code: (l.quotation_number ?? "").split(" / ")[0] || "Order", party: l.party_name ?? "Customer",
      place: l.party_place ?? "", phone: l.party_phone, due: l.expected_delivery_date, balance: Number(l.balance_to_collect ?? 0),
      lines: [], ready: 0, open: 0, billed_at: b?.billed_at ?? null, bill_no: b?.bill_no ?? null,
      route: b?.delivery_route_id ? routes.get(b.delivery_route_id) ?? null : null,
    };
    o.lines.push(l); o.open += 1; if (l.warehouse_ready) o.ready += 1;
    map.set(l.quotation_id, o);
  }
  return [...map.values()].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
}

const shortDate = (v: string | null) => v ? new Date(v + "T12:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "Date not set";

export default function AdminBillingQueue() {
  const [orders, setOrders] = useState<BillingOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"ready" | "part" | "billed">("ready");
  const [dialog, setDialog] = useState<{ order: BillingOrder; billNo: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    const lines: Line[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("warehouse_order_items")
        .select("id,quotation_id,description,quantity,delivered_at,dispatched_at,quotation_number,party_name,party_place,party_phone,expected_delivery_date,balance_to_collect,order_confirmed,warehouse_ready,readiness_label")
        .is("delivered_at", null).order("id").range(from, from + 999);
      if (error) { toast.error(error.message); setLoading(false); return; }
      lines.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const ids = [...new Set(lines.map((l) => l.quotation_id))];
    const [bq, rq] = await Promise.all([
      ids.length ? db.from("quotations").select("id,billed_at,bill_no,delivery_route_id").in("id", ids) : Promise.resolve({ data: [] }),
      db.from("delivery_routes").select("id,name"),
    ]);
    const bills = new Map<string, Bill>(((bq.data ?? []) as Bill[]).map((b) => [b.id, b]));
    const routes = new Map<string, string>(((rq.data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
    setOrders(billingOrders(lines, bills, routes));
    setLoading(false);
  };
  useEffect(() => { void load(); }, []);

  const ready = useMemo(() => orders.filter((o) => !o.billed_at && o.ready === o.open), [orders]);
  const part = useMemo(() => orders.filter((o) => !o.billed_at && o.ready < o.open), [orders]);
  const billed = useMemo(() => orders.filter((o) => !!o.billed_at), [orders]);
  const shown = tab === "ready" ? ready : tab === "part" ? part : billed;

  async function save(undo = false) {
    if (!dialog) return;
    setBusy(true);
    const { error } = await db.rpc("mark_quotation_billed", { p_quotation_id: dialog.order.id, p_bill_no: dialog.billNo, p_undo: undo });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(undo ? "Bill mark removed." : "Billed. The delivery team can now take it from Warehouse.");
    setDialog(null); void load();
  }

  return (
    <AdminShell>
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl">Billing · ബില്ല്</h1>
            <p className="text-sm text-muted-foreground">Orders whose items have all arrived. Open the bill sheet (items with model codes), make the bill in Output Books, then tap Billed. Billed orders go to the delivery team.</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw className="mr-1 h-4 w-4" />Refresh</Button>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={tab === "ready" ? "default" : "outline"} onClick={() => setTab("ready")}>Ready to bill ({ready.length})</Button>
          <Button size="sm" variant={tab === "part" ? "default" : "outline"} onClick={() => setTab("part")}>Still waiting for items ({part.length})</Button>
          <Button size="sm" variant={tab === "billed" ? "default" : "outline"} onClick={() => setTab("billed")}>Billed, to deliver ({billed.length})</Button>
        </div>

        {loading ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
          : shown.length === 0 ? <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">Nothing here right now.</p>
          : <div className="space-y-2">
            {shown.map((o) => (
              <Card key={o.id}>
                <CardContent className="space-y-2 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold"><Link to={`/admin/quotations/${o.id}`} className="font-mono text-primary hover:underline">{o.code}</Link> · {o.party}{o.place ? ` · ${o.place}` : ""}</p>
                      <p className="text-xs text-muted-foreground">Delivery {shortDate(o.due)}{o.route ? ` · Route ${o.route}` : " · Route not set"} · Balance {formatINR(o.balance)}</p>
                    </div>
                    <Badge variant={o.billed_at ? "default" : o.ready === o.open ? "secondary" : "outline"}>
                      {o.billed_at ? `Billed${o.bill_no ? ` · ${o.bill_no}` : ""}` : `${o.ready}/${o.open} items in`}
                    </Badge>
                  </div>
                  <ul className="space-y-0.5 text-xs">
                    {o.lines.map((l) => (
                      <li key={l.id} className="flex justify-between gap-2"><span className="truncate">{l.description} × {Number(l.quantity ?? 0)}</span><span className={l.warehouse_ready ? "text-emerald-700" : "text-amber-700"}>{l.warehouse_ready ? "In" : "Waiting"}</span></li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="outline" className="h-8" asChild><Link to={`/admin/quotations/${o.id}/billing`}><FileText className="mr-1 h-4 w-4" />Bill sheet</Link></Button>
                    {!o.billed_at && <Button size="sm" className="h-8" onClick={() => setDialog({ order: o, billNo: "" })}><Receipt className="mr-1 h-4 w-4" />Billed</Button>}
                    {o.billed_at && <Button size="sm" variant="outline" className="h-8" asChild><Link to="/admin/warehouse"><Truck className="mr-1 h-4 w-4" />Warehouse</Link></Button>}
                    {o.billed_at && <Button size="sm" variant="ghost" className="h-8" onClick={() => setDialog({ order: o, billNo: o.bill_no ?? "" })}><Undo2 className="mr-1 h-4 w-4" />Undo</Button>}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>}
      </div>

      <Dialog open={!!dialog} onOpenChange={(v) => { if (!v) setDialog(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{dialog?.order.billed_at ? "Remove the bill mark?" : "Mark as billed"}</DialogTitle>
            <DialogDescription>{dialog ? `${dialog.order.code} · ${dialog.order.party}` : ""}</DialogDescription>
          </DialogHeader>
          {!dialog?.order.billed_at && (
            <div className="space-y-1.5"><Label>Bill / invoice number (optional)</Label><Input value={dialog?.billNo ?? ""} onChange={(e) => dialog && setDialog({ ...dialog, billNo: e.target.value })} placeholder="e.g. INV-1042" /></div>
          )}
          {dialog && !dialog.order.billed_at && dialog.order.ready < dialog.order.open && <p className="text-xs text-amber-700">Some items have not arrived yet.</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
            {dialog?.order.billed_at
              ? <Button variant="destructive" onClick={() => void save(true)} disabled={busy}>Remove mark</Button>
              : <Button onClick={() => void save(false)} disabled={busy}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1 h-4 w-4" />}Billed</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}
