import type { Row } from "./types";

const HEADER_ALIASES = {
  item: ["item", "item name", "description", "particular", "particulars", "product", "product name", "model"],
  qty: ["qty", "quantity", "qnty", "pcs", "nos", "units"],
  price: ["rate", "unit rate", "unit price", "purchase price", "price", "taxable rate"],
  total: ["total", "total amount", "net amount", "taxable value", "taxable amount", "line total", "gross amount", "amount", "value"],
};

const SKIP_RE = /^(s\.?\s*no|sr\.?\s*no|sl\.?|item|description|particulars?|product|total|sub[-\s]?total|grand[-\s]?total|gst|igst|cgst|sgst|tax|amount|invoice|date|vendor|party|qty|quantity|rate|price|mrp|unit|hsn|sac|round\s*off|freight|less|discount)\b/i;

function normalizeHeader(v: string) {
  return v.toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();
}

function cleanNumber(v: string): number {
  let s = String(v ?? "").trim();
  if (!s || /%/.test(s)) return NaN;
  const negative = /^\(.*\)$/.test(s);
  s = s.replace(/[()₹$€£,\s]/g, "").replace(/[^0-9.-]/g, "");
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  const n = Number(s);
  return negative ? -Math.abs(n) : n;
}

function isNumber(v: string) { return Number.isFinite(cleanNumber(v)); }

function splitCsv(line: string): string[] {
  const out: string[] = [];
  let cur = ""; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; }
      else quoted = !quoted;
    } else if (c === "," && !quoted) { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

function detectDelimiter(line: string): "tab" | "pipe" | "csv" | "spaces" {
  if (line.includes("\t")) return "tab";
  if (line.includes("|")) return "pipe";
  // Billing software often formats currency as ₹7,500 with columns separated by spaces.
  // Prefer visible multi-space columns before interpreting commas as CSV separators.
  if (/\s{2,}/.test(line)) return "spaces";
  if ((line.match(/,/g) || []).length >= 2) return "csv";
  return "spaces";
}

function splitLine(line: string, delimiter: ReturnType<typeof detectDelimiter>) {
  const cells = delimiter === "tab" ? line.split(/\t+/)
    : delimiter === "pipe" ? line.split(/\|+/)
    : delimiter === "csv" ? splitCsv(line)
    : line.split(/\s{2,}/);
  return cells.map((s) => s.trim()).filter(Boolean);
}

function headerIndex(cells: string[], aliases: string[], kind?: keyof typeof HEADER_ALIASES) {
  const headers = cells.map(normalizeHeader);
  for (const alias of aliases) {
    const exact = headers.findIndex((h) => h === alias);
    if (exact >= 0) return exact;
  }
  return headers.findIndex((h) => {
    if (kind === "total" && /\b(tax|gst|cgst|sgst|igst|cess|discount)\b/.test(h)) return false;
    if (kind === "price" && /\b(mrp|tax amount|gst|cgst|sgst|igst)\b/.test(h)) return false;
    return aliases.some((a) => a.length >= 4 && h.includes(a));
  });
}

function row(id: string, item: string, qty: number, price: number, total: number): Row {
  return { id, item: item.trim(), qty, price: Number.isFinite(price) ? price : (qty > 0 ? total / qty : 0), amountWithTax: total, mrp: 0 };
}

function parseWithHeader(lines: string[], headerLineIndex: number, delimiter: ReturnType<typeof detectDelimiter>): Row[] {
  const header = splitLine(lines[headerLineIndex], delimiter);
  const itemIdx = headerIndex(header, HEADER_ALIASES.item, "item");
  const qtyIdx = headerIndex(header, HEADER_ALIASES.qty, "qty");
  const priceIdx = headerIndex(header, HEADER_ALIASES.price, "price");
  const totalIdx = headerIndex(header, HEADER_ALIASES.total, "total");
  if (itemIdx < 0 || qtyIdx < 0 || (priceIdx < 0 && totalIdx < 0)) return [];

  const out: Row[] = [];
  for (const line of lines.slice(headerLineIndex + 1)) {
    const cells = splitLine(line, delimiter);
    if (cells.length <= Math.max(itemIdx, qtyIdx, priceIdx, totalIdx)) continue;
    const item = cells[itemIdx]?.trim() || "";
    if (!item || SKIP_RE.test(item)) continue;
    const qty = cleanNumber(cells[qtyIdx]);
    const price = priceIdx >= 0 ? cleanNumber(cells[priceIdx]) : NaN;
    const total = totalIdx >= 0 ? cleanNumber(cells[totalIdx]) : (Number.isFinite(price) && Number.isFinite(qty) ? price * qty : NaN);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(total) || total < 0) continue;
    out.push(row(crypto.randomUUID(), item, qty, price, total));
  }
  return out;
}

