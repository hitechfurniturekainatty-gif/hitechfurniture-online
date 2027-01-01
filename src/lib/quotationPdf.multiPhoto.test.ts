// @vitest-environment node
import { expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/assets/hitech-logo-wide.jpg", () => ({
  default: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH4sAAAAASUVORK5CYII=",
}));
import { generateJobWorkPdf } from "./quotationPdf";

// Three different 1x1 PNGs so the PDF cannot merge them into one image.
const png = (b: string) => `data:image/png;base64,${b}`;
const A = png("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==");
const B = png("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
const C = png("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==");

async function imageCount(blob: Blob): Promise<number> {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: true }).promise;
  try {
    let n = 0;
    for (let p = 1; p <= doc.numPages; p++) {
      const ops = await (await doc.getPage(p)).getOperatorList();
      n += ops.fnArray.filter((f: number) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject).length;
    }
    return n - doc.numPages; // the logo is printed on every page
  } finally {
    await doc.destroy();
  }
}

it("puts every photo of an item into the worker PDF, not only the first", async () => {
  const one = await generateJobWorkPdf({
    quotation_id: "Q-1", worker_name: "W", date: "2026-12-26",
    items: [{ description: "Cot", quantity: 1, measurement: null, item_image_url: A, measurement_image_url: null, catalog_text: null, catalog_image_url: null }],
  } as any);
  const three = await generateJobWorkPdf({
    quotation_id: "Q-1", worker_name: "W", date: "2026-12-26",
    items: [{ description: "Cot", quantity: 1, measurement: null, item_image_url: [A, B, C].join("\n"), measurement_image_url: null, catalog_text: null, catalog_image_url: null }],
  } as any);
  expect((await imageCount(three)) - (await imageCount(one))).toBe(2);
});
