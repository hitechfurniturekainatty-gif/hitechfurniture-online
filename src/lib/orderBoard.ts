// One-page order board: for every open quotation or order, what each item is waiting on,
// what the customer still owes, and when it goes out. Grouped by salesman.
import { addDays, daysBetween } from "@/lib/supplierOrders";

export type ItemState = "delivered" | "in_stock" | "arrived" | "made" | "with_creditor" | "creditor_late" | "not_ordered";

export type BoardItem = {
  id: string; description: string | null; quantity: number | null;
  fulfillment_route: string | null; stock_decision: string | null; product_id: string | null; delivered_at: string | null;
};
export type BoardSupplierOrder = {
  quotation_item_id: string | null; supplier_name: string; status: "ordered" | "received" | "cancelled";
  progress: string | null; expected_on: string; planned_delivery_on?: string | null;
};
export type BoardJob = { item_ids: string[] | null; status: string | null; warehouse_status: string | null };

export const STATE_LABEL: Record<ItemState, string> = {
  delivered: "Delivered", in_stock: "In stock", arrived: "Arrived at shop", made: "Made, ready",
  with_creditor: "With creditor", creditor_late: "Creditor late", not_ordered: "Not ordered yet",
};

export function isCustomLine(i: Pick<BoardItem, "fulfillment_route" | "stock_decision" | "product_id" | "description">): boolean {
  return i.fulfillment_route === "custom" || i.stock_decision === "custom"
    || (!i.product_id && (i.description ?? "").trim().toLowerCase().startsWith("custom"));
}

export function itemState(item: BoardItem, orders: BoardSupplierOrder[], jobs: BoardJob[], today: string):
  { state: ItemState; supplier?: string; expected_on?: string; lateDays?: number; plannedDeliveryOn?: string } {
  if (item.delivered_at) return { state: "delivered" };
  const mine = orders.filter((o) => o.quotation_item_id === item.id && o.status !== "cancelled");
  const received = mine.filter(o => o.status === "received");
  if (received.length) {
    const planned = received.map(o => o.planned_delivery_on).filter((d): d is string => !!d).sort()[0];
    return { state: "arrived", supplier: received[0].supplier_name, ...(planned ? { plannedDeliveryOn: planned } : {}) };
  }
  const open = mine.filter((o) => o.status === "ordered").sort((a, b) => a.expected_on.localeCompare(b.expected_on))[0];
  if (open) {
    const late = daysBetween(open.expected_on, today);
    return late > 0
      ? { state: "creditor_late", supplier: open.supplier_name, expected_on: open.expected_on, lateDays: late }
      : { state: "with_creditor", supplier: open.supplier_name, expected_on: open.expected_on };
  }
  const job = jobs.find((j) => (j.item_ids ?? []).includes(item.id));
  if (job && (["ready", "delivered"].includes(job.status ?? "")
    || ["in_warehouse", "ready_to_pack", "ready_for_dispatch", "dispatched"].includes(job.warehouse_status ?? ""))) return { state: "made" };
  if (!isCustomLine(item)) return { state: "in_stock" };
  return { state: "not_ordered" };
}

/** Delivery date words: passed, today, this week or later. */
export function deliveryBucket(date: string | null, today: string): "none" | "passed" | "today" | "week" | "later" {
  if (!date) return "none";
  const d = date.slice(0, 10);
  if (d < today) return "passed";
  if (d === today) return "today";
  if (d <= addDays(today, 7)) return "week";
  return "later";
}

/** Items still to reach the shop or customer: anything not delivered, in stock, arrived or made. */
export const isWaiting = (s: ItemState) => s === "not_ordered" || s === "with_creditor" || s === "creditor_late";
