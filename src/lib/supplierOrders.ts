import { DEFAULT_GOOGLE_REVIEW_URL } from "@/lib/socialLinks";
// Shared, pure helpers for supplier orders, the rate card estimator and the reorder
// suggestion. Kept free of Supabase so they can be unit-tested.

export type SupplierOrderStatus = "ordered" | "received" | "cancelled";

/** Whole days between two YYYY-MM-DD keys (b - a). */
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export type Lateness = { kind: "late" | "due_soon" | "on_time" | "closed"; days: number; label: string };

/** How an open order stands against today (both YYYY-MM-DD, India date). */
export function lateness(status: SupplierOrderStatus, expectedOn: string, today: string): Lateness {
  if (status !== "ordered") return { kind: "closed", days: 0, label: status === "received" ? "Received" : "Cancelled" };
  const d = daysBetween(today, expectedOn);
  if (d < 0) return { kind: "late", days: -d, label: `${-d} day${d === -1 ? "" : "s"} late` };
  if (d <= 3) return { kind: "due_soon", days: d, label: d === 0 ? "Due today" : `Due in ${d} day${d === 1 ? "" : "s"}` };
  return { kind: "on_time", days: d, label: `Due in ${d} days` };
}

/** Add days to a YYYY-MM-DD key. */
export const addDays = (key: string, days: number) =>
  new Date(Date.parse(`${key}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export type RateUnit = "sqft" | "rft" | "piece" | "seat" | "set";
export const UNIT_LABEL: Record<RateUnit, string> = {
  sqft: "per sq ft", rft: "per running ft", piece: "per piece", seat: "per seat", set: "per set",
};

/** The quantity a rate multiplies: area for sq ft, length for running ft, else count. */
export function measureFor(unit: RateUnit, widthFt: number, heightFt: number, lengthFt: number, count: number): number {
  const n = Math.max(0, count || 0);
  if (unit === "sqft") return Math.max(0, widthFt || 0) * Math.max(0, heightFt || 0) * n;
  if (unit === "rft") return Math.max(0, lengthFt || 0) * n;
  return n;
}

/** Rounded rupee estimate for one rate. */
export const estimate = (rate: number, measure: number) => Math.round(Math.max(0, rate) * Math.max(0, measure));

/** Lowest and highest estimate across suppliers, or null when nothing to compare. */
export function estimateRange(rates: number[], measure: number): { low: number; high: number } | null {
  const vals = rates.filter((r) => r > 0).map((r) => estimate(r, measure)).filter((v) => v > 0);
  if (!vals.length) return null;
  return { low: Math.min(...vals), high: Math.max(...vals) };
}

/**
 * Suggested quantity to buy. Target = the reorder level, or one month of recent sales
 * (90-day sales / 3) when that is higher. Stock already on order from a supplier counts,
 * so the same item is not bought twice.
 */
export function suggestedOrder(available: number, reorderLevel: number, sold90d: number, onOrder: number): number {
  const target = Math.max(reorderLevel, Math.ceil(Math.max(0, sold90d) / 3));
  return Math.max(0, Math.ceil(target - Math.max(0, available) - Math.max(0, onOrder)));
}

// ── Creditor follow-up and "arrived" message (2026-12-15) ─────────────────
export type SupplierProgress = "given" | "in_work" | "ready";
export const PROGRESS_LABEL: Record<SupplierProgress, string> = {
  given: "Given", in_work: "In work", ready: "Ready at creditor",
};

/** Indian mobile for WhatsApp: digits only, 10-digit numbers get 91 in front. */
export function indianPhone(raw: string | null | undefined): string {
  const d = (raw ?? "").replace(/[^0-9]/g, "").replace(/^0+/, "");
  return d.length === 10 ? `91${d}` : d;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (key: string) => `${Number(key.slice(8, 10))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`;

/** Malayalam words for the delivery day: ഇന്ന് / നാളെ / "18 Dec-ന്". */
export function deliveryDayWords(day: string, today: string): string {
  const d = daysBetween(today, day);
  if (d === 0) return "ഇന്ന്";
  if (d === 1) return "നാളെ";
  return `${shortDate(day)}-ന്`;
}

/** English words for the delivery day: today / tomorrow / "on 18 Dec". */
export function deliveryDayWordsEn(day: string, today: string): string {
  const d = daysBetween(today, day);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  return `on ${shortDate(day)}`;
}

export type MessageLang = "ml" | "en";

/**
 * Message staff send the customer themselves once a custom piece reaches the shop.
 * Warm and short, with two numbered answers so the customer only has to reply 1 or 2.
 * Staff pick Malayalam or English to match how the customer writes. Nothing sends it
 * automatically.
 */
export function arrivedMessage(customer: string | null, items: string[], day: string, today: string, lang: MessageLang = "ml"): string {
  const name = (customer ?? "").trim();
  // "CUSTOM - Table" is the office's own label; the customer just reads "Table".
  const clean = items.map((t) => t.replace(/^\s*custom\s*[-–:]?\s*/i, "").trim() || t.trim());
  if (lang === "en") {
    const what = clean.length === 1 ? `your ${clean[0]} is` : `your ${clean.length} items (${clean.join(", ")}) are`;
    return [
      `Hello${name ? ` ${name}` : ""}, warm greetings from Hitech Furniture.`,
      `Good news: ${what} ready and waiting at our shop.`,
      `We would like to deliver it ${deliveryDayWordsEn(day, today)}. Does that suit you?`,
      "1 - Yes, please deliver",
      "2 - Another day, please",
      "Just reply 1 or 2. Thank you for choosing us!",
    ].join("\n");
  }
  const what = clean.length === 1 ? clean[0] : `${clean.length} സാധനങ്ങൾ (${clean.join(", ")})`;
  return [
    `നമസ്കാരം${name ? ` ${name}` : ""}, Hitech Furniture-ൽ നിന്ന് സ്നേഹപൂർവ്വം.`,
    `നിങ്ങൾ order ചെയ്ത ${what} റെഡിയായി ഷോപ്പിൽ എത്തിയിട്ടുണ്ട്.`,
    `${deliveryDayWords(day, today)} delivery ചെയ്യാമെന്ന് കരുതുന്നു. ആ ദിവസം സൗകര്യമാണോ?`,
    "1 - ശരി, കൊണ്ടുവന്നോളൂ",
    "2 - വേറെ ദിവസം മതി",
    "1 or 2 എന്ന് reply ചെയ്താൽ മതി. ഞങ്ങളെ വിശ്വസിച്ചതിന് ഒരുപാട് നന്ദി.",
  ].join("\n");
}

/** Plain list staff can paste to a creditor to ask where each piece stands. */
export function creditorListText(supplier: string, rows: { what: string; qty: number; expected_on: string }[]): string {
  const lines = rows.map((r, i) => `${i + 1}. ${r.what} × ${r.qty} (പറഞ്ഞ തീയതി ${shortDate(r.expected_on)})`);
  return `${supplier}, Hitech Furniture-ന്റെ pending പണികൾ:\n${lines.join("\n")}\nഓരോന്നും എന്ന് റെഡിയാകും എന്ന് അറിയിക്കാമോ?`;
}

/**
 * Review request staff send the customer themselves after delivery, with the feedback
 * link (1–5 stars; 4–5 stars then see the Google review button). Nothing sends it
 * automatically.
 */
export function reviewRequestMessage(customer: string | null, link: string, lang: MessageLang = "ml"): string {
  const name = (customer ?? "").trim();
  if (lang === "en") {
    return [
      `Hello${name ? ` ${name}` : ""}, warm greetings from Hitech Furniture.`,
      "We hope your furniture reached you safely. Are you happy with it?",
      "It takes just a minute: please tap a star on this page.",
      link,
      "If anything is not right, just reply here and we will sort it out. Thank you so much!",
    ].join("\n");
  }
  // Wording approved by Harshid on 15 Dec 2026. Links straight to the Google review page.
  void link;
  return [
    `നമസ്കാരം${name ? ` ${name}` : ""} 😊 നിങ്ങളുടെ furniture എത്തിയല്ലോ, എല്ലാം ഇഷ്ടമായോ?`,
    `ഒരു മിനിറ്റ് ഉണ്ടെങ്കിൽ Google-ൽ ഒരു review ഇടാമോ: ${DEFAULT_GOOGLE_REVIEW_URL}`,
    "എന്തെങ്കിലും പ്രശ്നമുണ്ടെങ്കിൽ ഇതിന് മറുപടി അയച്ചാൽ മതി, ഞങ്ങൾ ശരിയാക്കിത്തരാം.",
    "Hitech Furniture, Kalpetta",
  ].join("\n");
}
