import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { FileDown, Loader2, RefreshCw, Share2 } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { usePublicCatalogVisibility } from "@/hooks/usePublicCatalogVisibility";
import { isItemHidden } from "@/lib/publicCatalogVisibility";
import { toTitleCase } from "@/lib/textCase";
import {
  TIER_HINT_ML, TIER_LABEL, customerPrice, formatRs, pickModels, splitTiers, tierRangeLabel,
  type Tier, type TierId, type TierProduct,
} from "@/lib/budgetTiers";

type MainCat = { id: string; name: string; slug: string };
type SubCat = { id: string; main_category_id: string; name: string };
type Row = {
  id: string; main_category_id: string; sub_category_id: string | null; product_name: string; product_code: string;
  mrp: number | null; offer_price: number | null; primary_image_url: string | null; material: string | null;
  primary_material: string | null; dimensions: string | null; available_colors: string[] | null;
  stock_quantity: number | null; availability_status: string | null;
  product_images?: { image_url: string; display_order: number }[] | null;
};
type Item = TierProduct & { row: Row; sub_name: string | null };

const PICK = 5;

/**
 * Budget catalogues: one short PDF per price range (Premium / Mid range / Budget) for a category,
 * so the salesman can send the customer only the range that fits their budget.
 * Uses the same safe product view as the public catalog (published, approved, not deleted, no cost).
 */
