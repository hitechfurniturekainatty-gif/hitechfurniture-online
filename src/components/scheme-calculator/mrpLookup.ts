import type { ParsedItem } from "./itemNameParser";

export type MrpPriceRow = { product: string; size: string; effective_from: string; price: number; basis: "base_72x30" | "fixed" };
export type MrpResult = { mrp: number; listDate: string; product: string; exact: boolean };

/** Price-list product name for a parsed bill item (same grouping as the Excel MRP_Rates sheet). */
export function priceListProduct(p: ParsedItem): string | null {
  if (!p.product) return null;
  const v = p.variant || "";
  switch (p.product) {
    case "Extrordino": return v === "PT SE" || v === "SE" ? "Extrordino PT SE" : v === "ET" || v === "OT" ? "Extrordino ET/OT" : "Extrordino ST";
    case "Premio": return v === "PT SE" || v === "PT" || v === "SE" ? "Premio PT SE" : "Premio ST";
    case "Pampero": return v === "ST" || v === "" ? "Pampero ST" : "Pampero PT/ET";
    case "Imperio": return "Imperio ST";
    case "Imperio Ultra": return "Imperio Ultra OT";
    case "Dr Bond PU": return "Dr Bond PU ET/OT";
    case "Dr Bond MF": return "Dr Bond MF ET/OT";
    case "Dr Bond": case "Comfobond": case "Ortholux": case "Coir Cozy": case "Enviro Pro": case "Fortuno": return p.product;
    default: return p.kind === "mattress" ? null : p.product;
  }
}

/** MRP of one item on a given bill date. Returns null when the price lists have no price for it. */
export function lookupMrp(prices: MrpPriceRow[], p: ParsedItem, billDate: string): MrpResult | null {
  const product = priceListProduct(p);
  if (!product) return null;
  const rows = prices.filter((r) => r.product === product);
  if (!rows.length) return null;
  const dates = Array.from(new Set(rows.map((r) => r.effective_from))).sort();
  const date = /^\d{4}-\d{2}-\d{2}/.test(billDate) ? billDate.slice(0, 10) : "";
  // newest list that was in force on the bill date; older bills fall back to the earliest list
  let listDate = dates[0];
  for (const d of dates) if (!date || d <= date) listDate = d;
  const inList = rows.filter((r) => r.effective_from === listDate);

  if (p.kind === "mattress") {
    const m = p.size?.match(/^(\d+)x(\d+)/);
    if (!m) return null;
    const size = `${m[1]}x${m[2]}`;
    const exact = inList.find((r) => r.size === size && r.basis === "fixed");
    if (exact) return { mrp: exact.price, listDate, product, exact: true };
    const base = inList.find((r) => r.basis === "base_72x30");
    if (!base) return null;
    return { mrp: Math.round(((base.price / 15) * (Number(m[1]) * Number(m[2]))) / 144), listDate, product, exact: false };
  }
  const hit = (p.size && inList.find((r) => r.size === p.size)) || inList.find((r) => r.size === "standard");
  return hit ? { mrp: hit.price, listDate, product, exact: true } : null;
}
