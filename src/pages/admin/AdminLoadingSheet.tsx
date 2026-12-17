import { readQuotationBalances } from "@/lib/quotationPayments";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2, MapPin, Phone, Printer, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { formatINR } from "@/lib/brand";
import { indiaDateKey } from "@/lib/deliveryPlanning";
import { buildLoadingSheet, type SheetGroup, type SheetItemRow, type TripLink } from "@/lib/loadingSheet";

const COLS = "id,quotation_id,description,quantity,fulfillment_route,item_image_url,catalog_image_url,measurement_image_url,item_notes,delivered_at,quotation_number,party_name,party_place,party_phone,party_address,delivery_place,delivery_route_id,expected_delivery_date,balance_to_collect,commercial_status,order_confirmed,warehouse_ready,dispatch_driver_name,dispatch_vehicle_number";

const pretty = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { weekday: "long", day: "2-digit", month: "short", year: "numeric" });
};

/**
 * Morning loading sheet: every delivery for one day, picture-wise, with quantity, phone,
 * route and balance to collect only. No rates, totals or advance, so it can be handed to the
 * loading and delivery team. Print it, or save it as PDF from the print dialog.
 */
export default function AdminLoadingSheet() {
  const navigate = useNavigate();
  const { user, loading: authLoading, isOfficeStaff, isDelivery, isWarehouse } = useAuth();
  const [params, setParams] = useSearchParams();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date")! : indiaDateKey();
  const [groups, setGroups] = useState<SheetGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const allowed = isOfficeStaff || isDelivery || isWarehouse;

  useEffect(() => {
    if (authLoading) return;
    if (!user) { navigate("/auth", { replace: true }); return; }
    if (!allowed) { navigate("/admin", { replace: true }); return; }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, allowed, day]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const tripRes = await supabase.from("trips")
        .select("id, status, assigned_driver_id, trip_quotations(quotation_id, stop_order, delivered_at)")
        .eq("trip_date", day).is("deleted_at", null);
      if (tripRes.error) throw tripRes.error;
      const trips = (tripRes.data ?? []).filter((t) => !["cancelled", "completed"].includes(t.status ?? ""));
      const driverIds = [...new Set(trips.map((t) => t.assigned_driver_id).filter(Boolean))] as string[];
      const prof = driverIds.length
        ? await supabase.from("profiles").select("user_id, display_name").in("user_id", driverIds)
        : { data: [] as { user_id: string; display_name: string | null }[], error: null };
      const nameOf = new Map((prof.data ?? []).map((p) => [p.user_id, p.display_name]));
      const links: TripLink[] = trips.flatMap((t) => (t.trip_quotations ?? [])
        .filter((tq) => !tq.delivered_at)
        .map((tq) => ({ quotation_id: tq.quotation_id, trip_id: t.id, stop_order: tq.stop_order, driver: t.assigned_driver_id ? nameOf.get(t.assigned_driver_id) ?? null : null })));
      const tripQ = [...new Set(links.map((l) => l.quotation_id))];

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const wo = supabase.from("warehouse_order_items") as any;
      const [byDate, byTrip] = await Promise.all([
        wo.select(COLS).gte("expected_delivery_date", day).lt("expected_delivery_date", nextDay(day)).is("delivered_at", null),
        tripQ.length ? (supabase.from("warehouse_order_items") as any).select(COLS).in("quotation_id", tripQ).is("delivered_at", null) : Promise.resolve({ data: [], error: null }),
      ]);
      if (byDate.error) throw byDate.error;
      if (byTrip.error) throw byTrip.error;
      const seen = new Set<string>();
      const rows = ([...(byDate.data ?? []), ...(byTrip.data ?? [])] as SheetItemRow[]).filter((r) => !seen.has(r.id) && !!seen.add(r.id));
      const qIds = [...new Set(rows.map((r) => r.quotation_id))];
      const routeIds = [...new Set(rows.map((r) => r.delivery_route_id).filter(Boolean))] as string[];
      const [routes, ledger] = await Promise.all([
        routeIds.length ? supabase.from("delivery_routes").select("id, name").in("id", routeIds) : Promise.resolve({ data: [], error: null }),
        qIds.length ? readQuotationBalances(qIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (ledger.error) throw ledger.error;
      const routeNames = new Map(((routes.data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
      const balances = new Map(((ledger.data ?? []) as { quotation_id: string | null; pending_amount: number }[])
        .filter((r) => r.quotation_id).map((r) => [r.quotation_id!, Number(r.pending_amount)]));
      setGroups(buildLoadingSheet(day, rows, links, routeNames, balances));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the sheet.");
    } finally {
      setLoading(false);
    }
  };

  const totals = useMemo(() => {
    const stops = groups.flatMap((g) => g.stops);
    const items = stops.flatMap((s) => s.items);
    return { stops: stops.length, pieces: items.reduce((a, i) => a + i.quantity, 0), notReady: items.filter((i) => !i.ready).length, balance: stops.reduce((a, s) => a + s.balance, 0) };
  }, [groups]);

  if (authLoading || (loading && !groups.length && !error)) {
    return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>;
  }

  return (
    <div className="mx-auto max-w-4xl bg-background p-4 print:max-w-none print:p-0 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="ghost" size="sm" asChild><Link to="/admin/delivery"><ArrowLeft className="mr-1 h-4 w-4" />Delivery</Link></Button>
        <Input type="date" value={day} onChange={(e) => e.target.value && setParams({ date: e.target.value }, { replace: true })} className="h-10 w-[170px]" />
        <Button variant="outline" size="sm" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
        <Button size="sm" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print / Save PDF</Button>
      </div>

      <header className="mb-4 border-b-2 border-primary pb-3">
        <h1 className="text-xl font-bold">Loading sheet · {pretty(day)}</h1>
        <p className="text-sm text-muted-foreground">
          {totals.stops} customers · {totals.pieces} pieces{totals.notReady ? ` · ${totals.notReady} items not ready` : ""} · Balance to collect {formatINR(totals.balance)}
        </p>
      </header>

      {error && <p className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
      {!error && !groups.length && (
        <p className="rounded-lg border p-6 text-center text-muted-foreground">ഈ ദിവസം delivery ഒന്നും plan ചെയ്തിട്ടില്ല. Quotation-ൽ delivery date അല്ലെങ്കിൽ trip ഇടുക.</p>
      )}

      {groups.map((g) => (
        <section key={g.key} className="mb-6">
          <h2 className="mb-2 rounded bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground print:bg-black print:text-white">{g.title} ({g.stops.length})</h2>
          <div className="space-y-3">
            {g.stops.map((s, n) => (
              <article key={s.quotation_id} className="break-inside-avoid rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{n + 1}. {s.name} <span className="text-xs font-normal text-muted-foreground">{s.code}</span></p>
                    <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                      {s.phone && <a href={`tel:${s.phone}`} className="inline-flex items-center gap-1 text-foreground"><Phone className="h-3.5 w-3.5" />{s.phone}</a>}
                      <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{[s.place, s.address].filter(Boolean).join(" · ").slice(0, 90)}</span>
                      {s.route && <span>Route: {s.route}</span>}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Balance to collect</p>
                    <p className="text-lg font-bold">{formatINR(s.balance)}</p>
                  </div>
                </div>
                {!s.confirmed && <Badge variant="destructive" className="mt-2">Order not confirmed. Check with office.</Badge>}
                <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 print:grid-cols-4">
                  {s.items.map((i) => (
                    <li key={i.id} className="rounded border p-1.5">
                      {i.photo
                        ? <img src={i.photo} alt="" loading="lazy" className="h-24 w-full rounded bg-muted object-contain" />
                        : <div className="flex h-24 w-full items-center justify-center rounded bg-muted text-xs text-muted-foreground">No photo</div>}
                      <p className="mt-1 line-clamp-2 text-xs font-medium">{i.description}</p>
                      <p className="text-xs"><b>Qty {i.quantity}</b> · {i.ready ? "Ready" : <span className="text-destructive">Not ready</span>}</p>
                      {i.note && <p className="line-clamp-2 text-[11px] text-muted-foreground">{i.note}</p>}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs print:hidden"><Link className="underline" to={`/delivery-note/${s.quotation_id}`}>Open delivery slip</Link></p>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function nextDay(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const n = new Date(Date.UTC(y, m - 1, d + 1));
  return n.toISOString().slice(0, 10);
}
