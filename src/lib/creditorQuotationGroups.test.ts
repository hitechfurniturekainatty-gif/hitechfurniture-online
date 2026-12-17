import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { creditorWaitingReport, groupCreditorQuotations } from "./creditorQuotationGroups";

const order = (quote: string | null, description: string, status = "ordered", due = "2026-12-28") => ({
  quotation_id: quote, quotations: quote ? { quotation_id: "Q-" + quote } : null,
  status, qty: 2, ordered_on: "2026-12-12", expected_on: due, received_on: status === "received" ? "2026-12-17" : null,
  description, customer: "Same Customer", customerPhone: "9876543210",
});

describe("supplier quotation reporting", () => {
  it("keeps two quotations for the same customer separate, and groups their waiting and received items", () => {
    const q1 = order("101","Dining table");
    const q1Received = order("101","Dining bench","received");
    const q2 = order("102","Wardrobe","ordered","2026-12-20");
    const stock = order(null,"Spare handles");
    expect(groupCreditorQuotations([q1, q1Received, q2, stock, order("103","Cancelled","cancelled")]))
      .toEqual([
        {quoteId:"102",reference:"Q-102",waiting:[q2],received:[]},
        {quoteId:"101",reference:"Q-101",waiting:[q1],received:[q1Received]},
        {quoteId:null,reference:"Stock purchases / no quotation",waiting:[stock],received:[]},
      ]);
  });
  it("copies references, quantities and due dates without client contacts or prices", () => {
    const report = creditorWaitingReport("ACP", [
      order("101","Table size 180 cm; rate: INR 25000; call 9876543210"),
      order("102","Sofa"),
      order("102","Already received","received"),
    ], row => row.description);
    expect(report).toContain("Q-101\n- Table size 180 cm");
    expect(report).toContain("Q-102\n- Sofa × 2 · Due 2026-12-28");
    for (const value of ["25000","9876543210","Already received","Same Customer"]) expect(report).not.toContain(value);
  });
});
