/**
 * Budget catalogue tiers: split one category's products into Premium / Mid range / Budget
 * by price (thirds of the price list), then pick a few models per tier that are spread across
 * the tier's price range and across sub-categories, so a salesman can send one short PDF that
 * matches the customer's budget.
 *
 * Pure functions only (no Supabase, no React) so the rules are easy to test.
 */

export type TierId = "premium" | "mid" | "budget";

export const TIER_LABEL: Record<TierId, string> = {
  premium: "Premium",
  mid: "Mid range",
  budget: "Budget",
};

/** Malayalam hint shown to staff next to each tier. */
export const TIER_HINT_ML: Record<TierId, string> = {
  premium: "കൂടുതൽ ബജറ്റുള്ള കസ്റ്റമർക്ക്",
  mid: "സാധാരണ ബജറ്റ്",
  budget: "കുറഞ്ഞ ബജറ്റ്",
};

export const TIER_ORDER: TierId[] = ["premium", "mid", "budget"];

export type TierProduct = {
  id: string;
  price: number;
  sub_key: string | null;
  image: string | null;
};

export type Tier<T extends TierProduct> = {
  id: TierId;
  items: T[];
  min: number;
  max: number;
};

/** The price a customer sees: offer price when it is a real discount, otherwise MRP. */
export function customerPrice(mrp: number | null | undefined, offer: number | null | undefined): number {
  const m = Number(mrp ?? 0);
  const o = offer == null ? NaN : Number(offer);
  if (Number.isFinite(o) && o > 0 && (m <= 0 || o < m)) return o;
  return m > 0 ? m : 0;
}

/**
 * Split by price into three equal-count groups (highest third = Premium).
 * Products without a price are left out. With fewer than 3 priced products everything is "mid".
 */
export function splitTiers<T extends TierProduct>(products: T[]): Tier<T>[] {
  const priced = products.filter((p) => p.price > 0).sort((a, b) => a.price - b.price);
  const n = priced.length;
  const mk = (id: TierId, items: T[]): Tier<T> => ({
    id,
    items,
    min: items.length ? Math.min(...items.map((i) => i.price)) : 0,
    max: items.length ? Math.max(...items.map((i) => i.price)) : 0,
  });
  if (n === 0) return [];
  if (n < 3) return [mk("mid", priced)];
  const a = Math.round(n / 3);
  const b = Math.round((2 * n) / 3);
  // Keep products with the same price in the same tier.
  let cut1 = a;
  while (cut1 > 0 && cut1 < n && priced[cut1].price === priced[cut1 - 1].price) cut1++;
  let cut2 = Math.max(b, cut1);
  while (cut2 > 0 && cut2 < n && priced[cut2].price === priced[cut2 - 1].price) cut2++;
  const tiers = [
    mk("premium", priced.slice(cut2).reverse()),
    mk("mid", priced.slice(cut1, cut2).reverse()),
    mk("budget", priced.slice(0, cut1).reverse()),
  ];
  return tiers.filter((t) => t.items.length > 0);
}

/**
 * Pick up to `count` models from one tier: spread over the price range, a different
 * sub-category and price where possible, one per photo (same photo = same model), photo first.
 */
export function pickModels<T extends TierProduct>(items: T[], count = 5): T[] {
  const pool = [...items]
    .filter((p, i, arr) => !p.image || arr.findIndex((q) => q.image === p.image) === i)
    .sort((a, b) => a.price - b.price);
  if (pool.length <= count) return pool.sort((a, b) => b.price - a.price);
  const withImg = pool.filter((p) => !!p.image);
  const source = withImg.length >= count ? withImg : pool;
  const chosen: T[] = [];
  const usedSubs = new Set<string>();
  // Targets are spread evenly over the tier's price range (log scale), so a range like
  // Rs 48,500 – 1,65,000 shows both ends, not only where most models sit.
  const lo = Math.log(source[0].price);
  const hi = Math.log(source[source.length - 1].price);
  const span = Math.max(hi - lo, 1e-6);
  for (let k = 0; k < count; k++) {
    const target = lo + ((k + 0.5) / count) * (hi - lo);
    let best: T | null = null;
    let bestScore = Infinity;
    for (const p of source) {
      if (chosen.includes(p)) continue;
      const dist = Math.abs(Math.log(p.price) - target) / span; // 0..1
      const repeatPenalty = usedSubs.has(p.sub_key ?? "") ? 0.15 : 0;
      const samePrice = chosen.some((c) => c.price === p.price) ? 0.1 : 0;
      const score = dist + repeatPenalty + samePrice;
      if (score < bestScore) { bestScore = score; best = p; }
    }
    if (!best) break;
    chosen.push(best);
    usedSubs.add(best.sub_key ?? "");
  }
  return chosen.sort((a, b) => b.price - a.price);
}

export const formatRs = (n: number) =>
  `Rs ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(n))}`;

export const tierRangeLabel = (t: { min: number; max: number }) =>
  t.min === t.max ? formatRs(t.min) : `${formatRs(t.min)} – ${formatRs(t.max)}`;
