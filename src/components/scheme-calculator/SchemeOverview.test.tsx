import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SchemeOverview } from "./SchemeOverview";
import type { VendorMonth } from "./types";

const month = (m: number, qty: number): VendorMonth => ({
  party_id: "p", fy_year: 2026, month: m, scheme_kind: "bogo",
  scheme_config: { rules: [{ purchaseItem: "pampero st", matchMode: "family", familyExplicit: true, buyQty: 8, freeQty: 1, freeItem: "Pampero ST 75x60x6" }] },
  purchases_text: "", purchase_rows: [], benefit_receipts: [],
  invoices: qty ? [{ id: "i", label: "A", rows: [{ id: "r", item: "RP PAMPERO ST 75X60X6", qty, price: 8000, amountWithTax: 8000 * qty, mrp: 10000 }] }] : [],
});

describe("SchemeOverview", () => {
  it("shows an achieved scheme, KPI and lets the user mark it received", async () => {
    const onMarkReceived = vi.fn().mockResolvedValue(undefined);
    render(<SchemeOverview fy={2026} months={[month(4, 9)]} records={[]} onMarkReceived={onMarkReceived} onAddScheme={vi.fn()} />);
    expect(screen.getByText(/Scheme achieved/)).toBeTruthy();
    expect(screen.getByText("Total benefit on MRP")).toBeTruthy();
    fireEvent.click(screen.getByText(/Mark received/));
    fireEvent.click(screen.getByText("Save"));
    await waitFor(() => expect(onMarkReceived).toHaveBeenCalled());
    expect(onMarkReceived.mock.calls[0][2]).toMatchObject({ kind: "goods", qty: 1 });
  });

  it("shows the empty hint when there is no scheme", () => {
    render(<SchemeOverview fy={2026} months={[month(4, 0)].map((m) => ({ ...m, scheme_config: {} }))} records={[]} onMarkReceived={vi.fn()} onAddScheme={vi.fn()} />);
    expect(screen.getByText(/Add scheme/, { selector: "button" })).toBeTruthy();
  });
});
