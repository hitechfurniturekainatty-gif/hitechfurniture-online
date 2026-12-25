import { creditorWorkText } from "@/lib/creditorOrderPdf";

type CreditorQuoteRow = {
  quotation_id: string | null;
  quotations: { quotation_id: string | null } | null;
  status: string;
  qty: number;
  ordered_on: string;
  expected_on: string;
  received_on: string | null;
};

/** Rows here are already scoped to one creditor. Do not group by customer or reference text. */
export function groupCreditorQuotations<T extends CreditorQuoteRow>(orders: T[]) {
  const groups = new Map<string | null, { quoteId: string | null; reference: string; waiting: T[]; received: T[] }>();
  for (const row of orders) {
    if (row.status !== "ordered" && row.status !== "received") continue;
    let group = groups.get(row.quotation_id);
    if (!group) {
      group = {
        quoteId: row.quotation_id,
        reference: row.quotation_id ? row.quotations?.quotation_id || "Quotation " + row.quotation_id.slice(0, 8) : "Stock purchases / no quotation",
        waiting: [], received: [],
      };
      groups.set(row.quotation_id, group);
    }
    if (row.status === "received") group.received.push(row);
    else group.waiting.push(row);
  }
  return [...groups.values()].sort((a, b) =>
    (a.waiting[0]?.expected_on ?? "9999").localeCompare(b.waiting[0]?.expected_on ?? "9999") ||
    Number(!a.quoteId) - Number(!b.quoteId) || a.reference.localeCompare(b.reference));
}

const clean = (s: string) => (creditorWorkText(s) ?? "").replace(/\s+/g, " ").trim();
export function creditorWaitingReport<T extends CreditorQuoteRow>(supplier: string, rows: T[], nameOf: (row: T) => string) {
  const blocks = groupCreditorQuotations(rows).filter(g => g.waiting.length).map(g => [
    clean(g.reference),
    ...g.waiting.map(o => "- " + (clean(nameOf(o)) || "Item") + " × " + (Number(o.qty) || 0) + " · Due " + o.expected_on),
  ].join("\n"));
  return [clean(supplier) + " · Hitech Furniture · Waiting orders", ...blocks].join("\n\n");
}

const dayMs = 864e5;
const shortDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** How close a creditor's promised date is: firmer wording as the date comes near. */
export function creditorDue(expectedOn: string, today: string) {
  const days = Math.round((new Date(`${expectedOn}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / dayMs);
  if (days < 0) return { kind: "late" as const, days, label: `${-days} ദിവസം വൈകി` };
  if (days === 0) return { kind: "today" as const, days, label: "ഇന്ന് എത്തണം" };
  if (days <= 2) return { kind: "soon" as const, days, label: days === 1 ? "നാളെ എത്തണം" : "2 ദിവസത്തിനകം" };
  return { kind: "later" as const, days, label: `${days} ദിവസം കൂടി` };
}

/**
 * WhatsApp reminder to one creditor, written for staff to read and send themselves.
 * Lists every item still to come, quotation by quotation, with the date it must arrive.
 * No customer phone, price or customer delivery date, the same as the creditor Work PDF.
 */
export function creditorReminderText<T extends CreditorQuoteRow>(supplier: string, rows: T[], nameOf: (row: T) => string, today: string) {
  const waiting = rows.filter((r) => r.status === "ordered");
  const blocks = groupCreditorQuotations(waiting).map((g) => [
    clean(g.reference),
    ...g.waiting.map((o) => `- ${clean(nameOf(o)) || "Item"} × ${Number(o.qty) || 0} · എത്തേണ്ടത് ${shortDay(o.expected_on)} (${creditorDue(o.expected_on, today).label})`),
  ].join("\n"));
  const kinds = waiting.map((o) => creditorDue(o.expected_on, today).kind);
  const close = kinds.includes("late")
    ? "ഇതിൽ ചിലത് തീയതി കഴിഞ്ഞു. എപ്പോൾ എത്തിക്കാൻ പറ്റും എന്ന് ഇന്ന് തന്നെ അറിയിക്കണേ."
    : kinds.includes("today")
      ? "ഇന്ന് എത്തിക്കേണ്ടതാണ്. എത്തിക്കാൻ പറ്റുമോ എന്ന് ഒന്ന് അറിയിക്കണേ."
      : "പറഞ്ഞ തീയതിക്ക് മുമ്പ് എത്തിക്കണേ. എന്തെങ്കിലും മാറ്റം ഉണ്ടെങ്കിൽ നേരത്തെ അറിയിക്കണേ.";
  return [`നമസ്കാരം ${clean(supplier)},`, "Hitech Furniture-ൽ നിന്നാണ്. നിങ്ങളുടെ അടുത്തുള്ള പണിയുടെ ഓർമ്മപ്പെടുത്തൽ:", ...blocks, close, "നന്ദി."].join("\n\n");
}

export const creditorWhatsAppUrl = (phone: string, text: string) => {
  const d = phone.replace(/\D/g, "");
  return `https://wa.me/${d.length === 10 ? `91${d}` : d}?text=${encodeURIComponent(text)}`;
};
