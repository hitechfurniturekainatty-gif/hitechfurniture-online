import { describe, expect, it } from "vitest";
import { deliveryBucket, itemState, type BoardItem } from "./orderBoard";

const base: BoardItem = { id: "i1", description: "Sofa 3+1+1", quantity: 1, fulfillment_route: "ready_stock", stock_decision: null, product_id: "p1", delivered_at: null };
const today = "2026-12-15";

describe("order board item state", () => {
  it("stock item is in stock", () => expect(itemState(base, [], [], today).state).toBe("in_stock"));
  it("CUSTOM described line with no order is not ordered", () =>
    expect(itemState({ ...base, product_id: null, description: "CUSTOM - Cot 6x6" }, [], [], today).state).toBe("not_ordered"));
  it("creditor order past its promised date is late", () => {
    const s = itemState({ ...base, fulfillment_route: "custom" }, [{ quotation_item_id: "i1", supplier_name: "Raju", status: "ordered", progress: "in_work", expected_on: "2026-12-12" }], [], today);
    expect(s).toMatchObject({ state: "creditor_late", supplier: "Raju", lateDays: 3 });
  });
  it("creditor order not yet due is with creditor", () =>
    expect(itemState({ ...base, fulfillment_route: "custom" }, [{ quotation_item_id: "i1", supplier_name: "Raju", status: "ordered", progress: "given", expected_on: "2026-12-20" }], [], today).state).toBe("with_creditor"));
  it("received order is arrived; delivered wins over all", () => {
    const o = [{ quotation_item_id: "i1", supplier_name: "Raju", status: "received" as const, progress: "ready", expected_on: "2026-12-10" }];
    expect(itemState({ ...base, fulfillment_route: "custom" }, o, [], today).state).toBe("arrived");
    expect(itemState({ ...base, delivered_at: "2026-12-14T10:00:00Z" }, o, [], today).state).toBe("delivered");
  });
  it("job marked ready counts as made", () =>
    expect(itemState({ ...base, fulfillment_route: "custom" }, [], [{ item_ids: ["i1"], status: "ready", warehouse_status: null }], today).state).toBe("made"));
});

describe("delivery bucket", () => {
  it("sorts dates", () => {
    expect(deliveryBucket(null, today)).toBe("none");
    expect(deliveryBucket("2026-12-14", today)).toBe("passed");
    expect(deliveryBucket("2026-12-15", today)).toBe("today");
    expect(deliveryBucket("2026-12-20", today)).toBe("week");
    expect(deliveryBucket("2027-01-20", today)).toBe("later");
  });
});
