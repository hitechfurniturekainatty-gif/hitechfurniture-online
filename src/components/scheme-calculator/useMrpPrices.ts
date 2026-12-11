import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { MrpPriceRow } from "./mrpLookup";
import { REPOSE_MRP_SEED } from "./reposeMrpSeed";

/** Loads the year-wise MRP price lists; fills the table from the built-in Repose lists the first time it is empty. */
export function useMrpPrices(enabled = true) {
  const [prices, setPrices] = useState<MrpPriceRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const all: MrpPriceRow[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await (supabase as any).from("scheme_mrp_prices").select("product,size,effective_from,price,basis").eq("vendor", "repose").range(from, from + 999);
      if (error) return;
      all.push(...(data || []).map((r: any) => ({ ...r, price: Number(r.price) })));
      if (!data || data.length < 1000) break;
    }
    if (!all.length) {
      const rows = REPOSE_MRP_SEED.map(([product, size, effective_from, price]) => ({ vendor: "repose", product, size, effective_from, price, basis: size === "72x30" ? "base_72x30" : "fixed", source: "Repose South price lists (built-in)" }));
      for (let i = 0; i < rows.length; i += 200) {
        const { error } = await (supabase as any).from("scheme_mrp_prices").upsert(rows.slice(i, i + 200), { onConflict: "vendor,product,size,effective_from", ignoreDuplicates: true });
        if (error) break;
      }
      setPrices(rows.map((r) => ({ product: r.product, size: r.size, effective_from: r.effective_from, price: r.price, basis: r.basis as MrpPriceRow["basis"] })));
    } else setPrices(all);
    setLoaded(true);
  }, []);

  useEffect(() => { if (enabled) void load(); }, [enabled, load]);
  return { prices, loaded, reload: load };
}
