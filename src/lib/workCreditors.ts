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


type DirectoryRpc = {
  rpc(name: "list_archived_work_creditors"): PromiseLike<{ data: { vendor_name: string }[] | null; error: { message: string } | null }>;
  rpc(name: "set_work_creditor_archived", args: { p_name: string; p_archived: boolean }): PromiseLike<{ error: { message: string } | null }>;
  rpc(name: "bulk_import_work_creditors", args: { p_names: string[] }):
    PromiseLike<{ data: { added: number; skipped: number; unique_names: number } | null; error: { message: string } | null }>;
};

const directoryDb = supabase as unknown as DirectoryRpc;

export async function loadArchivedWorkCreditors() {
  const { data, error } = await directoryDb.rpc("list_archived_work_creditors");
  if (error) throw new Error(error.message);
  return (data ?? []).map(entry => entry.vendor_name);
}
export async function setWorkCreditorArchived(name: string, archived: boolean) {
  const { error } = await directoryDb.rpc("set_work_creditor_archived", { p_name: name, p_archived: archived });
  if (error) throw new Error(error.message);
}
export async function bulkImportWorkCreditors(names: string[]) {
  const { data, error } = await directoryDb.rpc("bulk_import_work_creditors", { p_names: names });
  if (error || !data) throw new Error(error?.message ?? "Could not import creditors.");
  return data;
}

/** Who already has each quotation item: saved workers (open job work) and creditors (active supplier orders). */
export type ItemMaker = { name: string; kind: "worker" | "creditor" };
export async function loadItemMakers(itemIds: string[]): Promise<Record<string, ItemMaker[]>> {
  const out: Record<string, ItemMaker[]> = {};
  if (!itemIds.length) return out;
  const db = supabase as any;
  const add = (id: string, maker: ItemMaker) => {
    const list = (out[id] ??= []);
    if (!list.some(m => m.name.toLowerCase() === maker.name.toLowerCase())) list.push(maker);
  };
  const [{ data: rows }, { data: orders }] = await Promise.all([
    db.from("job_work_order_items").select("job_id, quotation_item_id").in("quotation_item_id", itemIds),
    db.from("supplier_orders").select("quotation_item_id, supplier_name, status").in("quotation_item_id", itemIds).in("status", ["ordered", "received"]),
  ]);
  for (const o of (orders ?? []) as any[]) if (o.supplier_name) add(o.quotation_item_id, { name: o.supplier_name, kind: "creditor" });
  const jobIds = Array.from(new Set(((rows ?? []) as any[]).map(r => r.job_id).filter(Boolean)));
  if (jobIds.length) {
    const { data: jobs } = await db.from("job_work_orders").select("id, worker_id, status").in("id", jobIds).is("deleted_at", null);
    const live = ((jobs ?? []) as any[]).filter(j => j.status !== "cancelled");
    const workerIds = Array.from(new Set(live.map(j => j.worker_id).filter(Boolean)));
    const { data: workers } = workerIds.length ? await db.from("workers").select("id, name").in("id", workerIds) : { data: [] };
    const names = Object.fromEntries(((workers ?? []) as any[]).map(w => [w.id, w.name]));
    const jobWorker = Object.fromEntries(live.map(j => [j.id, names[j.worker_id]]));
    for (const r of (rows ?? []) as any[]) if (jobWorker[r.job_id]) add(r.quotation_item_id, { name: jobWorker[r.job_id], kind: "worker" });
  }
  return out;
}
