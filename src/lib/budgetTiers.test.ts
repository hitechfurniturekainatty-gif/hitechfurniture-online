import { describe, expect, it } from "vitest";
import { customerPrice, pickModels, splitTiers, type TierProduct } from "./budgetTiers";

const mk = (id: string, price: number, sub: string | null = null, image: string | null = `img-${id}`): TierProduct => ({ id, price, sub_key: sub, image });

describe("customerPrice", () => {
  it("uses the offer price only when it is lower than MRP", () => {
    expect(customerPrice(1000, 800)).toBe(800);
    expect(customerPrice(1000, 1200)).toBe(1000);
    expect(customerPrice(1000, null)).toBe(1000);
    expect(customerPrice(0, 500)).toBe(500);
    expect(customerPrice(null, null)).toBe(0);
  });
});

describe("splitTiers", () => {
  it("splits into thirds, highest third is Premium", () => {
    const list = Array.from({ length: 9 }, (_, i) => mk(String(i), (i + 1) * 1000));
    const t = splitTiers(list);
    expect(t.map((x) => x.id)).toEqual(["premium", "mid", "budget"]);
    expect(t[0].min).toBe(7000);
    expect(t[0].max).toBe(9000);
    expect(t[2].max).toBe(3000);
  });
  it("drops unpriced items and keeps equal prices in one tier", () => {
    const list = [mk("a", 0), mk("b", 1000), mk("c", 2000), mk("d", 2000), mk("e", 2000), mk("f", 5000)];
    const t = splitTiers(list);
    const all = t.flatMap((x) => x.items.map((i) => i.id));
    expect(all).not.toContain("a");
    const tierOf = (id: string) => t.find((x) => x.items.some((i) => i.id === id))!.id;
    expect(tierOf("c")).toBe(tierOf("d"));
    expect(tierOf("d")).toBe(tierOf("e"));
  });
  it("puts a tiny category in one tier", () => {
    expect(splitTiers([mk("a", 100), mk("b", 200)]).map((x) => x.id)).toEqual(["mid"]);
  });
});

describe("pickModels", () => {
  it("returns everything when the tier is small", () => {
    expect(pickModels([mk("a", 1), mk("b", 2)], 5)).toHaveLength(2);
  });
  it("spreads over price and sub-categories, and skips duplicate photos", () => {
    const list = [
      ...Array.from({ length: 10 }, (_, i) => mk(`x${i}`, 1000 + i * 100, "corner")),
      mk("y1", 1450, "three"),
      mk("y2", 1460, "single"),
      mk("dup", 1470, "two", "img-x0"),
    ];
    const picked = pickModels(list, 5);
    expect(picked).toHaveLength(5);
    expect(new Set(picked.map((p) => p.sub_key)).size).toBeGreaterThanOrEqual(3);
    expect(picked.map((p) => p.id)).not.toContain("dup");
    const prices = picked.map((p) => p.price);
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
  });
});
