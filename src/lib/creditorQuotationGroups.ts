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
