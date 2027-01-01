import type { JobWorkPdfData } from "@/lib/quotationPdf";
import { creditorKey } from "@/lib/workCreditors";

type Item = {
  description?: string | null; item_notes?: string | null; item_image_url?: string | null;
  measurement?: string | null; measurement_image_url?: string | null; catalog_text?: string | null;
  catalog_image_url?: string | null; sketch_url?: string | null; site_photos?: string | null;
  fulfillment_route?: string | null; stock_decision?: string | null; display_order?: number | null;
};

export type CreditorPdfOrder = {
  quotation_id: string | null; quotation_item_id: string | null; supplier_name: string;
  status: string; qty: number; expected_on: string; ordered_on: string;
  note: string | null; item_text: string | null;
  quotations: { quotation_id: string | null } | null;
  quotation_items: Item | null;
};

// Keep counts and dimensions; omit monetary expressions and priced note clauses.
export function creditorWorkText(text?: string | null): string | null {
  if (!text) return null;
  const number = String.raw`\d(?:[\d,.]*\d)?(?:\.\d+)?`;
  const unit = String.raw`(?:₹|\bINR\b|\bRs\.?(?![a-z])|\brupees?\b)`;
  const money = new RegExp(`(?:${unit}\\s*${number}|${number}\\s*${unit}|${number}\\s*\\/[-–])(?:\\s*(?:\\/[-–]|\\b(?:lakhs?|crores?)\\b))?`, "gi");
  const phone = /(?<![\d/])(?:\+?91[ .-]*)?[6-9](?:[ .-]*\d){9}(?!\d)/g;
  const priceLabel = /\b(?:(?:unit |selling |net |gross |grand |balance )?(?:price|rate|amount|total|cost)|gst|tax|advance|discount|balance|paid|payment)\s*(?:[:=@-]\s*|\s+(?=\d|₹|rs\b|inr\b))/i;
  return text.split(/\r?\n/).map(line => line.split(";").map(clause => {
    const price = priceLabel.exec(clause);
    return (price ? clause.slice(0, price.index) : clause).replace(money, "").replace(phone, "[phone omitted]").trim().replace(/[,;:-]\s*$/, "").trim();
  }).filter(Boolean).join("; ")).filter(Boolean).join("\n") || null;
}

export function sanitizeCreditorWorkPdf(data: JobWorkPdfData): JobWorkPdfData {
  return {
    quotation_id: data.quotation_id, worker_name: data.worker_name, date: data.date,
    required_by: data.required_by, recipient: "creditor", notes: creditorWorkText(data.notes),
    items: data.items.map(item => ({
      description: creditorWorkText(item.description) ?? "Custom item",
      item_notes: creditorWorkText(item.item_notes),
      measurement: creditorWorkText(item.measurement), catalog_text: creditorWorkText(item.catalog_text),
      item_image_url: item.item_image_url, measurement_image_url: item.measurement_image_url,
      catalog_image_url: item.catalog_image_url, sketch_url: item.sketch_url, site_photos: item.site_photos,
      fulfillment_route: item.fulfillment_route, stock_decision: item.stock_decision, quantity: item.quantity,
    })),
  };
}

export function creditorPdfGroups(rows: CreditorPdfOrder[]) {
  const groups = new Map<string, { name: string; quoteId: string; reference: string; count: number }>();
  for (const row of rows) {
    if (!row.quotation_id || !row.quotation_item_id || !["ordered", "received"].includes(row.status)) continue;
    const key = JSON.stringify([creditorKey(row.supplier_name), row.quotation_id]);
    const existing = groups.get(key);
    if (existing) existing.count += 1;
    else groups.set(key, {
      name: row.supplier_name, quoteId: row.quotation_id,
      reference: row.quotations?.quotation_id ?? row.quotation_id, count: 1,
    });
  }
  return [...groups.values()];
}

export function creditorPdfForOrder(rows: CreditorPdfOrder[], name: string, quoteId: string): JobWorkPdfData {
  const selected = rows.filter(row => row.quotation_id === quoteId && row.quotation_item_id
    && creditorKey(row.supplier_name) === creditorKey(name) && ["ordered", "received"].includes(row.status))
    // Same item order as the quotation.
    .sort((a, b) => (a.quotation_items?.display_order ?? 1e9) - (b.quotation_items?.display_order ?? 1e9));
  if (!selected.length) throw new Error("No active assignments for this creditor and customer order.");
  const due = new Set(selected.map(row => row.expected_on));
  return sanitizeCreditorWorkPdf({
    quotation_id: selected[0].quotations?.quotation_id ?? quoteId,
    worker_name: selected[0].supplier_name, date: selected.map(row => row.ordered_on).sort()[0],
    required_by: due.size === 1 ? selected[0].expected_on : null,
    notes: null,
    items: selected.map(row => {
      const item = row.quotation_items;
      return {
        description: item?.description || row.item_text || "Custom item",
        item_notes: [...new Set([item?.item_notes, row.item_text !== item?.description ? row.item_text : null, row.note, due.size > 1 ? `Required by: ${row.expected_on}` : null].filter(Boolean))].join("\n"),
        item_image_url: item?.item_image_url ?? null, measurement: item?.measurement ?? null,
        measurement_image_url: item?.measurement_image_url ?? null, catalog_text: item?.catalog_text ?? null,
        catalog_image_url: item?.catalog_image_url ?? null, sketch_url: item?.sketch_url,
        site_photos: item?.site_photos, fulfillment_route: item?.fulfillment_route, stock_decision: item?.stock_decision,
        quantity: Number(row.qty),
      };
    }),
  });
}