function parseHeuristicLine(raw: string): Row | null {
  const delimiter = detectDelimiter(raw);
  let cells = splitLine(raw, delimiter);
  if (cells.length < 2 && delimiter === "spaces") cells = raw.trim().split(/\s+/);
  if (!cells.length) return null;

  if (cells.length >= 4 && /^\d+$/.test(cells[0]) && !isNumber(cells[1])) cells = cells.slice(1);

  const numeric = cells.map((v, i) => ({ i, n: cleanNumber(v) })).filter((x) => Number.isFinite(x.n));
  if (numeric.length < 2) return null;
  const totalTok = numeric[numeric.length - 1];

  let qtyTok = numeric.find((x) => x.i > 0 && x.i < totalTok.i && Number.isInteger(x.n) && x.n > 0 && x.n < 100000);
  if (!qtyTok) qtyTok = numeric.find((x) => x.i > 0 && x.i < totalTok.i && x.n > 0 && x.n < 100000);
  if (!qtyTok) return null;

  let itemCells = cells.slice(0, qtyTok.i);
  while (itemCells.length > 1 && /^\d{1,10}$/.test(itemCells[0])) itemCells = itemCells.slice(1);
  const item = itemCells.join(" ").trim();
  if (!item || SKIP_RE.test(item) || /^\d+$/.test(item)) return null;

  const between = numeric.filter((x) => x.i > qtyTok.i && x.i < totalTok.i);
  const priceTok = between.find((x) => x.n >= 0);
  const qty = qtyTok.n;
  const total = totalTok.n;
  const price = priceTok?.n ?? (qty > 0 ? total / qty : NaN);
  if (!(qty > 0) || !(total >= 0) || !Number.isFinite(price)) return null;
  return row(crypto.randomUUID(), item, qty, price, total);
}

export function parseInvoiceText(text: string): Row[] {
  if (!text?.trim()) return [];
  const lines = text.replace(/\u00a0/g, " ").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (let i = 0; i < Math.min(lines.length, 12); i++) {
    const delimiter = detectDelimiter(lines[i]);
    const cells = splitLine(lines[i], delimiter);
    const hasItem = headerIndex(cells, HEADER_ALIASES.item, "item") >= 0;
    const hasQty = headerIndex(cells, HEADER_ALIASES.qty, "qty") >= 0;
    if (hasItem && hasQty) {
      const parsed = parseWithHeader(lines, i, delimiter);
      if (parsed.length) return parsed;
    }
  }

  return lines.map(parseHeuristicLine).filter((r): r is Row => Boolean(r));
}

/** Only explicit footer amount labels; a percentage needs human confirmation. */
export function parseInvoiceFooterDiscount(text: string): number | null {
  const lines=text.split(/\r?\n/).filter(l=>/^\s*(?:total\s+discount|discount\s+allowed|less\s*:?\s*discount|invoice\s+discount)\b/i.test(l));
  if(lines.length!==1 || lines[0].includes('%')) return null;
  const amounts=lines[0].match(/\d[\d,]*(?:\.\d+)?/g);
  return amounts?.length===1 ? Number(amounts[0].replace(/,/g,'')) : null;
}

/** Signed round-off from a footer line such as "Round Off  -0.45" or "Round off (0.30)". */
export function parseInvoiceFooterRoundOff(text: string): number | null {
  const lines = text.split(/\r?\n/).filter(l => /^\s*(?:less\s*:?\s*)?round(?:ed)?[\s-]*off\b/i.test(l));
  if (lines.length !== 1) return null;
  const amounts = lines[0].replace(/^\s*(?:less\s*:?\s*)?round(?:ed)?[\s-]*off/i, "").match(/\(?-?\d[\d,]*(?:\.\d+)?\)?/g);
  if (!amounts || amounts.length !== 1) return null;
  const raw = amounts[0];
  const n = Number(raw.replace(/[(),]/g, ""));
  if (!Number.isFinite(n)) return null;
  return /^\(.*\)$/.test(raw) ? -Math.abs(n) : n;
}
