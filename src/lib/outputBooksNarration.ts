type NoteLine = { item_notes?: string | null; catalog_text?: string | null };

const noteKey = (line: string) =>
  line.toLowerCase().replace(/^colou?r\s*:\s*/, "").trim();

/** Output Books text travels in catalog_text; the staff note remains independent. */
export function mergedQuotationItemNotes(obQuoteNo: string | null | undefined, line: NoteLine): string | null {
  const staff = line.item_notes?.trim();
  const imported = obQuoteNo ? line.catalog_text?.trim() : "";
  if (!imported) return staff || null;
  if (!staff || noteKey(staff) === noteKey(imported)) return imported;
  return `${imported}\n${staff}`;
}