export default function AdminBudgetCatalogues() {
  const vis = usePublicCatalogVisibility();
  // Opened from a lead: who it is for and what they asked, to pick the category.
  const [params] = useSearchParams();
  const forName = (params.get("for") ?? "").trim();
  const need = (params.get("need") ?? "").toLowerCase();
  const [mains, setMains] = useState<MainCat[]>([]);
  const [subs, setSubs] = useState<SubCat[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [catId, setCatId] = useState<string>("");
  const [inStockOnly, setInStockOnly] = useState(true);
  const [picked, setPicked] = useState<Record<string, Set<string>>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const [m, s, p] = await Promise.all([
      supabase.from("main_categories").select("id, name, slug").is("deleted_at", null).order("display_order"),
      supabase.from("sub_categories").select("id, main_category_id, name").is("deleted_at", null).order("display_order"),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any).from("products_safe_search").select("id, main_category_id, sub_category_id, product_name, product_code, mrp, offer_price, primary_image_url, material, primary_material, dimensions, available_colors, stock_quantity, availability_status, product_images(image_url, display_order)").limit(5000),
    ]);
    if (m.error || s.error || p.error) toast.error("Could not load products. Please try again.");
    setMains((m.data ?? []) as MainCat[]);
    setSubs((s.data ?? []) as SubCat[]);
    setRows((p.data ?? []) as Row[]);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const subName = useMemo(() => new Map(subs.map((x) => [x.id, x])), [subs]);

  const usable = useMemo(() => rows.filter((r) => {
    if (vis.ready && isItemHidden(vis.config, { id: r.id, main_category_id: r.main_category_id, sub_category_id: r.sub_category_id, isBundle: false })) return false;
    if (inStockOnly && !((r.stock_quantity ?? 0) > 0 || r.availability_status === "in_stock")) return false;
    return customerPrice(r.mrp, r.offer_price) > 0;
  }), [rows, inStockOnly, vis.ready, vis.config]);

  const countByCat = useMemo(() => {
    const c: Record<string, number> = {};
    for (const r of usable) c[r.main_category_id] = (c[r.main_category_id] ?? 0) + 1;
    return c;
  }, [usable]);

  const catList = useMemo(() => mains.filter((m) => (countByCat[m.id] ?? 0) > 0), [mains, countByCat]);
  useEffect(() => {
    if (catId || !catList.length) return;
    // From a lead: the category whose name (or its first word, e.g. "sofa" in "Sofa Sets") is in the enquiry.
    const words = (n: string) => n.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2).map((w) => w.replace(/s$/, ""));
    // Most matching words wins ("Dining Chair" beats "Coffee Chair" for "dining chair"); ties go to the bigger category.
    let hit: (typeof catList)[number] | undefined;
    let best = 0;
    if (need) for (const c of catList) {
      const ws = words(c.name);
      const score = ws.filter((w) => need.includes(w)).length * 1000 + (ws.length && ws.every((w) => need.includes(w)) ? 500 : 0) + (countByCat[c.id] ?? 0);
      if (score >= 1000 && score > best) { best = score; hit = c; }
    }
    setCatId((hit ?? catList[0]).id);
  }, [catList, catId, need, countByCat]);

  const cover = (r: Row) => [...(r.product_images ?? [])].sort((a, b) => a.display_order - b.display_order)[0]?.image_url ?? r.primary_image_url ?? null;

  const tiers: Tier<Item>[] = useMemo(() => {
    const items: Item[] = usable.filter((r) => r.main_category_id === catId).map((r) => ({
      id: r.id, price: customerPrice(r.mrp, r.offer_price), sub_key: r.sub_category_id, image: cover(r), row: r,
      sub_name: r.sub_category_id ? toTitleCase(subName.get(r.sub_category_id)?.name ?? "") || null : null,
    }));
    return splitTiers(items);
  }, [usable, catId, subName]);

  // Default picks whenever the category or the product list changes.
  useEffect(() => {
    const next: Record<string, Set<string>> = {};
    for (const t of tiers) next[t.id] = new Set(pickModels(t.items, PICK).map((p) => p.id));
    setPicked(next);
  }, [tiers]);

  const toggle = (tier: TierId, id: string) => setPicked((prev) => {
    const cur = new Set(prev[tier] ?? []);
    if (cur.has(id)) cur.delete(id);
    else {
      if (cur.size >= PICK) { toast.info(`Up to ${PICK} models per range. Untick one first.`); return prev; }
      cur.add(id);
    }
    return { ...prev, [tier]: cur };
  });

  const catName = toTitleCase(mains.find((m) => m.id === catId)?.name ?? "Furniture");

  const build = async (which: TierId | "all", mode: "download" | "share") => {
    const chosen = tiers.filter((t) => which === "all" || t.id === which)
      .map((t) => ({ t, items: t.items.filter((i) => picked[t.id]?.has(i.id)) }))
      .filter((x) => x.items.length > 0);
    if (!chosen.length) { toast.error("Tick at least one model first."); return; }
    setBusy(`${which}-${mode}`);
    try {
      const [{ prepareCatalogImages }, { generateBudgetCataloguePdf }, { downloadBlob }, { shareFilesNative }] = await Promise.all([
        import("@/lib/catalogPdf"), import("@/lib/budgetCatalogPdf"), import("@/lib/downloadBlob"), import("@/lib/nativeShare"),
      ]);
      const { map, failed } = await prepareCatalogImages(chosen.flatMap((x) => x.items.map((i) => i.image)));
      const pdfTiers = chosen.map(({ t, items }) => ({
        id: t.id, min: t.min, max: t.max,
        items: items.sort((a, b) => b.price - a.price).map((i) => ({
          product_name: toTitleCase(i.row.product_name),
          product_code: i.row.product_code,
          sub_category: i.sub_name,
          price: i.price,
          mrp: Number(i.row.mrp ?? 0),
          material: i.row.material || i.row.primary_material || null,
          dimensions: i.row.dimensions || null,
          colors: (i.row.available_colors ?? []).filter(Boolean),
          image: i.image ? map.get(i.image) ?? null : null,
        })),
      }));
      const blob = await generateBudgetCataloguePdf(catName, pdfTiers, which === "all");
      const slug = catName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
      const name = `hitech-${slug}-${which === "all" ? "all-ranges" : which}`;
      if (mode === "share") {
        await shareFilesNative([blob], name, `${catName} ${which === "all" ? "catalogue" : TIER_LABEL[which] + " range"} - Hitech Furniture`, "pdf");
      } else {
        downloadBlob(blob, `${name}.pdf`);
      }
      if (failed) toast.warning(`${failed} photo(s) could not load. Those models show "Photo on request".`);
      else toast.success("PDF ready");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "PDF failed. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminShell>
      <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">Budget Catalogues</h1>
            <p className="text-sm text-muted-foreground">കസ്റ്റമറുടെ ബജറ്റ് അനുസരിച്ച് Premium / Mid range / Budget PDF അയക്കാം. ഓരോ range-ലും 5 മോഡൽ, cost ഒരിക്കലും കാണിക്കില്ല.</p>
          </div>
          <Button variant="outline" size="sm" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
        </div>

        {forName && (
          <div className="rounded-xl border border-sky-300 bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950/30 dark:text-sky-200">
            <b>{forName}</b>-ന് വേണ്ടി{need ? <> · ആവശ്യം: <span className="italic">{need.slice(0, 120)}</span></> : null}. Range തിരഞ്ഞെടുത്ത് Share അമർത്തുക; WhatsApp-ൽ നിങ്ങൾ തന്നെ send ചെയ്യുക.
          </div>
        )}

        <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-card p-4">
          <div className="min-w-[220px]">
            <Select value={catId} onValueChange={setCatId}>
              <SelectTrigger className="h-11"><SelectValue placeholder={loading ? "Loading…" : "Choose category"} /></SelectTrigger>
              <SelectContent>
                {catList.map((c) => <SelectItem key={c.id} value={c.id}>{toTitleCase(c.name)} ({countByCat[c.id]})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={inStockOnly} onCheckedChange={(v) => setInStockOnly(!!v)} />Stock ഉള്ളത് മാത്രം</label>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button onClick={() => build("all", "download")} disabled={!!busy || !tiers.length}>
              {busy === "all-download" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}All 3 ranges PDF
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading products…</div>
        ) : !tiers.length ? (
          <p className="text-muted-foreground">ഈ category-യിൽ വിലയുള്ള product ഇല്ല.</p>
        ) : (
          <div className="grid gap-5 lg:grid-cols-3">
            {tiers.map((t) => {
              const sel = picked[t.id] ?? new Set<string>();
              return (
                <section key={t.id} className="flex flex-col rounded-xl border bg-card">
                  <header className="space-y-1 border-b p-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-semibold">{TIER_LABEL[t.id]}</h2>
                      <Badge variant="secondary">{sel.size}/{PICK} selected</Badge>
                    </div>
                    <p className="text-sm font-medium">{tierRangeLabel(t)}</p>
                    <p className="text-xs text-muted-foreground">{TIER_HINT_ML[t.id]} · {t.items.length} models in this range</p>
                    <div className="flex gap-2 pt-2">
                      <Button size="sm" className="flex-1" onClick={() => build(t.id, "share")} disabled={!!busy || !sel.size}>
                        {busy === `${t.id}-share` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Share2 className="mr-2 h-4 w-4" />}Share
                      </Button>
                      <Button size="sm" variant="outline" className="flex-1" onClick={() => build(t.id, "download")} disabled={!!busy || !sel.size}>
                        {busy === `${t.id}-download` ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}PDF
                      </Button>
                    </div>
                  </header>
                  <ul className="max-h-[520px] divide-y overflow-y-auto">
                    {[...t.items].sort((a, b) => Number(sel.has(b.id)) - Number(sel.has(a.id)) || b.price - a.price).map((i) => (
                      <li key={i.id}>
                        <label className="flex cursor-pointer items-center gap-3 p-3 hover:bg-muted/50">
                          <Checkbox checked={sel.has(i.id)} onCheckedChange={() => toggle(t.id, i.id)} />
                          {i.image ? <img src={i.image} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded object-contain bg-muted" /> : <div className="h-12 w-12 shrink-0 rounded bg-muted" />}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{toTitleCase(i.row.product_name)}</p>
                            <p className="truncate text-xs text-muted-foreground">{i.row.product_code}{i.sub_name ? ` · ${i.sub_name}` : ""}</p>
                          </div>
                          <span className="shrink-0 text-sm font-semibold">{formatRs(i.price)}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
        <p className="text-xs text-muted-foreground">Range തിരിക്കുന്നത്: ഈ category-യിലെ വിലകൾ മൂന്നായി ഭാഗിക്കും (മുകളിലെ മൂന്നിലൊന്ന് Premium). 5 മോഡൽ സ്വയം തിരഞ്ഞെടുക്കും, വേണമെങ്കിൽ tick മാറ്റാം. Customer-ന് കാണിക്കുന്ന വില: offer price ഉണ്ടെങ്കിൽ അത്, ഇല്ലെങ്കിൽ MRP.</p>
      </div>
    </AdminShell>
  );
}
