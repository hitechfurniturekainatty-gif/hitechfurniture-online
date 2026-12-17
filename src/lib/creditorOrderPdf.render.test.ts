// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/assets/hitech-logo-wide.jpg", () => ({
  default: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH4sAAAAASUVORK5CYII=",
}));
vi.mock("@/lib/workCreditors", () => ({ creditorKey: (x: string) => x.trim().toLowerCase() }));
import { sanitizeCreditorWorkPdf } from "./creditorOrderPdf";
import { generateJobWorkPdf } from "./quotationPdf";

it("renders an amount-free creditor PDF with the assigned dimensions and notes", async () => {
  const rendered = await generateJobWorkPdf(sanitizeCreditorWorkPdf({
    quotation_id: "DEMO-ACP-001", worker_name: "ACP FURNITURE", date: "2026-12-17", required_by: "2026-12-24",
    notes: "Matte walnut; GST: 9999; Advance: 7777", customer_name: "Private customer",
    items: [{ description: "Custom wardrobe; Price: 54321", quantity: 2, measurement: "180 x 60 cm",
      item_image_url: null, measurement_image_url: null, catalog_text: null, catalog_image_url: null }],
  }));
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(await rendered.arrayBuffer()), useSystemFonts: true }).promise;
  try {
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    const value = content.items.map(item => "str" in item ? item.str : "").join(" ");
    expect(value).toMatch(/DEMO-ACP-001/);
    expect(value).toMatch(/ACP FURNITURE/);
    expect(value).toMatch(/Custom wardrobe/);
    expect(value).toMatch(/180\s+x\s+60\s+cm/);
    expect(value).toMatch(/Matte walnut/);
    expect(value).not.toMatch(/54321|9999|7777|Private customer|GST|Advance/);
  } finally {
    await doc.destroy();
  }
});
