import { describe, expect, it } from "vitest";
import { arrivedMessage, creditorListText, deliveryDayWords, deliveryDayWordsEn, indianPhone } from "./supplierOrders";

describe("creditor follow-up helpers", () => {
  it("normalises Indian phones", () => {
    expect(indianPhone("98951 34482")).toBe("919895134482");
    expect(indianPhone("+91 98951 34482")).toBe("919895134482");
    expect(indianPhone("09895134482")).toBe("919895134482");
    expect(indianPhone(null)).toBe("");
  });
  it("words the delivery day", () => {
    expect(deliveryDayWords("2026-12-15", "2026-12-15")).toBe("ഇന്ന്");
    expect(deliveryDayWords("2026-12-16", "2026-12-15")).toBe("നാളെ");
    expect(deliveryDayWords("2026-12-18", "2026-12-15")).toBe("18 Dec-ന്");
  });
  it("builds the arrived message with no price", () => {
    const m = arrivedMessage("Jhoney", ["Sofa"], "2026-12-16", "2026-12-15");
    expect(m).toContain("Jhoney");
    expect(m).toContain("Sofa");
    expect(m).toContain("നാളെ");
    expect(m).not.toMatch(/₹|Rs/);
  });
  it("drops the CUSTOM label for the customer", () => {
    const m = arrivedMessage("A", ["CUSTOM- Table", "CUSTOM – Sofa"], "2026-12-15", "2026-12-15");
    expect(m).toContain("2 സാധനങ്ങൾ (Table, Sofa)");
    expect(m).not.toMatch(/CUSTOM/);
  });
  it("lists pending pieces for a creditor", () => {
    const t = creditorListText("Ravi", [{ what: "Cot", qty: 1, expected_on: "2026-12-20" }]);
    expect(t).toContain("1. Cot × 1 (പറഞ്ഞ തീയതി 20 Dec)");
  });
});

describe("arrived message in English", () => {
  it("matches a customer who writes English", () => {
    const m = arrivedMessage("Jhoney", ["CUSTOM - Cot"], "2026-12-16", "2026-12-15", "en");
    expect(m).toContain("Hello Jhoney");
    expect(m).toContain("your Cot is ready");
    expect(m).toContain("deliver it tomorrow");
    expect(m).toContain("1 - Yes, please deliver");
    expect(deliveryDayWordsEn("2026-12-18", "2026-12-15")).toBe("on 18 Dec");
  });
});
