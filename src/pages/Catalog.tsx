import { OffersStrip } from "@/components/OffersStrip";
import { fetchCategoriesInStock, type StockMap } from "@/lib/categoriesInStock";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { WhatsAppFab } from "@/components/WhatsAppFab";
import { ProductCard, type ProductCardData } from "@/components/ProductCard";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, X, ArrowLeft, SlidersHorizontal, FileDown, Loader2, ArrowRight, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Seo } from "@/components/Seo";
import { LOCAL_BUSINESS_JSONLD } from "@/lib/localBusinessSchema";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { toTitleCase } from "@/lib/textCase";
import { toast } from "@/hooks/use-toast";
import { useHomepageSettings } from "@/hooks/useHomepageSettings";
import { useAuth } from "@/hooks/useAuth";
import { usePublicCatalogVisibility } from "@/hooks/usePublicCatalogVisibility";
import { openEnquiryForm } from "@/lib/enquiryForm";
import type { CatalogPdfItem, GroupedPdfGroup } from "@/lib/catalogPdf";
import { productImgProps, CARD_WIDTHS, CARD_SIZES } from "@/lib/productImage";

type MainCat = { id: string; name: string; slug: string; image_url: string | null };
type SubCat = { id: string; main_category_id: string; name: string; slug: string; image_url: string | null };
type Product = ProductCardData & {
  main_category_id: string;
  sub_category_id: string | null;
  mrp: number;
  offer_price: number | null;
  material?: string | null;
  dimensions?: string | null;
  __isBundle?: boolean;
};

const PAGE_SIZE = 24;

