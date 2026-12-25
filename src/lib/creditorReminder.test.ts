import { describe, expect, it } from "vitest";
import { creditorDue, creditorReminderText } from "./creditorQuotationGroups";

const row = (expected_on: string, status = "ordered") => ({ quotation_id: "q1", quotations: { quotation_id: "2026/27-216 / Test / Place" }, status, qty: 2, ordered_on: "2026-12-20", expected_on, received_on: null, item_text: "Custom-Cot" });

describe("creditor reminder", () => {
  it("gets firmer as the date comes near", () => {
    expect(creditorDue("2026-12-30", "2026-12-25").kind).toBe("later");
    expect(creditorDue("2026-12-27", "2026-12-25").kind).toBe("soon");
    expect(creditorDue("2026-12-25", "2026-12-25").kind).toBe("today");
    expect(creditorDue("2026-12-23", "2026-12-25")).toMatchObject({ kind: "late", days: -2 });
  });
  it("lists only waiting items, by quotation, with the date and a late note", () => {
    const t = creditorReminderText("ACP", [row("2026-12-23"), row("2026-12-28", "received")], (o) => o.item_text, "2026-12-25");
    expect(t).toContain("2026/27-216");
    expect(t).toContain("Custom-Cot × 2");
    expect(t).toContain("2 ദിവസം വൈകി");
    expect(t).toContain("ഇന്ന് തന്നെ");
    expect(t.match(/Custom-Cot/g)?.length).toBe(1);
  });
});
