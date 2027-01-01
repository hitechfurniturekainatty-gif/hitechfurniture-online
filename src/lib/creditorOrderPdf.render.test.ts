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

it("puts every photo, the quantity and the notes on the slip", async () => {
  const { readFileSync, existsSync, writeFileSync } = await import("node:fs");
  const px = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH4sAAAAASUVORK5CYII=";
  const pic = (n: number) => process.env.SLIP_PHOTOS && existsSync(`${process.env.SLIP_PHOTOS}/${n}.jpg`)
    ? "data:image/jpeg;base64," + readFileSync(`${process.env.SLIP_PHOTOS}/${n}.jpg`).toString("base64") : px + " ".repeat(0) + "#" + n;
  const item = (description: string, quantity: number, item_notes: string | null, photos: number[]) => ({
    description, quantity, item_notes, item_image_url: photos.map(pic).join("\n"),
    measurement: null, measurement_image_url: null, catalog_text: null, catalog_image_url: null, fulfillment_route: "custom",
  });
  const rendered = await generateJobWorkPdf(sanitizeCreditorWorkPdf({
    quotation_id: "DEMO-216", worker_name: "DEMO SUPPLIER", date: "2027-01-01", required_by: "2027-01-20", notes: null,
    items: [
      item("Custom-Cot", 1, "size-200x180,\nhead cushion amber (crispy Sr-205)", [1, 2, 3]),
      item("Custom-Cot", 1, "size-200x180,\n(SHERPA Sr-107\nSHERPA Sr-103)", [4, 5, 6]),
      item("Custom- Table", 1, null, [7]),
      item("Custom-Dining Chair", 6, null, [8]),
    ],
  }));
  if (process.env.SLIP_PHOTOS) writeFileSync(`${process.env.SLIP_PHOTOS}/slip.pdf`, new Uint8Array(await rendered.arrayBuffer()));
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(await rendered.arrayBuffer()), useSystemFonts: true }).promise;
  try {
    let value = "";
    for (let n = 1; n <= doc.numPages; n++) value += (await (await doc.getPage(n)).getTextContent()).items.map(i => "str" in i ? i.str : "").join(" ") + " ";
    expect(value.match(/Item photo/g)).toHaveLength(8);
    expect(value).toMatch(/QTY:\s*6/);
    expect(value).toMatch(/SHERPA Sr-103/);
    expect(value).not.toMatch(/PHOTO NOT LOADED/);
  } finally {
    await doc.destroy();
  }
});
