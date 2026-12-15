import { BANK_DETAILS } from "@/lib/companyInfo";

export const GPAY_NUMBER = "9895134482";
export const GPAY_NAME = "Abdul Raheem";
export const SHOP_PHONES = "9895134482 / 9526610404";

export type MsgLang = "ml" | "en";
export type BalanceInfo = { name?: string | null; bill?: string | null; amount: number };

const rupees = (n: number) => "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(n || 0));

const bankLines = () => [
  `Bank: ${BANK_DETAILS.bankName}`,
  `Name: ${BANK_DETAILS.accountName}`,
  `A/c No: ${BANK_DETAILS.accountNumber}`,
  `IFSC: ${BANK_DETAILS.ifsc}`,
  `Branch: ${BANK_DETAILS.branch}`,
];

/** Polite balance reminder that staff send themselves from WhatsApp. Nothing is sent automatically. */
export function balanceMessage(lang: MsgLang, info: BalanceInfo): string {
  const name = (info.name ?? "").trim();
  const bill = (info.bill ?? "").trim();
  const amt = rupees(info.amount);
  if (lang === "ml") {
    return [
      `നമസ്കാരം${name ? " " + name : ""},`,
      `Hitech Furniture & Interiors, Kalpetta-ൽ നിന്നാണ്.`,
      `${bill ? `ബിൽ ${bill} പ്രകാരം ` : ""}നിങ്ങളുടെ ബാലൻസ് തുക ${amt} ആണ്.`,
      "",
      `സൗകര്യം പോലെ താഴെയുള്ള ബാങ്ക് അക്കൗണ്ടിലേക്കോ Google Pay വഴിയോ അടയ്ക്കാം.`,
      "",
      ...bankLines(),
      "",
      `Google Pay: ${GPAY_NUMBER} (${GPAY_NAME})`,
      "",
      `നമ്പറിനെക്കുറിച്ചോ അക്കൗണ്ടിനെക്കുറിച്ചോ എന്തെങ്കിലും സംശയമുണ്ടെങ്കിൽ ഞങ്ങളെ വിളിച്ച് ചോദിക്കാം: ${SHOP_PHONES}.`,
      `നന്ദി.`,
    ].join("\n");
  }
  return [
    `Hello${name ? " " + name : ""},`,
    `This is Hitech Furniture & Interiors, Kalpetta.`,
    `The balance${bill ? ` on bill ${bill}` : ""} is ${amt}.`,
    "",
    `Whenever convenient, you can pay to the bank account below or by Google Pay.`,
    "",
    ...bankLines(),
    "",
    `Google Pay: ${GPAY_NUMBER} (${GPAY_NAME})`,
    "",
    `If you have any doubt about the number or the account, please call us: ${SHOP_PHONES}.`,
    `Thank you.`,
  ].join("\n");
}

export type ParsedReceivable = {
  bill: string | null;
  name: string;
  place: string | null;
  phone: string | null;
  amount: number | null;
  raw: string;
};

const BILL = /\b(\d{2}[A-Za-z]{2}\s?\d{2,6})\b/;

const toAmount = (s: string): number | null => {
  const t = s.replace(/₹|rs\.?|inr|dr|cr/gi, "").replace(/,/g, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Math.abs(Number(t));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Reads one sheet row or pasted line in the shop's format:
 * "26ZC1234 Customer Name Place 9876543210" with the balance in its own column
 * (or as a separate number on the line). Mobile = last 10 digits of the long digit run.
 */
export function parseReceivableRow(cells: (string | number | null | undefined)[]): ParsedReceivable | null {
  const parts = cells.map((c) => (c == null ? "" : String(c).trim())).filter(Boolean);
  if (!parts.length) return null;
  const raw = parts.join(" | ");
  let descIdx = parts.findIndex((p) => BILL.test(p));
  if (descIdx < 0) descIdx = parts.findIndex((p) => /[A-Za-zഀ-ൿ]{2,}/.test(p));
  if (descIdx < 0) return null;
  let desc = parts[descIdx];
  const billM = desc.match(BILL);
  const bill = billM ? billM[1].replace(/\s/g, "").toUpperCase() : null;
  if (billM) desc = desc.replace(billM[0], " ");
  // split digits glued to letters, e.g. "Kalpetta9876543210"
  desc = desc.replace(/([A-Za-zഀ-ൿ.)])(\d)/g, "$1 $2").replace(/(\d)([A-Za-zഀ-ൿ(])/g, "$1 $2");
  const tokens = desc.split(/[\s|;]+/).filter(Boolean);
  let phone: string | null = null;
  const words: string[] = [];
  const inlineAmounts: number[] = [];
  // mobile: a token with 10+ digits, or pieces like "98765 43210" / "+91 98765-43210"
  const isDigitTok = (t: string) => /^\+?\d[\d-]*$/.test(t);
  const used = new Set<number>();
  for (let i = 0; i < tokens.length; i++) {
    if (!isDigitTok(tokens[i])) continue;
    let d = "";
    const idx: number[] = [];
    for (let j = i; j < Math.min(tokens.length, i + 3) && isDigitTok(tokens[j]); j++) {
      d += tokens[j].replace(/\D/g, "");
      idx.push(j);
      if (d.length >= 10) break;
    }
    if (d.length === 10 || (d.length === 12 && d.startsWith("91")) || (d.length > 12 && idx.length === 1)) {
      phone = d.slice(-10);
      used.clear();
      idx.forEach((k) => used.add(k));
    }
  }
  tokens.forEach((t, k) => {
    if (used.has(k)) return;
    const a = toAmount(t);
    if (a != null && /\d/.test(t)) { inlineAmounts.push(a); return; }
    if (/^[-.:#()+]+$/.test(t)) return;
    words.push(t.replace(/[,]+$/, ""));
  });
  let amount: number | null = null;
  for (let i = 0; i < parts.length; i++) {
    if (i === descIdx) continue;
    const a = toAmount(parts[i]);
    if (a == null) continue;
    const d = parts[i].replace(/\D/g, "");
    if (d.length >= 10) { if (!phone) phone = d.slice(-10); continue; }
    amount = a;
  }
  if (amount == null && inlineAmounts.length) amount = inlineAmounts[inlineAmounts.length - 1];
  if (!words.length) return null;
  const place = words.length >= 2 ? words[words.length - 1] : null;
  const name = (words.length >= 2 ? words.slice(0, -1) : words).join(" ");
  if (!bill && amount == null) return null; // header or junk row
  return { bill, name, place, phone, amount, raw };
}

export function parseReceivableText(text: string): ParsedReceivable[] {
  return text.split(/\r?\n/).map((l) => parseReceivableRow(l.split(/\t/))).filter((r): r is ParsedReceivable => !!r);
}
