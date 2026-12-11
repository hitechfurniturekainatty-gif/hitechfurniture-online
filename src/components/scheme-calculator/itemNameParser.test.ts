import { describe, expect, it } from "vitest";
import { describeItem, parseItemName } from "./itemNameParser";

describe("parseItemName", () => {
  it("reads product and size from a billing-software name", () => {
    const p = parseItemName("RP COMFOBOUND 75X60X6(REPOSE)");
    expect(p).toMatchObject({ product: "Comfobond", kind: "mattress", size: "75x60x6", issues: [] });
  });

  it("reads the item code", () => {
    expect(parseItemName("RP Comfobond 75x72x6(REPOSE351)")).toMatchObject({ size: "75x72x6", itemCode: "351" });
  });

  it("keeps the variant such as PT SE", () => {
    const p = parseItemName("RP EXTRORDINO PT SE-B 78X72X6(REPOSE241)");
    expect(p).toMatchObject({ product: "Extrordino", variant: "PT SE", size: "78x72x6", itemCode: "241" });
    expect(describeItem(p)).toBe("Extrordino PT SE · 78x72x6");
  });

  it("separates Dr Bond PU from Dr Bond and Imperio Ultra from Imperio", () => {
    expect(parseItemName("RP Dr Bond PU ET 75x60x5").product).toBe("Dr Bond PU");
    expect(parseItemName("RP DR Bond 75x60x5(R").product).toBe("Dr Bond");
    expect(parseItemName("RP Imperio Ultra 75x60x6").product).toBe("Imperio Ultra");
    expect(parseItemName("RP Imperio 75x72x6(R").product).toBe("Imperio");
  });

  it("rounds decimal sizes", () => {
    expect(parseItemName("RP Ortholux 77.95x63.77x8(REPOSE356)").size).toBe("78x64x8");
    expect(parseItemName("RP ExtrordinoPTSE76.77x70.86x6(REPOSE364").size).toBe("77x71x6");
  });

  it("reads protectors and pillows", () => {
    expect(parseItemName("Hugz Protector 78x72(B)(REPOSE346)")).toMatchObject({ kind: "protector", size: "78x72" });
    expect(parseItemName("SNOWI PLUS PILLOW(REPOSE)")).toMatchObject({ kind: "pillow", product: "Snowi Plus Pillow", size: null, issues: [] });
    expect(parseItemName("RPLUMBEE PILLOW(REPOSE)").product).toBe("Lumbi Pillow");
  });

  it("flags truncated, wrong or unknown items for a person to check", () => {
    expect(parseItemName("RP Dr Bond PU ET 72x").issues.length).toBe(1);
    expect(parseItemName("RP PREMIO PT SE 75X6").size).toBeNull();
    expect(parseItemName("Mystery Item 5 pcs").issues[0]).toMatch(/not recognised/);
  });
});
