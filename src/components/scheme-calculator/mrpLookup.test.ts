import { describe, expect, it } from "vitest";
import { lookupMrp, priceListProduct, type MrpPriceRow } from "./mrpLookup";
import { parseItemName } from "./itemNameParser";
import { REPOSE_MRP_SEED } from "./reposeMrpSeed";

const prices: MrpPriceRow[] = REPOSE_MRP_SEED.map(([product, size, effective_from, price]) => ({
  product, size, effective_from, price, basis: size === "72x30" ? "base_72x30" : "fixed",
}));
const mrp = (name: string, date: string) => lookupMrp(prices, parseItemName(name), date);

describe("lookupMrp", () => {
  it("uses the exact 2025 price for listed sizes", () => {
    expect(mrp("RP COMFOBOUND 75X60X6(REPOSE)", "2026-07-10")).toMatchObject({ mrp: 21999, exact: true, listDate: "2025-06-21" });
  });
  it("uses the list that was in force on the bill date", () => {
    expect(mrp("RP COMFOBOUND 75X60X6(REPOSE)", "2022-08-01")?.listDate).toBe("2022-03-21");
    expect(mrp("RP COMFOBOUND 75X60X6(REPOSE)", "2024-02-01")?.listDate).toBe("2023-06-01");
  });
  it("scales the 72x30 price by area for older lists", () => {
    // 9120 / 15 * (75*60/144) = 19000
    expect(mrp("RP COMFOBOUND 75X60X6(REPOSE)", "2021-08-01")).toMatchObject({ mrp: 19000, exact: false });
  });
  it("maps variants to the price list product", () => {
    expect(priceListProduct(parseItemName("RP EXTRORDINO PT SE-B 78X72X6"))).toBe("Extrordino PT SE");
    expect(priceListProduct(parseItemName("RP Extrordino Et 75x72x6"))).toBe("Extrordino ET/OT");
    expect(priceListProduct(parseItemName("RP PAMPERO PT 75X60X6"))).toBe("Pampero PT/ET");
    expect(priceListProduct(parseItemName("RP Imperio Ultra 75x60x6"))).toBe("Imperio Ultra OT");
  });
  it("prices pillows and protectors", () => {
    expect(mrp("SNOWI PLUS PILLOW", "2026-01-01")?.mrp).toBe(749);
    expect(mrp("Hugz Protector 78x60", "2026-01-01")?.mrp).toBe(2640);
  });
  it("returns null when there is nothing to price", () => {
    expect(mrp("Mystery Item", "2026-01-01")).toBeNull();
    expect(mrp("RP Imperio Ultra 75x60x6", "2022-01-01")?.listDate).toBe("2025-06-21");
  });
});
