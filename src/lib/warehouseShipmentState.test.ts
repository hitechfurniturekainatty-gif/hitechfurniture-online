import { expect, it } from "vitest";
import { warehouseShipmentState } from "./warehouseShipmentState";
it("moves the full customer quotation into Ready to Ship only after the last pending item is ready", () => {
  const stock = { warehouse_ready: true };
  const wardrobe = { warehouse_ready: true };
  const desk = { warehouse_ready: false };
  expect(warehouseShipmentState([stock, wardrobe, desk])).toBe("waiting");
  expect(warehouseShipmentState([stock, wardrobe, { warehouse_ready: true }])).toBe("ready");
  expect(warehouseShipmentState([{ warehouse_ready: true, dispatched_at: "now" }])).toBe("shipped");
  expect(warehouseShipmentState([])).toBe("shipped");
});