const Catalog = () => {
  const [params, setParams] = useSearchParams();
  const homeSettings = useHomepageSettings();
  const hidePrices = !!homeSettings?.hide_public_prices;
  const { isStaff, isAdmin } = useAuth();
  const vis = usePublicCatalogVisibility();
  const [allMainCats, setMainCats] = useState<MainCat[]>([]);
  const [allSubCats, setSubCats] = useState<SubCat[]>([]);
  const [allProducts, setProducts] = useState<Product[]>([]);
  // Admin "Public Visibility" rules: categories and sub-categories always stay
  // visible (so customers see what kinds of furniture we have); only the
  // products inside hidden ones drop out for the public. Staff see everything.
  const mainCats = allMainCats;
  const subCats = allSubCats;
  const products = useMemo(() => allProducts.filter((p) => !vis.itemHidden({ id: p.id, main_category_id: p.main_category_id, sub_category_id: p.sub_category_id, isBundle: !!p.__isBundle })), [allProducts, vis]);
  const hiddenForPublicCount = useMemo(() => vis.isStaffViewer ? allProducts.filter((p) => vis.itemHiddenForPublic({ id: p.id, main_category_id: p.main_category_id, sub_category_id: p.sub_category_id, isBundle: !!p.__isBundle })).length : 0, [allProducts, vis]);
  const [search, setSearch] = useState(() => params.get("q") ?? "");
  // The header search sends ?q=; follow it when it changes.
  const urlQ = params.get("q");
  useEffect(() => { if (urlQ !== null) setSearch(urlQ); }, [urlQ]);
  const deferredSearch = useDeferredValue(search);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [priceMin, setPriceMin] = useState<string>("");
  const [priceMax, setPriceMax] = useState<string>("");
  const [material, setMaterial] = useState<string>("__all__");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sort, setSort] = useState<string>("newest");
  const [downloadingPdf, setDownloadingPdf] = useState<string | null>(null);

  const activeCatSlug = params.get("cat");
  const activeSubSlug = params.get("sub");
  const activeCat = mainCats.find((c) => c.slug === activeCatSlug);

  useEffect(() => {
    if (!vis.ready) return;
    // Whole catalog switched off for the public: load categories only, no product data.
    const noProducts = vis.allHidden;
    const none = Promise.resolve({ data: [] as any[] });
    let cancelled = false;
    Promise.all([
      supabase.from("main_categories").select("id, name, slug, image_url").is("deleted_at", null).order("display_order"),
      supabase.from("sub_categories").select("id, main_category_id, name, slug, image_url").is("deleted_at", null).order("display_order"),
      noProducts ? none : (supabase as any).from("products_safe_search").select("id, main_category_id, sub_category_id, product_name, product_code, mrp, offer_price, discount_percent, availability_status, primary_image_url, primary_material, color_finish, available_colors, stock_quantity, material, dimensions, product_images(image_url, display_order), product_variants(id, color_name, color_hex, image_url, stock_quantity, display_order)").order("created_at", { ascending: false }),
      noProducts ? none : (supabase as any).from("product_bundles").select("id, main_category_id, sub_category_id, bundle_code, name, mrp, offer_price, available_colors, stock_status, material, dimensions, main_image_url").eq("is_published", true).is("deleted_at", null).order("created_at", { ascending: false }),
    ]).then(([mc, sc, pr, bn]) => {
      if (cancelled) return;
      setMainCats(mc.data ?? []);
      setSubCats(sc.data ?? []);
      const bundles: Product[] = ((bn.data ?? []) as any[]).map((b) => ({
        id: b.id,
        main_category_id: b.main_category_id,
        sub_category_id: b.sub_category_id,
        product_name: b.name,
        product_code: b.bundle_code,
        mrp: Number(b.mrp ?? 0),
        offer_price: b.offer_price != null ? Number(b.offer_price) : null,
        available_colors: b.available_colors ?? [],
        stock_quantity: b.stock_status === "out_of_stock" ? 0 : 1,
        material: b.material,
        dimensions: b.dimensions,
        product_images: b.main_image_url ? [{ image_url: b.main_image_url, display_order: 0 }] : [],
        product_variants: [],
        __isBundle: true,
      }));
      setProducts([...((pr.data ?? []) as Product[]), ...bundles]);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [vis.ready, vis.allHidden]);

  const [stockMap, setStockMap] = useState<StockMap | null>(null);
  useEffect(() => { let off = false; fetchCategoriesInStock().then((m) => { if (!off) setStockMap(m); }).catch(() => { if (!off) setStockMap({ main: {}, sub: {} }); }); return () => { off = true; }; }, []);
  // Only categories / sub-categories that currently have stock are shown (keeps the catalog clean).
  const shownMainCats = useMemo(() => stockMap ? mainCats.filter((c) => (stockMap.main[c.id] ?? 0) > 0) : [], [mainCats, stockMap]);
  const activeSubObj = activeSubSlug && activeSubSlug !== "__all__" ? subCats.find((s) => s.slug === activeSubSlug && s.main_category_id === activeCat?.id) : undefined;
  // Products here are hidden from the public by an admin rule (whole catalog, this category or sub-category).
  const scopeHidden = vis.allHidden || (!!activeCat && vis.mainHidden(activeCat.id)) || (!!activeSubObj && vis.subHidden(activeSubObj));
  const subsForActive = useMemo(() => activeCat && stockMap ? subCats.filter((s) => s.main_category_id === activeCat.id && (stockMap.sub[s.id] ?? 0) > 0) : [], [activeCat, subCats, stockMap]);

  const filtered = useMemo(() => {
    const list = products.filter((p) => {
      if (activeCat && p.main_category_id !== activeCat.id) return false;
      if (activeSubSlug && activeSubSlug !== "__all__") {
        const sub = subCats.find((s) => s.slug === activeSubSlug && s.main_category_id === activeCat?.id);
        if (sub && p.sub_category_id !== sub.id) return false;
      }
      if (deferredSearch) {
        const q = deferredSearch.toLowerCase();
        if (!p.product_name.toLowerCase().includes(q) && !p.product_code.toLowerCase().includes(q)) return false;
      }
      const eff = p.offer_price && p.offer_price < p.mrp ? p.offer_price : p.mrp;
      const min = priceMin ? Number(priceMin) : null;
      const max = priceMax ? Number(priceMax) : null;
      if (min != null && !Number.isNaN(min) && eff < min) return false;
      if (max != null && !Number.isNaN(max) && eff > max) return false;
      if (material !== "__all__" && (p.material ?? "").toLowerCase() !== material.toLowerCase()) return false;
      if (inStockOnly && (p.stock_quantity ?? 0) <= 0) return false;
      return true;
    });
    const eff = (p: Product) => (p.offer_price && p.offer_price < p.mrp ? p.offer_price : p.mrp);
    if (sort === "price_asc") list.sort((a, b) => eff(a) - eff(b));
    else if (sort === "price_desc") list.sort((a, b) => eff(b) - eff(a));
    else if (sort === "name_asc") list.sort((a, b) => a.product_name.localeCompare(b.product_name));
    return list;
  }, [products, activeCat, activeSubSlug, deferredSearch, subCats, priceMin, priceMax, material, inStockOnly, sort]);

  const materials = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) if (p.material && p.material.trim()) set.add(p.material.trim());
    return Array.from(set).sort();
  }, [products]);

  const activeFilterCount = (priceMin ? 1 : 0) + (priceMax ? 1 : 0) + (material !== "__all__" ? 1 : 0) + (inStockOnly ? 1 : 0);
  useEffect(() => { setVisible(PAGE_SIZE); }, [activeCatSlug, activeSubSlug, deferredSearch, priceMin, priceMax, material, inStockOnly, sort]);
  // Category / sub-category change swaps the whole view — start it from the top.
  useEffect(() => { window.scrollTo({ top: 0, left: 0, behavior: "auto" }); }, [activeCatSlug, activeSubSlug]);

  const visibleProducts = filtered.slice(0, visible);
  const hasMore = visible < filtered.length;

  const setCat = (slug: string | null) => {
    const next = new URLSearchParams(params);
    if (slug) next.set("cat", slug); else next.delete("cat");
    next.delete("sub");
    setParams(next, { replace: true });
  };
  const setSub = (slug: string | null) => {
    const next = new URLSearchParams(params);
    if (slug) next.set("sub", slug); else next.delete("sub");
    setParams(next, { replace: true });
  };

  const productCountByCat = useMemo(() => {
    const m: Record<string, number> = {};
    for (const p of products) m[p.main_category_id] = (m[p.main_category_id] ?? 0) + 1;
    return m;
  }, [products]);

  const isLandingView = !activeCatSlug && !deferredSearch.trim();
  const isSubPickerView = !!activeCatSlug && !activeSubSlug && !deferredSearch.trim() && subsForActive.length > 0;

  const productCountBySub = useMemo(() => {
    const m: Record<string, number> = {};
    for (const p of products) if (p.sub_category_id) m[p.sub_category_id] = (m[p.sub_category_id] ?? 0) + 1;
    return m;
  }, [products]);

  /**
   * One PDF generator for every "download" button on this page.
   *  - "view": exactly what is on screen now (current category / sub-category / filters)
   *  - { catId }: the whole category, with a section per sub-category
   *  - "all": every category in one PDF, one section per category
   * Uses only `products` (already filtered by the admin Public Visibility rules), so hidden
   * items never reach a customer's PDF, and prices are left out when "hide prices" is on.
   */
  const downloadPdf = async (scope: "view" | "all" | { catId: string }) => {
    const key = scope === "view" ? "view" : scope === "all" ? "all" : scope.catId;
    const catObj = typeof scope === "object" ? mainCats.find((c) => c.id === scope.catId) : undefined;
    const list = scope === "view" ? filtered : scope === "all" ? products : products.filter((p) => p.main_category_id === scope.catId);
    if (!list.length) {
      toast({ title: "Nothing to download", description: "Adjust filters and try again." });
      return;
    }
    setDownloadingPdf(key);
    try {
      const { lazyImport } = await import("@/lib/lazyImport");
      const [{ generateGroupedCatalogPdf, prepareCatalogImages }, { downloadBlob }] = await Promise.all([
        lazyImport(() => import("@/lib/catalogPdf")),
        lazyImport(() => import("@/lib/downloadBlob")),
      ]);
      const toItem = (p: Product): CatalogPdfItem => ({
        product_name: p.product_name,
        product_code: p.product_code,
        mrp: Number(p.mrp),
        offer_price: p.offer_price ? Number(p.offer_price) : null,
        material: p.material ?? null,
        dimensions: p.dimensions ?? null,
        cover_image: [...(p.product_images ?? [])].sort((a, b) => a.display_order - b.display_order)[0]?.image_url
          ?? p.primary_image_url
          ?? [...(p.product_variants ?? [])].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)).find((v) => v.image_url)?.image_url
          ?? null,
      });
      const group = (key: string, title: string, ps: Product[]): GroupedPdfGroup => ({ key, title, items: ps.map(toItem) });

      let groups: GroupedPdfGroup[];
      let title: string;
      let fileName: string;
      if (scope === "view") {
        const sub = activeSubSlug && activeSubSlug !== "__all__" ? subsForActive.find((s) => s.slug === activeSubSlug) : undefined;
        title = sub ? `${toTitleCase(sub.name)} Catalog` : activeCat ? `${toTitleCase(activeCat.name)} Catalog` : "Product Catalog";
        groups = [group("all", title, filtered)];
        fileName = `hitech-${[activeCat?.slug, sub?.slug].filter(Boolean).join("-") || "catalog"}.pdf`;
      } else if (scope === "all") {
        title = "Complete Furniture Catalog";
        groups = shownMainCats
          .map((c) => group(c.id, toTitleCase(c.name), list.filter((p) => p.main_category_id === c.id)))
          .filter((g) => g.items.length > 0);
        fileName = "hitech-complete-catalog.pdf";
      } else {
        const c = catObj!;
        title = `${toTitleCase(c.name)} Catalog`;
        const subs = subCats.filter((s) => s.main_category_id === c.id);
        const children = subs
          .map((s) => group(s.id, toTitleCase(s.name), list.filter((p) => p.sub_category_id === s.id)))
          .filter((g) => g.items.length > 0);
        const loose = list.filter((p) => !p.sub_category_id || !subs.some((s) => s.id === p.sub_category_id));
        if (loose.length) children.push(group("other", children.length ? "Other" : toTitleCase(c.name), loose));
        groups = children.length > 1
          ? [{ key: c.id, title: toTitleCase(c.name), items: list.map(toItem), children }]
          : [group("all", title, list)];
        fileName = `hitech-${c.slug}-catalog.pdf`;
      }

      const { map, failed } = await prepareCatalogImages(list.map((p) => toItem(p).cover_image));
      const stamp = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
      const blob = await generateGroupedCatalogPdf(
        groups,
        { title, subtitle: `Hitech Furniture & Interiors · Wayanad · ${stamp}`, filterLines: [], layout: "large", showLocation: false, showStock: false, showPrice: !hidePrices },
        map,
      );
      downloadBlob(blob, fileName);
      toast({ title: "Catalog downloaded", description: `${list.length} pieces${failed ? ` · ${failed} photo(s) could not load` : ""} · Share it on WhatsApp anytime.` });
    } catch (e) {
      console.error(e);
      toast({ title: "PDF generation failed", description: "Please try again.", variant: "destructive" });
    } finally {
      setDownloadingPdf(null);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Seo
        title={activeCat ? `${activeCat.name} — Hitech Furniture Catalog` : "Furniture Catalogue in Kalpetta, Wayanad | Hitech Furniture"}
        description={activeCat ? `Browse ${activeCat.name.toLowerCase()} from Hitech Furniture & Interiors, Wayanad. Filter by price, material and stock. Download PDF or enquire on WhatsApp.` : "Explore sofas, dining tables and chairs, beds, wardrobes, office furniture and outdoor seating from Hitech Furniture & Interiors in Kalpetta, Wayanad."}
        jsonLd={LOCAL_BUSINESS_JSONLD}
      />
      <SiteHeader />
      <OffersStrip where="catalog" className="pt-3" />

      <section className="border-b border-border bg-gradient-to-br from-muted/55 via-background to-primary/5">
        <div className="container-page py-12 md:py-16">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-accent">Hitech furniture collection</p>
          <h1 className="max-w-3xl font-display text-4xl leading-tight text-foreground md:text-5xl">
            {isLandingView ? "Furniture for every room, style and space." : isSubPickerView ? toTitleCase(activeCat?.name ?? "") : activeCat ? toTitleCase(activeCat.name) : "Browse our collection"}
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-7 text-muted-foreground md:text-base">
            {isLandingView ? "Explore our live furniture catalog by category, or search directly by product name or code." : isSubPickerView ? "Choose the collection you want to explore." : "Browse available designs, compare options and open any product for full details and enquiry."}
          </p>
        </div>
      </section>

      <main className="container-page py-8 md:py-10">
        {vis.isStaffViewer && (vis.allHiddenForPublic || hiddenForPublicCount > 0) && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
            <span>{vis.allHiddenForPublic ? "Staff view: the public catalog is OFF for customers right now." : `Staff view: ${hiddenForPublicCount} item(s) on this page are hidden from the public.`}</span>
            {isAdmin && <a href="/admin/catalog-visibility" className="font-semibold underline underline-offset-2">Public Visibility settings</a>}
          </div>
        )}
        <div className="mb-8 rounded-2xl border border-border bg-card p-4 shadow-sm md:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-xl">
              <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search furniture by name or product code…" className="h-11 rounded-xl bg-background pl-11" />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" className="h-11 rounded-xl">
                    <SlidersHorizontal className="mr-2 h-4 w-4" /> Filters
                    {activeFilterCount > 0 && <span className="ml-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">{activeFilterCount}</span>}
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
                  <SheetHeader><SheetTitle>Filter products</SheetTitle></SheetHeader>
                  <div className="mt-6 space-y-6">
                    <div>
                      <p className="mb-2 text-sm font-medium">Main category</p>
                      <Select value={activeCatSlug ?? "__all__"} onValueChange={(v) => setCat(v === "__all__" ? null : v)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="__all__">All categories</SelectItem>{shownMainCats.map((c) => <SelectItem key={c.id} value={c.slug}>{toTitleCase(c.name)}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    {activeCat && subsForActive.length > 0 && (
                      <div>
                        <p className="mb-2 text-sm font-medium">Sub-category</p>
                        <Select value={activeSubSlug ?? "__all__"} onValueChange={(v) => setSub(v === "__all__" ? null : v)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent><SelectItem value="__all__">All sub-categories</SelectItem>{subsForActive.map((s) => <SelectItem key={s.id} value={s.slug}>{toTitleCase(s.name)}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                    )}
                    {!hidePrices && (
                      <div>
                        <p className="mb-2 text-sm font-medium">Price range (₹)</p>
                        <div className="flex items-center gap-2"><Input type="number" inputMode="numeric" placeholder="Min" value={priceMin} onChange={(e) => setPriceMin(e.target.value)} /><span className="text-muted-foreground">to</span><Input type="number" inputMode="numeric" placeholder="Max" value={priceMax} onChange={(e) => setPriceMax(e.target.value)} /></div>
                      </div>
                    )}
                    {materials.length > 0 && (
                      <div><p className="mb-2 text-sm font-medium">Material</p><Select value={material} onValueChange={setMaterial}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__all__">All materials</SelectItem>{materials.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent></Select></div>
                    )}
                    <label className="flex items-center gap-2 text-sm"><Checkbox checked={inStockOnly} onCheckedChange={(v) => setInStockOnly(v === true)} />In stock only</label>
                    <Button variant="ghost" size="sm" onClick={() => { setPriceMin(""); setPriceMax(""); setMaterial("__all__"); setInStockOnly(false); }}>Clear filters</Button>
                  </div>
                </SheetContent>
              </Sheet>

              {!isLandingView && !isSubPickerView && (
                <>
                  <Select value={sort} onValueChange={setSort}><SelectTrigger className="h-11 w-[155px] rounded-xl"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="newest">Newest</SelectItem>{!hidePrices && <SelectItem value="price_asc">Price: low → high</SelectItem>}{!hidePrices && <SelectItem value="price_desc">Price: high → low</SelectItem>}<SelectItem value="name_asc">Name A–Z</SelectItem></SelectContent></Select>
                  {isStaff && <Button variant="outline" className="h-11 rounded-xl" onClick={() => void downloadPdf("view")} disabled={!!downloadingPdf}>{downloadingPdf === "view" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}Catalog PDF</Button>}
                </>
              )}
              {isStaff && isLandingView && !loading && shownMainCats.length > 0 && !vis.allHidden && (
                <Button variant="outline" className="h-11 rounded-xl" onClick={() => void downloadPdf("all")} disabled={!!downloadingPdf}>{downloadingPdf === "all" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}Full Catalog PDF</Button>
              )}
            </div>
          </div>
          {!isLandingView && (scopeHidden && filtered.length === 0
            ? <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"><p className="text-sm font-medium text-foreground">ഈ collection showroom-ൽ നേരിട്ട് കാണാം <span className="text-muted-foreground">· Photos WhatsApp-ൽ ചോദിക്കാം</span></p><Button size="sm" className="h-11 rounded-xl" onClick={() => openEnquiryForm({ productName: activeSubObj?.name ?? activeCat?.name })}>Ask for photos</Button></div>
            : <div className="mt-4 border-t border-border pt-3 text-xs font-medium text-muted-foreground">{filtered.length} {filtered.length === 1 ? "piece" : "pieces"} found</div>)}
        </div>

        {isLandingView ? (
          loading || !stockMap ? (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-square animate-pulse rounded-2xl bg-muted" />)}</div>
          ) : shownMainCats.length === 0 ? (
            <EmptyState title="No categories yet" text="Furniture categories will appear here once published." />
          ) : (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
              {shownMainCats.map((c) => (
                <div key={c.id} className="relative">
                  <button type="button" onClick={() => setCat(c.slug)} className="group overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-product">
                  <div className="aspect-[4/3] overflow-hidden bg-muted/30">{c.image_url ? <img {...productImgProps(c.image_url, { widths: CARD_WIDTHS, sizes: CARD_SIZES, fallbackWidth: 540 })} alt={c.name} loading="lazy" decoding="async" className="h-full w-full object-contain p-5 transition duration-500 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center bg-gradient-to-br from-primary/10 to-accent/10"><span className="font-display text-4xl text-primary">{c.name[0]}</span></div>}</div>
                  <div className="flex items-center justify-between gap-3 p-4"><div><p className="font-display text-lg text-foreground">{toTitleCase(c.name)}</p><p className="mt-1 text-xs text-muted-foreground">{vis.mainHidden(c.id) ? "See at our showroom" : `${productCountByCat[c.id] ?? 0} pieces`}</p></div><ArrowRight className="h-4 w-4 text-muted-foreground transition group-hover:translate-x-1 group-hover:text-primary" /></div>
                </button>
                  {isStaff && !vis.mainHidden(c.id) && (productCountByCat[c.id] ?? 0) > 0 && (
                    <button type="button" onClick={() => void downloadPdf({ catId: c.id })} disabled={!!downloadingPdf} aria-label={`Download ${toTitleCase(c.name)} catalog PDF`} title="Download PDF" className="absolute right-2 top-2 inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-background/95 px-3 text-xs font-semibold text-foreground shadow-sm backdrop-blur transition hover:border-primary/40 hover:text-primary disabled:opacity-60">
                      {downloadingPdf === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}PDF
                    </button>
                  )}
                </div>
              ))}
            </div>
          )
        ) : isSubPickerView ? (
          <>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><Button variant="ghost" size="sm" onClick={() => setCat(null)}><ArrowLeft className="mr-1.5 h-4 w-4" /> All categories</Button><div className="flex flex-wrap gap-2">{isStaff && activeCat && !vis.mainHidden(activeCat.id) && (productCountByCat[activeCat.id] ?? 0) > 0 && <Button variant="outline" size="sm" onClick={() => void downloadPdf({ catId: activeCat.id })} disabled={!!downloadingPdf}>{downloadingPdf === activeCat.id ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileDown className="mr-1.5 h-4 w-4" />}{toTitleCase(activeCat.name)} PDF</Button>}<Button variant="outline" size="sm" onClick={() => setSub("__all__")}>View all {toTitleCase(activeCat?.name ?? "")}</Button></div></div>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
              <button type="button" onClick={() => { const next = new URLSearchParams(params); next.set("cat", activeCatSlug!); next.set("sub", "__all__"); setParams(next, { replace: true }); }} className="group flex aspect-[4/3] flex-col items-center justify-center rounded-2xl border border-border bg-gradient-to-br from-primary/10 to-accent/10 p-5 text-center transition hover:-translate-y-1 hover:shadow-product"><span className="font-display text-2xl text-primary">All {toTitleCase(activeCat?.name ?? "")}</span><span className="mt-2 text-xs text-muted-foreground">{activeCat && vis.mainHidden(activeCat.id) ? "See at our showroom" : `${productCountByCat[activeCat?.id ?? ""] ?? 0} pieces`}</span></button>
              {subsForActive.map((s) => (
                <button key={s.id} type="button" onClick={() => setSub(s.slug)} className="group overflow-hidden rounded-2xl border border-border bg-card text-left shadow-sm transition hover:-translate-y-1 hover:shadow-product"><div className="aspect-[4/3] bg-muted/25">{s.image_url ? <img {...productImgProps(s.image_url, { widths: CARD_WIDTHS, sizes: CARD_SIZES, fallbackWidth: 540 })} alt={s.name} loading="lazy" decoding="async" className="h-full w-full object-contain p-5 transition duration-500 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center bg-gradient-to-br from-primary/10 to-accent/10"><span className="font-display text-3xl text-primary">{s.name[0]}</span></div>}</div><div className="flex items-center justify-between gap-3 p-4"><div><p className="font-display text-lg">{toTitleCase(s.name)}</p><p className="mt-1 text-xs text-muted-foreground">{vis.subHidden(s) ? "See at our showroom" : `${productCountBySub[s.id] ?? 0} pieces`}</p></div><ArrowRight className="h-4 w-4 text-muted-foreground" /></div></button>
              ))}
            </div>
          </>
        ) : (
          <>
            {(() => {
              const sub = activeSubSlug && activeSubSlug !== "__all__" ? subsForActive.find((s) => s.slug === activeSubSlug) : undefined;
              const subLabel = sub ? toTitleCase(sub.name) : activeSubSlug === "__all__" && activeCat ? `All ${toTitleCase(activeCat.name)}` : null;
              const crumbBtn = "rounded-full px-2 py-1 text-muted-foreground transition hover:bg-muted hover:text-foreground";
              return (
                <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-1 text-sm">
                  <button type="button" className={crumbBtn} onClick={() => { setCat(null); setSearch(""); }}>Catalog</button>
                  {activeCat && <><ChevronRight className="h-4 w-4 text-muted-foreground/60" />{subLabel && subsForActive.length > 0 ? <button type="button" className={crumbBtn} onClick={() => setSub(null)}>{toTitleCase(activeCat.name)}</button> : <span className="px-2 py-1 font-medium text-foreground">{toTitleCase(activeCat.name)}</span>}</>}
                  {activeCat && subLabel && <><ChevronRight className="h-4 w-4 text-muted-foreground/60" /><span className="px-2 py-1 font-medium text-foreground">{subLabel}</span></>}
                  {search && <button type="button" className={`${crumbBtn} ml-auto inline-flex items-center`} onClick={() => setSearch("")}><X className="mr-1 h-3 w-3" /> Clear search</button>}
                </nav>
              );
            })()}
          </>
        )}

        {!isLandingView && !isSubPickerView && (
          loading ? <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="aspect-[4/5] animate-pulse rounded-2xl bg-muted" />)}</div>
          : filtered.length === 0 && scopeHidden ? (
            <div className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-8 text-center shadow-sm md:p-12">
              <p className="font-display text-2xl text-foreground">{activeSubObj ? toTitleCase(activeSubObj.name) : activeCat ? toTitleCase(activeCat.name) : "Our collection"} — see it at our showroom</p>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">{vis.message}</p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <Button className="rounded-xl" onClick={() => openEnquiryForm({ productName: activeSubObj?.name ?? activeCat?.name })}>Ask for photos / enquire</Button>
                <Button variant="outline" className="rounded-xl" asChild><a href={homeSettings?.google_maps_url || "https://maps.app.goo.gl/DQWJCG1xRGEcRzx56"} target="_blank" rel="noopener noreferrer">Showroom location</a></Button>
              </div>
            </div>
          )
          : filtered.length === 0 ? <EmptyState title="No products found" text="Try a different search, category or filter." />
          : <><div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">{visibleProducts.map((p) => <ProductCard key={(p.__isBundle ? "b-" : "p-") + p.id} product={p} hidePrice={hidePrices} linkPrefix={p.__isBundle ? "bundle" : "product"} />)}</div>{hasMore && <div className="mt-10 flex justify-center"><Button variant="outline" size="lg" className="rounded-xl" onClick={() => setVisible((v) => v + PAGE_SIZE)}>Load more ({filtered.length - visible})</Button></div>}</>
        )}
      </main>

      {isStaff && <div className="mx-auto w-full max-w-7xl px-4 pb-6"><a href="/admin/staff-catalog" className="inline-flex min-h-11 items-center rounded-xl border border-amber-200 bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-950 hover:bg-amber-200">Staff Catalog →</a></div>}
      <SiteFooter />
      <WhatsAppFab message={activeCat ? `Hello Hitech Furniture, I'd like to know more about your ${toTitleCase(activeSubObj?.name ?? activeCat.name)} collection.` : undefined} />
    </div>
  );
};

const EmptyState = ({ title, text }: { title: string; text: string }) => <div className="rounded-2xl border border-dashed border-border bg-card p-12 text-center md:p-16"><p className="font-display text-xl text-foreground">{title}</p><p className="mt-2 text-sm text-muted-foreground">{text}</p></div>;

const Chip = ({ active, subtle, onClick, children }: { active: boolean; subtle?: boolean; onClick: () => void; children: React.ReactNode }) => (
  <button onClick={onClick} className={cn("rounded-full border px-4 py-2 transition", subtle ? "text-xs" : "text-sm font-semibold", active ? "border-primary bg-primary text-primary-foreground shadow-sm" : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-primary")}>{children}</button>
);

export default Catalog;