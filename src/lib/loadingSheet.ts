/**
 * Daily loading sheet for the delivery team: who gets what on a given day, with item photos,
 * quantity, phone, route and ONLY the balance to collect (no totals, rates or advance).
 * Pure helpers so the grouping is testable.
 */
import { firstUrl } from "./firstUrl";

export type SheetItemRow = {
  id: string;
  quotation_id: string;
  description: string | null;
  quantity: number | null;
  fulfillment_route: string | null;
  item_image_url: string | null;
  catalog_image_url: string | null;
  measurement_image_url: string | null;
  item_notes: string | null;
  delivered_at: string | null;
  quotation_number: string | null;
  party_name: string | null;
  party_place: string | null;
  party_phone: string | null;
  party_address: string | null;
  delivery_place: string | null;
  delivery_route_id: string | null;
  expected_delivery_date: string | null;
  balance_to_collect: number | null;
  commercial_status: string | null;
  order_confirmed: boolean | null;
  warehouse_ready: boolean | null;
  dispatch_driver_name: string | null;
  dispatch_vehicle_number: string | null;
};

export type TripLink = { quotation_id: string; trip_id: string; stop_order: number | null; driver: string | null };

export type SheetItem = { id: string; description: string; quantity: number; photo: string | null; ready: boolean; note: string | null };

export type SheetStop = {
  quotation_id: string;
  code: string;
  name: string;
  phone: string | null;
  place: string;
  address: string | null;
  route: string | null;
  balance: number;
  confirmed: boolean;
  stop_order: number | null;
  items: SheetItem[];
};

export type SheetGroup = { key: string; title: string; stops: SheetStop[] };

/** Same rule as the delivery note: a custom item never shows the catalogue photo (it is only a reference). */
export function sheetPhoto(r: Pick<SheetItemRow, "item_image_url" | "catalog_image_url" | "measurement_image_url" | "fulfillment_route">): string | null {
  const custom = r.fulfillment_route === "custom";
  return firstUrl(r.item_image_url) || (custom ? null : firstUrl(r.catalog_image_url)) || firstUrl(r.measurement_image_url);
}

export function buildLoadingSheet(
  day: string,
  rows: SheetItemRow[],
  trips: TripLink[],
  routeNames: Map<string, string>,
  ledgerBalance: Map<string, number>,
): SheetGroup[] {
  const tripByQ = new Map(trips.map((t) => [t.quotation_id, t]));
  const onTrip = new Set(trips.map((t) => t.quotation_id));
  const live = rows.filter((r) => !r.delivered_at && (r.commercial_status ?? "") !== "lost");
  const wanted = new Set(
    live.filter((r) => (r.expected_delivery_date ?? "").slice(0, 10) === day || onTrip.has(r.quotation_id)).map((r) => r.quotation_id),
  );
  const stops = new Map<string, SheetStop>();
  for (const r of live) {
    if (!wanted.has(r.quotation_id)) continue;
    let s = stops.get(r.quotation_id);
    if (!s) {
      const t = tripByQ.get(r.quotation_id);
      s = {
        quotation_id: r.quotation_id,
        code: r.quotation_number ?? "",
        name: r.party_name ?? "Customer",
        phone: r.party_phone,
        place: r.party_place ?? "",
        address: r.delivery_place || r.party_address || null,
        route: r.delivery_route_id ? routeNames.get(r.delivery_route_id) ?? null : null,
        balance: Math.max(ledgerBalance.get(r.quotation_id) ?? Number(r.balance_to_collect ?? 0), 0),
        confirmed: false,
        stop_order: t?.stop_order ?? null,
        items: [],
      };
      stops.set(r.quotation_id, s);
    }
    s.confirmed = s.confirmed || !!r.order_confirmed;
    s.items.push({
      id: r.id,
      description: (r.description ?? "Item").trim(),
      quantity: Number(r.quantity ?? 1),
      photo: sheetPhoto(r),
      ready: !!r.warehouse_ready,
      note: r.item_notes?.trim() || null,
    });
  }
  const groups = new Map<string, SheetGroup>();
  for (const s of stops.values()) {
    const t = tripByQ.get(s.quotation_id);
    const first = rows.find((r) => r.quotation_id === s.quotation_id);
    const fallbackDriver = [first?.dispatch_driver_name, first?.dispatch_vehicle_number].filter(Boolean).join(" · ");
    const key = t ? `trip:${t.trip_id}` : s.route ? `route:${s.route}` : "none";
    const title = t ? `Trip · ${t.driver || fallbackDriver || "Driver not set"}` : s.route ? `Route · ${s.route}` : "No trip or route yet";
    if (!groups.has(key)) groups.set(key, { key, title, stops: [] });
    groups.get(key)!.stops.push(s);
  }
  const out = [...groups.values()];
  for (const g of out) g.stops.sort((a, b) => (a.stop_order ?? 999) - (b.stop_order ?? 999) || a.place.localeCompare(b.place));
  return out.sort((a, b) => Number(a.key === "none") - Number(b.key === "none") || a.title.localeCompare(b.title));
}
