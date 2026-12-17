type Item = { warehouse_ready?: boolean | null; dispatched_at?: string | null; delivered_at?: string | null };

export function warehouseShipmentState(items: Item[]): "ready" | "waiting" | "shipped" {
  const remaining = items.filter(item => !item.dispatched_at && !item.delivered_at);
  if (!remaining.length) return "shipped";
  return remaining.every(item => item.warehouse_ready === true) ? "ready" : "waiting";
}
