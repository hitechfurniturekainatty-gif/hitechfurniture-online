/**
 * Reads a billing-software item name such as "RP COMFOBOUND 75X60X6(REPOSE351)"
 * into product, variant, size (inches, length x width x thickness) and item code.
 * Display and later price-list matching only; it never changes the saved item text.
 */
export type ItemKind = "mattress" | "pillow" | "protector" | "sheet" | "other" | "unknown";

export type ParsedItem = {
  product: string | null;
  variant: string | null;
  kind: ItemKind;
  /** "75x60x6" for mattresses, "78x60" for protectors, null when not found. */
  size: string | null;
  itemCode: string | null;
  /** Human-readable reasons a person should check this row. */
  issues: string[];
};

type ProductRule = { key: RegExp; product: string; kind: ItemKind };

// Order matters: more specific names first (letters-only, lower case).
const PRODUCTS: ProductRule[] = [
  { key: /comfobo?u?nd/, product: "Comfobond", kind: "mattress" },
  { key: /drbondpu/, product: "Dr Bond PU", kind: "mattress" },
  { key: /drbondmf/, product: "Dr Bond MF", kind: "mattress" },
  { key: /drbond/, product: "Dr Bond", kind: "mattress" },
  { key: /coircozy/, product: "Coir Cozy", kind: "mattress" },
  { key: /coirliss|coirbliss/, product: "Coirliss", kind: "mattress" },
  { key: /imperioultra/, product: "Imperio Ultra", kind: "mattress" },
  { key: /imperio/, product: "Imperio", kind: "mattress" },
  { key: /extrordino/, product: "Extrordino", kind: "mattress" },
  { key: /pampero/, product: "Pampero", kind: "mattress" },
  { key: /premio/, product: "Premio", kind: "mattress" },
  { key: /ortholux/, product: "Ortholux", kind: "mattress" },
  { key: /enviropro/, product: "Enviro Pro", kind: "mattress" },
  { key: /fortuno/, product: "Fortuno", kind: "mattress" },
  { key: /capito/, product: "Capito", kind: "mattress" },
  { key: /romanto/, product: "Romanto", kind: "mattress" },
  { key: /latexo/, product: "Latexo", kind: "mattress" },
  { key: /spinepro/, product: "Spine Pro", kind: "mattress" },
  { key: /snowiplus/, product: "Snowi Plus Pillow", kind: "pillow" },
  { key: /droopi/, product: "Droopi Pillow", kind: "pillow" },
  { key: /cervicpro/, product: "Cervic-Pro Latex Pillow", kind: "pillow" },
  { key: /supercervi/, product: "SuperCervi Pillow", kind: "pillow" },
  { key: /lumbe|lumbi/, product: "Lumbi Pillow", kind: "pillow" },
  { key: /protector/, product: "Hugz Mattress Protector", kind: "protector" },
  { key: /popularbed/, product: "Popular Bed Sheet", kind: "sheet" },
  { key: /platinobed|platiobed/, product: "Platino Bed Sheet", kind: "sheet" },
  { key: /superiobed/, product: "Superio Bed Sheet", kind: "sheet" },
  { key: /platinoluxury|comforter/, product: "Platino Luxury Comforter", kind: "other" },
  { key: /towel/, product: "Towel", kind: "other" },
];

const VARIANT_RE = /^(ptse|pt|et|ot|st|se)/;
const VARIANT_LABEL: Record<string, string> = { ptse: "PT SE", pt: "PT", et: "ET", ot: "OT", st: "ST", se: "SE" };

const SIZE_RE = /(\d{2,3}(?:\.\d+)?)\s*[x*×]\s*(\d{2,3}(?:\.\d+)?)(?:\s*[x*×]\s*(\d{1,2}(?:\.\d+)?))?/i;

export function parseItemName(raw: string): ParsedItem {
  const text = String(raw ?? "").replace(/ /g, " ").trim();
  const issues: string[] = [];
  const empty: ParsedItem = { product: null, variant: null, kind: "unknown", size: null, itemCode: null, issues };
  if (!text) return empty;

  const codeMatch = text.match(/REPOSE\s*(\d{2,4})/i);
  const itemCode = codeMatch ? codeMatch[1] : null;
  // Remove bracketed parts, including an unclosed one cut off by the billing software.
  const base = text.replace(/\([^)]*\)?/g, " ");
  const letters = base.toLowerCase().replace(/[^a-z]/g, "");

  const rule = PRODUCTS.find((p) => p.key.test(letters));
  if (!rule) {
    issues.push("Product not recognised, choose it by hand");
    return { ...empty, itemCode };
  }

  let variant: string | null = null;
  const at = letters.search(rule.key);
  const matched = letters.match(rule.key)?.[0] ?? "";
  const rest = letters.slice(at + matched.length);
  const v = rest.match(VARIANT_RE)?.[1];
  if (v && rule.kind === "mattress") variant = VARIANT_LABEL[v];

  let size: string | null = null;
  const m = base.match(SIZE_RE);
  if (m) {
    const l = Math.round(Number(m[1])), w = Math.round(Number(m[2]));
    const t = m[3] ? Math.round(Number(m[3])) : null;
    if (rule.kind === "mattress") {
      const plausible = l >= 60 && l <= 90 && w >= 24 && w <= 84 && (t === null || (t >= 3 && t <= 12));
      if (plausible) size = t !== null ? `${l}x${w}x${t}` : `${l}x${w}`;
      else issues.push("Size looks wrong, check it");
    } else if (rule.kind === "protector" || rule.kind === "sheet") {
      size = `${l}x${w}`;
    }
  }
  if (rule.kind === "mattress" && !size && !issues.length) issues.push("Size not found in the item name");

  return { product: rule.product, variant, kind: rule.kind, size, itemCode, issues };
}

/** Short label for a row, e.g. "Comfobond ET · 75x60x6". */
export function describeItem(p: ParsedItem): string {
  if (!p.product) return "";
  return [[p.product, p.variant].filter(Boolean).join(" "), p.size].filter(Boolean).join(" · ");
}
