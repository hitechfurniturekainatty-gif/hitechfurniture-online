import { describe, expect, it } from "vitest";
import { incomingState, makerMessage, type IncomingRow } from "./AdminIncoming";
import { billingOrders } from "./AdminBillingQueue";

const row = (p: Partial<IncomingRow> = {}): IncomingRow => ({
  kind: "worker", ref_id: "r1", job_id: "j1", quotation_id: "q1", quotation_code: "2026/27-300 / Ravi / Kalpetta",
  party_name: "Ravi", party_phone: "9876543210", party_place: "Kalpetta", item_text: "Dining chair", qty: 2, done_qty: 0,
  maker_name: "Ayoob", maker_phone: "9000000000", ordered_on: "2026-12-20", due_on: "2027-01-03", next_followup_on: null,
  last_followup_on: null, followup_note: null, image_url: null, expected_delivery_date: "2027-01-05", ...p,
});

describe("incoming items", () => {
  it("flags late and call-today rows", () => {
    expect(incomingState(row({ due_on: "2026-12-19" }), "2026-12-20")).toBe("late");
    expect(incomingState(row({ next_followup_on: "2026-12-20" }), "2026-12-20")).toBe("call");
    expect(incomingState(row(), "2026-12-20")).toBe("ok");
  });
  it("never sends the customer's phone or delivery date to the maker", () => {
    const msg = makerMessage(row());
    expect(msg).not.toContain("9876543210");
    expect(msg).toContain("03 Jan");
    expect(msg).not.toContain("05 Jan");
    expect(msg).toContain("2026/27-300");
  });
});

describe("billing queue", () => {
  const line = (id: string, ready: boolean) => ({
    id, quotation_id: "q1", description: "Sofa", quantity: 1, delivered_at: null, dispatched_at: null,
    quotation_number: "2026/27-300 / Ravi / Kalpetta", party_name: "Ravi", party_place: "Kalpetta", party_phone: null,
    expected_delivery_date: "2027-01-05", balance_to_collect: 5000, order_confirmed: true, warehouse_ready: ready, readiness_label: null,
  });
  it("is ready to bill only when every open line is in", () => {
    const one = billingOrders([line("a", true), line("b", false)], new Map(), new Map());
    expect(one[0].ready).toBe(1);
    expect(one[0].open).toBe(2);
    const all = billingOrders([line("a", true), line("b", true)], new Map(), new Map());
    expect(all[0].ready).toBe(all[0].open);
  });
});

import { groupByQuotation } from "./AdminIncoming";
describe("groupByQuotation", () => {
  it("keeps the same item on two quotations apart and groups lines by quotation", () => {
    const base = { kind: "supplier" as const, job_id: null, party_phone: null, party_place: null, qty: 1, done_qty: null, maker_name: "ACP", maker_phone: null, ordered_on: null, next_followup_on: null, last_followup_on: null, followup_note: null, image_url: null, expected_delivery_date: null };
    const g = groupByQuotation([
      { ...base, ref_id: "1", quotation_id: "q1", quotation_code: "A-1", party_name: "X", item_text: "Flower stand", due_on: "2026-12-24" },
      { ...base, ref_id: "2", quotation_id: "q2", quotation_code: "A-2", party_name: "Y", item_text: "Flower stand", due_on: "2026-12-22" },
      { ...base, ref_id: "3", quotation_id: "q1", quotation_code: "A-1", party_name: "X", item_text: "Coffee table", due_on: "2026-12-26" },
    ]);
    expect(g.map((x) => [x.key, x.rows.length])).toEqual([["q2", 1], ["q1", 2]]);
  });
});
