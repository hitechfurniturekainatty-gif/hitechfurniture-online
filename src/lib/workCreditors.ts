import { supabase } from "@/integrations/supabase/client";

export type WorkCreditor = { id: string; vendor_name: string; work_phone: string | null };
type WorkItem = {
  description?: string | null; fulfillment_route?: string | null; stock_decision?: string | null;
  product_id?: string | null; delivered_at?: string | null; quantity?: number | null; cancelled_qty?: number | null;
};

export const creditorKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
export const eligibleCreditorItem = (item: WorkItem) => !item.delivered_at
  && Number(item.quantity ?? 1) > Number(item.cancelled_qty ?? 0)
  && (item.fulfillment_route === "custom" || item.stock_decision === "custom"
    || (!item.product_id && /^custom/i.test(item.description?.trim() ?? "")));

type CreditRpc = {
  rpc(name: "list_work_creditors"): PromiseLike<{ data: WorkCreditor[] | null; error: { message: string } | null }>;
  rpc(name: "register_work_creditor", args: { p_name: string; p_phone: string | null }):
    PromiseLike<{ data: WorkCreditor | null; error: { message: string } | null }>;
  rpc(name: "assign_custom_items_to_creditor", args: {
    p_quote: string; p_items: string[]; p_name: string; p_phone: string | null; p_expected: string | null; p_note: string | null;
  }): PromiseLike<{ data: number | null; error: { message: string } | null }>;
};
const db = supabase as unknown as CreditRpc;

export async function loadWorkCreditors() {
  const { data, error } = await db.rpc("list_work_creditors");
  if (error) throw new Error(error.message);
  return data ?? [];
}
export async function registerWorkCreditor(name: string, phone: string) {
  const { data, error } = await db.rpc("register_work_creditor", { p_name: name, p_phone: phone.trim() || null });
  if (error || !data) throw new Error(error?.message ?? "Creditor was not saved.");
  return data;
}
export async function assignCreditorItems(quote: string, items: string[], name: string, phone: string, due: string, note: string) {
  const { data, error } = await db.rpc("assign_custom_items_to_creditor", {
    p_quote: quote, p_items: items, p_name: name, p_phone: phone.trim() || null,
    p_expected: due || null, p_note: note.trim() || null,
  });
  if (error || data !== items.length) throw new Error(error?.message ?? "Not all items were assigned.");
}
