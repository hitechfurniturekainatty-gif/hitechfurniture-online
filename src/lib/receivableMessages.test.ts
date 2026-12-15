import { describe, expect, it } from "vitest";
import { balanceMessage, parseReceivableRow, parseReceivableText } from "./receivableMessages";

describe("parseReceivableRow", () => {
  it("reads bill, name, place and mobile from the line, amount from its column", () => {
    expect(parseReceivableRow(["26ZC1234 Rajesh Kumar Kalpetta 9876543210", "15,500"])).toMatchObject({ bill: "26ZC1234", name: "Rajesh Kumar", place: "Kalpetta", phone: "9876543210", amount: 15500 });
  });
  it("takes the last 10 digits when 91 is in front or digits are glued", () => {
    expect(parseReceivableRow(["26ZC987 Anu Meppadi919876543210", "2000"])).toMatchObject({ bill: "26ZC987", name: "Anu", place: "Meppadi", phone: "9876543210" });
    expect(parseReceivableRow(["26ZC9871 Anu Meppadi +91 98765 43210", "2000"])?.phone).toBe("9876543210");
  });
  it("reads an amount written on the same pasted line", () => {
    expect(parseReceivableRow(["26ZC555 Suresh Pulpally 9446012345 8,000"])).toMatchObject({ phone: "9446012345", amount: 8000, place: "Pulpally", name: "Suresh" });
  });
  it("skips header rows", () => {
    expect(parseReceivableRow(["Particulars", "Balance"])).toBeNull();
  });
  it("parses pasted text with tabs", () => {
    expect(parseReceivableText("Particulars\tAmount\n26ZC1001 Babu Kalpetta 9895000001\t12000\n").length).toBe(1);
  });
});

describe("balanceMessage", () => {
  it("has the balance, HDFC details and Google Pay in both languages", () => {
    for (const lang of ["ml", "en"] as const) {
      const m = balanceMessage(lang, { name: "Babu", bill: "26ZC1001", amount: 12000 });
      expect(m).toContain("₹12,000");
      expect(m).toContain("50200098013737");
      expect(m).toContain("HDFC0001593");
      expect(m).toContain("9895134482 (Abdul Raheem)");
      expect(m).toContain("Kalpetta");
    }
  });
});
