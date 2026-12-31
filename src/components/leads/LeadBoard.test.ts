import { describe, expect, it } from "vitest";
import { leadColumn, type BoardLead } from "./LeadBoard";

const base: BoardLead = { id: "a", lead_code: "LD-2026-0001", customer_name: "X", customer_phone: null, customer_place: null, requirement: null, source: "walkin", status: "pending", stage: "new", assigned_to: null, next_follow_up_at: null, converted_quotation_id: null, created_at: "2026-12-31T00:00:00Z" };
const none = new Set<string>();

describe("lead board column", () => {
  it("puts each lead in the stage the Sales Board used", () => {
    expect(leadColumn(base, none)).toBe("new");
    expect(leadColumn({ ...base, status: "contacted", stage: "contacted" }, none)).toBe("contacted");
    expect(leadColumn({ ...base, status: "contacted", stage: "showroom_visit" }, none)).toBe("showroom_visit");
  });
  it("keeps a lead with a waiting quotation draft as a lead, in Quotation", () => {
    expect(leadColumn({ ...base, status: "contacted", stage: "quotation", converted_quotation_id: "q" }, none)).toBe("quotation");
  });
  it("shows measurement while the staff job is open", () => {
    expect(leadColumn({ ...base, status: "contacted", converted_quotation_id: "q" }, new Set(["a"]))).toBe("measurement");
  });
  it("counts only confirmed leads as orders and lost ones as lost", () => {
    expect(leadColumn({ ...base, status: "converted", converted_quotation_id: "q" }, none)).toBe("order");
    expect(leadColumn({ ...base, status: "lost", converted_quotation_id: "q" }, new Set(["a"]))).toBe("lost");
    expect(leadColumn({ ...base, status: "cancelled" }, none)).toBe("lost");
  });
});
