import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/workCreditors", () => ({ creditorKey: (value: string) => value.toLowerCase().trim().replace(/\s+/g, " ") }));
import { creditorPdfForOrder, creditorPdfGroups, creditorWorkText, type CreditorPdfOrder } from "./creditorOrderPdf";

const wardrobe: CreditorPdfOrder = {
  quotation_id: "quote-1", quotation_item_id: "line-1", supplier_name: "ACP FURNITURE",
  status: "ordered", qty: 2, expected_on: "2026-12-23", ordered_on: "2026-12-17",
  note: "Matte walnut; Advance: 7000", item_text: null, quotations: { quotation_id: "DEMO-ACP-001" },
  quotation_items: {
    description: "Custom wardrobe; Rate: 14500", item_notes: "Soft-close hinges; GST: 18%; polish all sides",
    measurement: "180 × 60 × 210 cm", measurement_image_url: "https://example.test/dimensions.png",
    item_image_url: "https://example.test/wardrobe.png", sketch_url: "https://example.test/sketch.png",
    site_photos: "https://example.test/site.png", catalog_text: "Walnut finish; ₹32,000",
    fulfillment_route: "custom",
  },
};

describe("creditor job sheets", () => {
  it("keeps quantities and dimensions while stripping monetary notes", () => {
    expect(creditorWorkText("Customer 98765 43210; 180 x 60 cm")).toBe("Customer [phone omitted]; 180 x 60 cm");
    expect(creditorWorkText("120 x 60 cm; Polish; Total: 22,500; 3 shelves\nRs. 1,000\nINR 2000\n500/-\nBalance 7000")).toBe("120 x 60 cm; Polish; 3 shelves");
  });

  it("keeps only assigned, non-cancelled lines for the selected creditor and order", () => {
    const inputs = [
      { ...wardrobe, quotations: { quotation_id: "DEMO-ACP-001", party_phone: "9999999999", total: 94444 } },
      { ...wardrobe, quotation_item_id: "line-2", supplier_name: "Other Maker", item_text: "Other Maker sofa" },
      { ...wardrobe, quotation_item_id: "line-3", quotation_id: "quote-2", item_text: "Different order bed" },
      { ...wardrobe, quotation_item_id: "line-4", status: "cancelled", item_text: "Cancelled table" },
      { ...wardrobe, quotation_item_id: "line-5", supplier_name: " acp  furniture ", status: "received",
        expected_on: "2026-12-24", quotation_items: { description: "Custom side table" } },
    ];
    expect(creditorPdfGroups(inputs).map(g => g.count)).toEqual([2, 1, 1]);
    const sheet = creditorPdfForOrder(inputs, "ACP FURNITURE", "quote-1");
    expect(sheet).toMatchObject({ recipient: "creditor", worker_name: "ACP FURNITURE", quotation_id: "DEMO-ACP-001" });
    expect(sheet.items.map(i => i.description)).toEqual(["Custom wardrobe", "Custom side table"]);
    expect(sheet.items[0]).toMatchObject({
      quantity: 2, measurement: "180 × 60 × 210 cm", catalog_text: "Walnut finish",
      item_notes: "Soft-close hinges; polish all sides\nMatte walnut\nRequired by: 2026-12-23",
      item_image_url: "https://example.test/wardrobe.png", sketch_url: "https://example.test/sketch.png",
      site_photos: "https://example.test/site.png", measurement_image_url: "https://example.test/dimensions.png",
    });
    expect(JSON.stringify(sheet)).not.toMatch(/14500|32000|32,000|7000|94444|9999999999|Other Maker/);
  });
});
