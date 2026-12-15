import { describe, expect, it } from "vitest";
import { buildLoadingSheet, sheetPhoto, type SheetItemRow } from "./loadingSheet";

const row = (o: Partial<SheetItemRow>): SheetItemRow => ({
  id: "i1", quotation_id: "q1", description: "Sofa", quantity: 1, fulfillment_route: "ready",
  item_image_url: null, catalog_image_url: "https://x/cat.jpg", measurement_image_url: null, item_notes: null,
  delivered_at: null, quotation_number: "QTE1", party_name: "Anu", party_place: "Kalpetta", party_phone: "9000000000",
  party_address: null, delivery_place: null, delivery_route_id: null, expected_delivery_date: "2026-12-16",
  balance_to_collect: 5000, commercial_status: "order", order_confirmed: true, warehouse_ready: true,
  dispatch_driver_name: null, dispatch_vehicle_number: null, ...o,
});

describe("sheetPhoto", () => {
  it("never uses the catalogue photo for a custom item", () => {
    expect(sheetPhoto(row({ fulfillment_route: "custom" }))).toBeNull();
    expect(sheetPhoto(row({}))).toBe("https://x/cat.jpg");
    expect(sheetPhoto(row({ fulfillment_route: "custom", item_image_url: "https://x/own.jpg" }))).toBe("https://x/own.jpg");
  });
});

describe("buildLoadingSheet", () => {
  it("keeps only the day's open items, groups by trip, and uses the ledger balance", () => {
    const rows = [
      row({ id: "a" }),
      row({ id: "b", description: "Chair", quantity: 4 }),
      row({ id: "c", quotation_id: "q2", expected_delivery_date: "2026-12-17", party_name: "Later" }),
      row({ id: "d", quotation_id: "q3", delivered_at: "2026-12-15", party_name: "Done" }),
      row({ id: "e", quotation_id: "q4", commercial_status: "lost", party_name: "Lost" }),
      row({ id: "f", quotation_id: "q5", expected_delivery_date: null, party_name: "On trip" }),
    ];
    const g = buildLoadingSheet("2026-12-16", rows, [{ quotation_id: "q5", trip_id: "t1", stop_order: 1, driver: "Ravi" }], new Map(), new Map([["q1", 3000]]));
    const names = g.flatMap((x) => x.stops.map((s) => s.name));
    expect(names.sort()).toEqual(["Anu", "On trip"]);
    const anu = g.flatMap((x) => x.stops).find((s) => s.name === "Anu")!;
    expect(anu.items).toHaveLength(2);
    expect(anu.balance).toBe(3000);
    expect(g[0].title).toBe("Trip · Ravi");
    expect(g[g.length - 1].key).toBe("none");
  });
});
