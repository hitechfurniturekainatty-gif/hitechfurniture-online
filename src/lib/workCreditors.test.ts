import { expect, it, vi } from "vitest";
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { assignCreditorItems, creditorKey, eligibleCreditorItem } from "./workCreditors";

it("matches canonical names and uses only open custom lines", () => {
  expect(creditorKey("  Hitech  Works ")).toBe("hitech works");
  expect(eligibleCreditorItem({ description: " CUSTOM sofa", fulfillment_route: "ready_stock" })).toBe(true);
  expect(eligibleCreditorItem({ description: "CUSTOM sofa", product_id: "catalog-item", fulfillment_route: "ready_stock" })).toBe(false);
  expect(eligibleCreditorItem({ fulfillment_route: "custom", quantity: 2, cancelled_qty: 2 })).toBe(false);
});
it("assigns via the supplier-order RPC, with no worker ID", async () => {
  rpc.mockResolvedValueOnce({ data: 2, error: null });
  await assignCreditorItems("quote", ["a", "b"], "Maker", "1234567890", "2027-01-01", " finish ");
  expect(rpc).toHaveBeenCalledWith("assign_custom_items_to_creditor", {
    p_quote: "quote", p_items: ["a", "b"], p_name: "Maker", p_phone: "1234567890", p_expected: "2027-01-01", p_note: "finish",
  });
});
