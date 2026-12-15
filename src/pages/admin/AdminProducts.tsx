import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AdminShell } from "@/components/admin/AdminShell";
import { ImageUploader, type UploadedImage } from "@/components/admin/ImageUploader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import { Loader2, Pencil, Plus, Search, Trash2, Boxes, Tag, Printer, AlertTriangle, X, MapPin, KeyRound, LayoutGrid, List as ListIcon, Upload, Package, ChevronRight, ChevronDown, FileDown, QrCode, EyeOff, ArrowDownToLine, ArrowUpFromLine, MoreHorizontal } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { formatINR } from "@/lib/brand";
import { scrollFocusedIntoView } from "@/lib/mobileFocusScroll";
import { AutoSuggestInput, type Suggestion } from "@/components/admin/AutoSuggestInput";
import { StockMovementDialog } from "@/components/admin/StockMovementDialog";
import { ProductQrDialog, type QrTarget } from "@/components/admin/ProductQrDialog";
import { PriceLabelPrintDialog, type LabelProduct } from "@/components/admin/PriceLabelPrintDialog";
import { LocationsDialog } from "@/components/admin/LocationsDialog";
import { CatalogPinDialog } from "@/components/admin/CatalogPinDialog";
import { ProductVariantsEditor, type VariantDraft } from "@/components/admin/ProductVariantsEditor";
import { PriceHistorySection } from "@/components/admin/PriceHistorySection";
import { titleCaseTrim, toTitleCase } from "@/lib/textCase";

type MainCat = { id: string; name: string; image_url: string | null; display_order: number };
type SubCat = { id: string; main_category_id: string; name: string; image_url: string | null; display_order: number };
type Location = {
  id: string;
  building: string;
  floor: string;
  section: string | null;
  part: string | null;
  display_order: number;
  is_active: boolean;
};
type Product = {
  id: string;
  product_name: string;
  product_code: string;
  description: string | null;
  cost_price: number | null;
  mrp: number;
  offer_price: number | null;
  available_colors: string[] | null;
  material: string | null;
  dimensions: string | null;
  stock_quantity: number;
  reorder_level: number;
  is_featured: boolean;
  is_published: boolean;
  main_category_id: string;
  sub_category_id: string | null;
  location_id: string | null;
  stock_status: "in_stock" | "out_of_stock";
  product_images: { id: string; image_url: string; display_order: number }[];
  deleted_at?: string | null;
  primary_image_url?: string | null;
  primary_material?: string | null;
  color_finish?: string | null;
  dim_height?: number | null;
  dim_width?: number | null;
  dim_depth?: number | null;
};

// "Needs details" check: what a product is missing. Products come from
// Output Books with a name, code and MRP only, so these show staff what to
// fill in. Finding a gap never hides, unpublishes or deletes anything.
type Gap = "photo" | "mrp" | "subcat" | "size" | "material" | "colour" | "place";
const GAP_LABEL: Record<Gap, string> = {
  photo: "No photo",
  mrp: "No MRP",
  subcat: "No sub-category",
  place: "Not placed on a floor",
  size: "No size",
  material: "No material",
  colour: "No colour",
};
const blank = (v: string | null | undefined) => !v || v.trim() === "";
const productGaps = (p: Product, placed: boolean): Gap[] => {
  const g: Gap[] = [];
  if (blank(p.primary_image_url) && (p.product_images ?? []).length === 0) g.push("photo");
  if (!(Number(p.mrp) > 0)) g.push("mrp");
  if (!p.sub_category_id) g.push("subcat");
  if (!placed) g.push("place");
  if (blank(p.dimensions) && p.dim_height == null && p.dim_width == null && p.dim_depth == null) g.push("size");
  if (blank(p.material) && blank(p.primary_material)) g.push("material");
  if ((p.available_colors ?? []).length === 0 && blank(p.color_finish)) g.push("colour");
  return g;
};

type FormState = {
  product_name: string;
  product_code: string;
  description: string;
  cost_price: string;
  mrp: string;
  offer_price: string;
  available_colors: string;
  material: string;
  dimensions: string;
  stock_quantity: string;
  reorder_level: string;
  is_featured: boolean;
  is_published: boolean;
  main_category_id: string;
  sub_category_id: string;
  location_id: string;
  location_building: string;
  location_floor: string;
  location_section: string;
  stock_status: "in_stock" | "out_of_stock";
  images: UploadedImage[];
  variants: VariantDraft[];
  // structured new fields
  hsn_code: string;
  gst_rate: string;
  primary_material: string;
  secondary_material: string;
  dim_height: string;
  dim_width: string;
  dim_depth: string;
  color_finish: string;
  warranty_period: string;
  delivery_condition: string;
  publish_immediately: boolean;
};

const emptyForm: FormState = {
  product_name: "", product_code: "", description: "",
  cost_price: "", mrp: "", offer_price: "",
  available_colors: "", material: "", dimensions: "",
  stock_quantity: "0",
  reorder_level: "5",
  is_featured: true, is_published: false,
  main_category_id: "", sub_category_id: "",
  location_id: "", location_building: "", location_floor: "", location_section: "",
  stock_status: "in_stock",
  images: [],
  variants: [],
  hsn_code: "", gst_rate: "", primary_material: "",
  secondary_material: "", dim_height: "", dim_width: "", dim_depth: "",
  color_finish: "", warranty_period: "", delivery_condition: "",
  publish_immediately: true,
};

// Small resized copy of a storage photo so the admin grid doesn't download full HD originals.
const thumb = (url: string | undefined, width: number) => {
  if (!url) return undefined;
  // Output Books photos are full-size originals (~1800px); serve a small cached copy instead.
  if (url.startsWith("https://books.hitechfurniture.online/")) {
    return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=${width}&q=70&output=webp`;
  }
  if (!url.includes("/storage/v1/object/public/")) return url;
  return url.replace("/object/public/", "/render/image/public/") + (url.includes("?") ? "&" : "?") + `width=${width}&quality=70&resize=contain`;
};

const AdminProducts = () => {
  const { isAdmin, isOfficeStaff, loading: authLoading } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [mainCats, setMainCats] = useState<MainCat[]>([]);
  const [subCats, setSubCats] = useState<SubCat[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [locationsDialogOpen, setLocationsDialogOpen] = useState(false);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Typing stays instant; the heavy filtering/re-render runs on the deferred value.
  const deferredSearch = useDeferredValue(search);
  // Only render the first batch of rows; more load as the user scrolls.
  const PAGE_SIZE = 60;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const [filterProductName, setFilterProductName] = useState<string>("__all__");
  const [filterProductCode, setFilterProductCode] = useState<string>("__all__");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [stockProduct, setStockProduct] = useState<Product | null>(null);
  const [stockInitialTab, setStockInitialTab] = useState<"in" | "out" | "history">("in");
  const openStock = (p: Product, tab: "in" | "out" | "history" = "in") => {
    setStockInitialTab(tab);
    setStockProduct(p);
  };
  const [qrTarget, setQrTarget] = useState<QrTarget | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [labelDialogOpen, setLabelDialogOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfStockFilter, setPdfStockFilter] = useState<"all" | "ready" | "none">("all");
  const [pdfMainCat, setPdfMainCat] = useState<string>("__all__");
  const [pdfSubCat, setPdfSubCat] = useState<string>("__all__");
  // Track the prices we loaded so we can detect changes on save and log
  // a new effective-dated row in product_price_history via the RPC.
  const [origPrices, setOrigPrices] = useState<{ cost: number | null; mrp: number | null; selling: number | null } | null>(null);
  const [priceEffectiveDate, setPriceEffectiveDate] = useState<string>("");
  const [historyReloadKey, setHistoryReloadKey] = useState(0);
  const [showLowStockOnly, setShowLowStockOnly] = useState(false);
  const [showDraftsOnly, setShowDraftsOnly] = useState(false);
  const [filterGap, setFilterGap] = useState<Gap | "__all__">("__all__");
  const [filterMainCat, setFilterMainCat] = useState<string>("__all__");
  const [filterSubCat, setFilterSubCat] = useState<string>("__all__");
  const [filterColor, setFilterColor] = useState<string>("__all__");
  const [filterPriceMin, setFilterPriceMin] = useState<string>("");
  const [filterPriceMax, setFilterPriceMax] = useState<string>("");
  const [filterBuilding, setFilterBuilding] = useState<string>("__all__");
  const [filterFloor, setFilterFloor] = useState<string>("__all__");
  const [filterLocId, setFilterLocId] = useState<string>("__all__");
  const [viewMode, setViewMode] = useState<"list" | "grid" | "stock">(() => {
    if (typeof window === "undefined") return "list";
    return (localStorage.getItem("admin_products_view") as "list" | "grid" | "stock") || "grid";
  });
  const [expandedCats, setExpandedCats] = useState<Set<string>>(new Set());
  const [stockItemView, setStockItemView] = useState<"grid" | "list">("grid");
  const [stockFilter, setStockFilter] = useState<"all" | "with_stock" | "without_stock">("all");
  // Per-product committed (reserved) quantity from finalized, not-yet-delivered
  // ready-stock items. Live computed via the get_reserved_stock() DB function
  // so it always reflects current orders without storing duplicate state.
  const [reservedMap, setReservedMap] = useState<Record<string, number>>({});
  const reservedOf = (id: string) => reservedMap[id] ?? 0;
  const availableOf = (id: string, onHand: number) => Math.max(0, onHand - reservedOf(id));
  useEffect(() => {
    try { localStorage.setItem("admin_products_view", viewMode); } catch {}
  }, [viewMode]);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const clearSelection = () => setSelected(new Set());

  const load = async () => {
    // Page through ALL products (no silent cap). On any network error keep
    // the list already on screen instead of blanking it.
    const all: Product[] = [];
    for (let from = 0; ; from += 500) {
      const { data, error } = await supabase
        .from("products")
        .select("*, product_images(id, image_url, display_order)")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, from + 499);
      if (error) {
        toast({ title: "Products load failed", description: "Network problem — showing last loaded list. Try again.", variant: "destructive" });
        return;
      }
      all.push(...((data ?? []) as Product[]));
      if (!data || data.length < 500) break;
    }
    const safe = all.filter((p) => !p.deleted_at);
    setProducts(safe);
    // Refresh reserved totals alongside products — kept best-effort so a
    // function/permission glitch never blocks the catalog from rendering.
    try {
      const { data: rs } = await (supabase as any).rpc("get_reserved_stock");
      const map: Record<string, number> = {};
      ((rs ?? []) as { product_id: string; reserved: number }[]).forEach((r) => {
        map[r.product_id] = Number(r.reserved) || 0;
      });
      setReservedMap(map);
    } catch {
      setReservedMap({});
    }
  };

  useEffect(() => {
    // Start independent requests together so the page is not held up by
    // sequential network round-trips on mobile connections.
    void load();
    void Promise.all([
      supabase.from("main_categories").select("id, name, image_url, display_order").order("display_order"),
      supabase.from("sub_categories").select("id, main_category_id, name, image_url, display_order").order("display_order"),
      supabase.from("product_locations").select("id, building, floor, section, part, display_order, is_active").eq("is_active", true).order("display_order"),
    ]).then(([main, sub, loc]) => {
      setMainCats((main.data ?? []) as MainCat[]);
      setSubCats((sub.data ?? []) as SubCat[]);
      setLocations((loc.data ?? []) as unknown as Location[]);
    });
  }, []);

  const loadLocations = async () => {
    const { data } = await supabase
      .from("product_locations")
      .select("*")
      .order("display_order");
    setLocations((data ?? []) as unknown as Location[]);
  };

  // Lower-cased search text per product, built once per product load (not per keystroke).
  const searchIndex = useMemo(() => {
    const m = new Map<string, { name: string; code: string; nameC: string; codeC: string; codeName: string; all: string }>();
    const compact = (v: string) => v.replace(/[^a-z0-9]/g, "");
    for (const p of products) {
      const name = (p.product_name ?? "").toLowerCase();
      const code = (p.product_code ?? "").toLowerCase();
      const rest = [p.material ?? "", p.description ?? "", ...(p.available_colors ?? [])].join(" ").toLowerCase();
      m.set(p.id, { name, code, nameC: compact(name), codeC: compact(code), codeName: `${name} ${code}`, all: `${name} ${code} ${rest}` });
    }
    return m;
  }, [products]);

  const filtered = useMemo(() => {
    let list = products;
    if (showLowStockOnly) {
      list = list.filter((p) => p.stock_quantity <= (p.reorder_level ?? 5));
    }
    if (showDraftsOnly) {
      list = list.filter((p) => !p.is_published);
    }
    if (filterGap !== "__all__") {
      list = list.filter((p) => productGaps(p, locations.some((x) => x.id === p.location_id)).includes(filterGap));
    }
    if (filterMainCat !== "__all__") {
      list = list.filter((p) => p.main_category_id === filterMainCat);
    }
    if (filterSubCat !== "__all__") {
      list = list.filter((p) => p.sub_category_id === filterSubCat);
    }
    if (filterColor !== "__all__") {
      list = list.filter((p) => (p.available_colors ?? []).some((c) => c.toLowerCase() === filterColor.toLowerCase()));
    }
    const min = filterPriceMin ? Number(filterPriceMin) : null;
    const max = filterPriceMax ? Number(filterPriceMax) : null;
    if (min !== null || max !== null) {
      list = list.filter((p) => {
        const price = p.offer_price ?? p.mrp;
        if (min !== null && price < min) return false;
        if (max !== null && price > max) return false;
        return true;
      });
    }
    if (filterBuilding === "__none__") {
      list = list.filter((p) => !locations.some((x) => x.id === p.location_id));
    } else if (filterBuilding !== "__all__" || filterFloor !== "__all__" || filterLocId !== "__all__") {
      list = list.filter((p) => {
        const l = locations.find((x) => x.id === p.location_id);
        if (!l) return false;
        if (filterLocId !== "__all__") return l.id === filterLocId;
        if (filterBuilding !== "__all__" && l.building !== filterBuilding) return false;
        if (filterFloor !== "__all__" && l.floor !== filterFloor) return false;
        return true;
      });
    }
    if (filterProductName !== "__all__") {
      list = list.filter((p) => p.product_name === filterProductName);
    }
    if (filterProductCode !== "__all__") {
      list = list.filter((p) => p.product_code === filterProductCode);
    }
    const q = deferredSearch.trim().toLowerCase();
    if (q) {
      const compact = (v: string) => v.replace(/[^a-z0-9]/g, "");
      const qc = compact(q);
      const tokens = q.split(/\s+/).filter(Boolean);
      const scored: { p: Product; score: number; i: number }[] = [];
      list.forEach((p, i) => {
        const ix = searchIndex.get(p.id);
        if (!ix) return;
        let score = -1;
        if (ix.code === q || (qc && ix.codeC === qc)) score = 0;
        else if (ix.name === q || (qc && ix.nameC === qc)) score = 1;
        else if (ix.code.startsWith(q) || (qc && ix.codeC.startsWith(qc))) score = 2;
        else if (ix.name.startsWith(q) || (qc && ix.nameC.startsWith(qc))) score = 3;
        else if (ix.code.includes(q)) score = 4;
        else if (ix.name.includes(q)) score = 5;
        else if (tokens.every((t) => ix.codeName.includes(t))) score = 6;
        else if (tokens.every((t) => ix.all.includes(t))) score = 7;
        if (score >= 0) scored.push({ p, score, i });
      });
      // Exact code/name matches first; ties keep the original (newest-first) order.
      scored.sort((a, b) => a.score - b.score || a.i - b.i);
      list = scored.map((x) => x.p);
    }
    return list;
  }, [products, deferredSearch, searchIndex, showLowStockOnly, showDraftsOnly, filterGap, filterMainCat, filterSubCat, filterColor, filterPriceMin, filterPriceMax, filterProductName, filterProductCode, filterBuilding, filterFloor, filterLocId, locations]);
  const visible = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);
  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [filtered, viewMode]);
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= filtered.length) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setVisibleCount((c) => c + PAGE_SIZE);
    }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [visibleCount, filtered.length, viewMode]);
  const fBuildings = useMemo(() => Array.from(new Set(locations.map((l) => l.building))), [locations]);
  const fFloors = useMemo(() => filterBuilding === "__none__" ? [] : Array.from(new Set(locations.filter((l) => filterBuilding === "__all__" || l.building === filterBuilding).map((l) => l.floor))), [locations, filterBuilding]);
  const fParts = useMemo(() => filterBuilding === "__none__" ? [] : locations.filter((l) => (filterBuilding === "__all__" || l.building === filterBuilding) && (filterFloor === "__all__" || l.floor === filterFloor)), [locations, filterBuilding, filterFloor]);

  // Unique product names/codes, for the dropdown filters
  const allProductNames = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => p.product_name && set.add(p.product_name));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);
  const allProductCodes = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => p.product_code && set.add(p.product_code));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  // Unique colors seen across all products, for the color filter dropdown
  const allColors = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => (p.available_colors ?? []).forEach((c) => c && set.add(c)));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const subCatsForFilter = useMemo(
    () => (filterMainCat === "__all__" ? subCats : subCats.filter((s) => s.main_category_id === filterMainCat)),
    [filterMainCat, subCats],
  );

  const gapCounts = useMemo(() => {
    const placed = new Set(locations.map((l) => l.id));
    const c: Record<Gap, number> = { photo: 0, mrp: 0, subcat: 0, place: 0, size: 0, material: 0, colour: 0 };
    for (const p of products) for (const g of productGaps(p, !!p.location_id && placed.has(p.location_id))) c[g] += 1;
    return c;
  }, [products, locations]);

  const hasActiveFilters =
    !!search || showLowStockOnly || showDraftsOnly || filterGap !== "__all__" ||
    filterMainCat !== "__all__" || filterSubCat !== "__all__" || filterColor !== "__all__" ||
    filterProductName !== "__all__" || filterProductCode !== "__all__" ||
    !!filterPriceMin || !!filterPriceMax ||
    filterBuilding !== "__all__" || filterFloor !== "__all__" || filterLocId !== "__all__";

  const clearAllFilters = () => {
    setSearch("");
    setShowLowStockOnly(false); setShowDraftsOnly(false); setFilterGap("__all__");
    setFilterMainCat("__all__"); setFilterSubCat("__all__"); setFilterColor("__all__");
    setFilterProductName("__all__"); setFilterProductCode("__all__");
    setFilterPriceMin(""); setFilterPriceMax("");
    setFilterBuilding("__all__"); setFilterFloor("__all__"); setFilterLocId("__all__");
  };

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock_quantity <= (p.reorder_level ?? 5)).length,
    [products],
  );
  const draftCount = useMemo(() => products.filter((p) => !p.is_published).length, [products]);
  const selectedProducts = useMemo(
    () => products.filter((p) => selected.has(p.id)),
    [products, selected],
  );

  // Closing stock — group by main category. Unit value uses cost_price
  // when set, otherwise falls back to offer_price/MRP so the figure is
  // never zero just because cost isn't entered.
  const stockByCategory = useMemo(() => {
    const catName = (id: string) =>
      mainCats.find((c) => c.id === id)?.name || "Uncategorised";
    const groups = new Map<string, { id: string; name: string; items: Product[]; qty: number; amount: number }>();
    for (const p of filtered) {
      const key = p.main_category_id || "__none";
      const g = groups.get(key) ?? { id: key, name: catName(p.main_category_id), items: [], qty: 0, amount: 0 };
      const unit = Number(p.cost_price ?? p.offer_price ?? p.mrp ?? 0);
      g.items.push(p);
      g.qty += Number(p.stock_quantity) || 0;
      g.amount += unit * (Number(p.stock_quantity) || 0);
      groups.set(key, g);
    }
    let list = Array.from(groups.values());
    if (stockFilter === "with_stock") list = list.filter((g) => g.qty > 1);
    if (stockFilter === "without_stock") list = list.filter((g) => g.qty <= 1);
    return list.sort((a, b) => b.amount - a.amount);
  }, [filtered, mainCats, stockFilter]);
  const stockTotals = useMemo(
    () => stockByCategory.reduce(
      (a, g) => ({ qty: a.qty + g.qty, amount: a.amount + g.amount }),
      { qty: 0, amount: 0 },
    ),
    [stockByCategory],
  );
  const toggleCat = (id: string) =>
    setExpandedCats((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const subsForForm = subCats.filter((s) => s.main_category_id === form.main_category_id);

  // Duplicate guard: product codes are unique business identifiers. Keep this
  // visible while typing so staff can open the existing item instead of
  // discovering the collision only after pressing Create.
  const duplicateCodeProduct = useMemo(() => {
    const code = form.product_code.trim().toLowerCase();
    if (!code) return null;
    return products.find(
      (p) => p.id !== editing?.id && p.product_code.trim().toLowerCase() === code,
    ) ?? null;
  }, [products, form.product_code, editing?.id]);

  const possibleNameDuplicates = useMemo(() => {
    const name = form.product_name.trim().toLowerCase();
    if (name.length < 3) return [];
    return products
      .filter((p) => p.id !== editing?.id && p.product_name.trim().toLowerCase().includes(name))
      .slice(0, 3);
  }, [products, form.product_name, editing?.id]);

  // Derive the physical location from location_id. The current shop setup is
  // Building/Godown → Floor → Part. Older rows used `section` for Part A/B,
  // so keep a fallback for those records while treating `part` as canonical.
  const selectedLocation = locations.find((l) => l.id === form.location_id) || null;
  const formBuilding = selectedLocation?.building ?? form.location_building ?? "";
  const formFloor = selectedLocation?.floor ?? form.location_floor ?? "";
  const buildingOptions = useMemo(
    () => Array.from(new Set(locations.filter((l) => l.is_active).map((l) => l.building))),
    [locations],
  );
  const floorOptions = useMemo(
    () => Array.from(new Set(locations.filter((l) => l.is_active && l.building === formBuilding).map((l) => l.floor))),
    [locations, formBuilding],
  );
  const partOptions = useMemo(
    () => locations.filter((l) => l.is_active && l.building === formBuilding && l.floor === formFloor),
    [locations, formBuilding, formFloor],
  );

  const pickBuilding = (b: string) => {
    setForm({ ...form, location_building: b, location_floor: "", location_id: "", location_section: "" });
  };
  const pickFloor = (b: string, f: string) => {
    const rows = locations.filter((l) => l.is_active && l.building === b && l.floor === f);
    // Auto-select when a floor has only one physical location row.
    setForm({ ...form, location_building: b, location_floor: f, location_id: rows.length === 1 ? rows[0].id : "", location_section: "" });
  };
  const pickPart = (id: string) => setForm({ ...form, location_id: id });

  const [newSection, setNewSection] = useState("");
  const [addingSection, setAddingSection] = useState(false);
  const addInlineSection = async () => {
    const name = newSection.trim();
    if (!name || !formBuilding || !formFloor) {
      return toast({ title: "Pick Building & Floor first", variant: "destructive" });
    }
    setAddingSection(true);
    const { data, error } = await (supabase as any)
      .from("product_locations")
      .insert({
        building: formBuilding,
        floor: formFloor,
        section: null,
        part: name,
        display_order: (locations[locations.length - 1]?.display_order ?? 0) + 10,
      })
      .select("*")
      .single();
    setAddingSection(false);
    if (error || !data) return toast({ title: "Failed", description: error?.message, variant: "destructive" });
    setNewSection("");
    await loadLocations();
    setForm((f) => ({ ...f, location_id: (data as unknown as Location).id, location_section: "" }));
    toast({ title: "Part added" });
  };

  const openNew = () => {
    setEditing(null);
    setForm(emptyForm);
    setOrigPrices(null);
    setPriceEffectiveDate("");
    setOpen(true);
  };

  const openEdit = async (p: Product) => {
    setEditing(p);
    setOrigPrices({
      cost: p.cost_price != null ? Number(p.cost_price) : null,
      mrp: p.mrp != null ? Number(p.mrp) : null,
      selling: p.offer_price != null ? Number(p.offer_price) : null,
    });
    setPriceEffectiveDate(new Date().toISOString().slice(0, 10));
    const loc = locations.find((l) => l.id === p.location_id);
    setForm({
      product_name: p.product_name,
      product_code: p.product_code,
      description: p.description ?? "",
      cost_price: p.cost_price?.toString() ?? "",
      mrp: p.mrp.toString(),
      offer_price: p.offer_price?.toString() ?? "",
      available_colors: (p.available_colors ?? []).join(", "),
      material: p.material ?? "",
      dimensions: p.dimensions ?? "",
      stock_quantity: p.stock_quantity.toString(),
      reorder_level: (p.reorder_level ?? 5).toString(),
      is_featured: p.is_featured,
      is_published: p.is_published,
      main_category_id: p.main_category_id,
      sub_category_id: p.sub_category_id ?? "",
      location_id: p.location_id ?? "",
      location_building: loc?.building ?? "",
      location_floor: loc?.floor ?? "",
      location_section: loc?.section ?? "",
      stock_status: p.stock_status ?? "in_stock",
      images: p.product_images
        .sort((a, b) => a.display_order - b.display_order)
        .map((i) => ({ url: i.image_url, path: i.image_url })),
      variants: [],
      hsn_code: (p as any).hsn_code ?? "",
      gst_rate: (p as any).gst_rate?.toString() ?? "",
      primary_material: (p as any).primary_material ?? "",
      secondary_material: (p as any).secondary_material ?? "",
      dim_height: (p as any).dim_height?.toString() ?? "",
      dim_width: (p as any).dim_width?.toString() ?? "",
      dim_depth: (p as any).dim_depth?.toString() ?? "",
      color_finish: (p as any).color_finish ?? "",
      warranty_period: (p as any).warranty_period ?? "",
      delivery_condition: (p as any).delivery_condition ?? "",
      publish_immediately: false,
    });
    setOpen(true);
    // Load variants + their per-location stock breakdown for this product
    const { data: vData } = await supabase
      .from("product_variants")
      .select("id, color_name, color_hex, image_url, stock_quantity, display_order, product_variant_stock(id, location_id, quantity, floor_display_order)")
      .eq("product_id", p.id)
      .order("display_order");
    setForm((f) => ({
      ...f,
      variants: (vData ?? []).map((v: any) => ({
        id: v.id,
        color_name: v.color_name,
        color_hex: v.color_hex ?? "",
        image_url: v.image_url,
        stock_quantity: v.stock_quantity ?? 0,
        stocks: ((v.product_variant_stock ?? []) as any[])
          .sort((a, b) => (a.floor_display_order ?? 0) - (b.floor_display_order ?? 0))
          .map((s) => ({
            id: s.id,
            location_id: s.location_id,
            quantity: s.quantity ?? 0,
            floor_display_order: s.floor_display_order ?? 0,
          })),
      })),
    }));
  };

  const save = async () => {
    // Only Name + Item photo are mandatory. Everything else is optional and
    // auto-filled to satisfy DB NOT NULL constraints when left blank.
    if (!form.product_name.trim()) {
      toast({ title: "Product name is required", variant: "destructive" });
      return;
    }
    if (form.images.length === 0) {
      toast({ title: "At least one product photo is required", variant: "destructive" });
      return;
    }
    let mainCatId = form.main_category_id;
    if (!mainCatId) {
      mainCatId = mainCats[0]?.id ?? "";
      if (!mainCatId) {
        toast({ title: "Create a category first", description: "Add at least one main category in Categories.", variant: "destructive" });
        return;
      }
    }
    const autoCode =
      form.product_code.trim() ||
      `Auto-${Date.now().toString(36)}`;

    // Preflight against the live database, not only the locally loaded list.
    // This keeps duplicate prevention accurate even when another staff member
    // created a product after this page was opened.
    let duplicateQuery = supabase
      .from("products")
      .select("id, product_name, product_code")
      .ilike("product_code", autoCode)
      .is("deleted_at", null)
      .limit(1);
    if (editing?.id) duplicateQuery = duplicateQuery.neq("id", editing.id);
    const { data: duplicateRows, error: duplicateCheckError } = await duplicateQuery;
    if (duplicateCheckError) {
      toast({ title: "Could not verify product code", description: "Please try again. No product was saved.", variant: "destructive" });
      return;
    }
    if (duplicateRows && duplicateRows.length > 0) {
      const existing = duplicateRows[0] as { id: string; product_name: string; product_code: string };
      toast({
        title: "Product code already exists",
        description: `${existing.product_code} is already used by ${existing.product_name}. Open the existing product instead of creating a duplicate.`,
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    // Approval logic: new products go to pending_supervision unless admin approves immediately
    const isNew = !editing;
    const immediateApprove = isAdmin && form.publish_immediately;
    const payload: any = {
      product_name: titleCaseTrim(form.product_name),
      product_code: autoCode,
      description: form.description || null,
      mrp: form.mrp ? Number(form.mrp) : 0,
      offer_price: form.offer_price ? Number(form.offer_price) : null,
      available_colors: form.available_colors
        ? form.available_colors.split(",").map((s) => s.trim()).filter(Boolean)
        : [],
      material: form.material || null,
      dimensions: form.dimensions || null,
      stock_quantity: Number(form.stock_quantity || 0),
      reorder_level: Number(form.reorder_level || 5),
      is_featured: form.is_featured,
      is_published: isNew
        ? (immediateApprove ? true : false)
        : (editing && !editing.is_published && form.images.length > 0 && !!mainCatId && !!form.product_name.trim() && (form.mrp ? Number(form.mrp) : 0) > 0)
          ? true
          : form.is_published,
      main_category_id: mainCatId,
      sub_category_id: form.sub_category_id || null,
      location_id: form.location_id || null,
      stock_status: form.stock_status,
      // Structured fields
      hsn_code: form.hsn_code.trim() || null,
      gst_rate: form.gst_rate ? Number(form.gst_rate) : null,
      primary_material: form.primary_material.trim() || null,
      secondary_material: form.secondary_material.trim() || null,
      dim_height: form.dim_height ? Number(form.dim_height) : null,
      dim_width: form.dim_width ? Number(form.dim_width) : null,
      dim_depth: form.dim_depth ? Number(form.dim_depth) : null,
      color_finish: form.color_finish.trim() || null,
      warranty_period: form.warranty_period.trim() || null,
      delivery_condition: form.delivery_condition || null,
    };
    if (isNew) {
      payload.creation_method = "direct_creation";
      payload.submitted_by = (await supabase.auth.getUser()).data.user?.id ?? null;
      payload.review_status = immediateApprove ? "approved" : "pending_supervision";
      if (immediateApprove) {
        payload.reviewed_by = payload.submitted_by;
        payload.reviewed_at = new Date().toISOString();
      }
    } else if (isAdmin && payload.is_published) {
      // Admin publishing an existing/pending product should make it visible
      // in the public safe-search catalog immediately.
      payload.review_status = "approved";
      payload.reviewed_by = (await supabase.auth.getUser()).data.user?.id ?? null;
      payload.reviewed_at = new Date().toISOString();
    }
    if (isOfficeStaff) payload.cost_price = form.cost_price ? Number(form.cost_price) : null;
    // primary_image_url = first image URL
    if (form.images.length > 0) payload.primary_image_url = form.images[0].url;

    let productId = editing?.id;
    if (editing) {
      const { error } = await supabase.from("products").update(payload).eq("id", editing.id);
      if (error) { setSaving(false); return toast({ title: "Failed", description: error.message, variant: "destructive" }); }
    } else {
      const { data, error } = await supabase.from("products").insert(payload).select("id").single();
      if (error || !data) {
        setSaving(false);
        if ((error as any)?.code === "23505") {
          return toast({
            title: "Product code already exists",
            description: "Another product is already using this code. Nothing was overwritten. Search and open the existing product.",
            variant: "destructive",
          });
        }
        return toast({ title: "Failed", description: error?.message, variant: "destructive" });
      }
      productId = data.id;
    }

    // If editing and any price field changed, record a new effective-dated
    // history row via the RPC (it also re-syncs the live product prices).
    if (editing && productId && origPrices) {
      const newCost = form.cost_price ? Number(form.cost_price) : null;
      const newMrp = form.mrp ? Number(form.mrp) : 0;
      const newSelling = form.offer_price ? Number(form.offer_price) : null;
      const costChanged = isOfficeStaff && (origPrices.cost ?? null) !== newCost;
      const mrpChanged = (origPrices.mrp ?? 0) !== newMrp;
      const sellingChanged = (origPrices.selling ?? null) !== newSelling;
      if (costChanged || mrpChanged || sellingChanged) {
        const eff = priceEffectiveDate ? new Date(priceEffectiveDate).toISOString() : new Date().toISOString();
        const { error: rpcErr } = await supabase.rpc("apply_product_price_change", {
          _product_id: productId,
          _cost_price: isOfficeStaff ? newCost : null,
          _selling_price: newSelling,
          _mrp: newMrp,
          _effective_from: eff,
          _note: null,
        });
        if (rpcErr) {
          // Non-fatal — the live product row was already updated above.
          toast({ title: "Price saved, history log failed", description: rpcErr.message, variant: "destructive" });
        } else {
          setHistoryReloadKey((k) => k + 1);
          setOrigPrices({ cost: newCost, mrp: newMrp, selling: newSelling });
        }
      }
    }

    // Sync images: delete all then re-insert in order (simple approach)
    if (productId) {
      await supabase.from("product_images").delete().eq("product_id", productId);
      if (form.images.length > 0) {
        const rows = form.images.map((img, i) => ({
          product_id: productId!,
          image_url: img.url,
          display_order: i,
        }));
        await supabase.from("product_images").insert(rows);
      }
      // Sync variants: delete all (cascades to product_variant_stock) then
      // re-insert in order. Per-location stock rows are added in a 2nd pass
      // so we know each freshly-inserted variant id.
      await supabase.from("product_variants").delete().eq("product_id", productId);
      const validVariants = form.variants.filter((v) => v.color_name.trim());
      if (validVariants.length > 0) {
        // Total stock = sum of per-location rows (falls back to legacy field).
        const vRows = validVariants.map((v, i) => {
          const stocks = (v.stocks ?? []).filter((s) => s.location_id);
          const total = stocks.length > 0
            ? stocks.reduce((s, r) => s + (Number(r.quantity) || 0), 0)
            : Math.max(0, Number(v.stock_quantity) || 0);
          // For backward-compat, pin the variant to its first location so older
          // code paths that read `product_variants.location_id` still work.
          const primaryLoc = stocks[0]?.location_id ?? null;
          return {
            product_id: productId!,
            color_name: v.color_name.trim(),
            color_hex: v.color_hex || null,
            image_url: v.image_url,
            stock_quantity: total,
            display_order: (i + 1) * 10,
            location_id: primaryLoc,
            floor_display_order: Math.max(0, Number(stocks[0]?.floor_display_order) || 0),
          };
        });
        const { data: inserted, error: vErr } = await supabase
          .from("product_variants")
          .insert(vRows)
          .select("id, color_name, display_order");
        if (vErr) {
          setSaving(false);
          return toast({ title: "Failed to save colors", description: vErr.message, variant: "destructive" });
        }
        // Insert per-location stock rows. Match by display_order which we set
        // deterministically just above so ordering is reliable.
        const stockRows: { variant_id: string; location_id: string; quantity: number; floor_display_order: number }[] = [];
        validVariants.forEach((v, i) => {
          const variantRow = (inserted ?? []).find((r: any) => r.display_order === (i + 1) * 10);
          if (!variantRow) return;
          for (const s of v.stocks ?? []) {
            if (!s.location_id) continue;
            stockRows.push({
              variant_id: variantRow.id,
              location_id: s.location_id,
              quantity: Math.max(0, Number(s.quantity) || 0),
              floor_display_order: Math.max(0, Number(s.floor_display_order) || 0),
            });
          }
        });
        if (stockRows.length > 0) {
          await supabase.from("product_variant_stock").insert(stockRows);
        }
      }
    }

    setSaving(false);
    setOpen(false);
    toast({ title: editing ? "Product updated" : "Product created" });
    load();
  };

  const remove = async (p: Product) => {
    if (!confirm(`Move "${p.product_name}" to Trash? You can restore it for 30 days.`)) return;
    const { softDelete } = await import("@/lib/softDelete");
    const { error } = await softDelete("products", p.id);
    if (error) return toast({ title: "Failed", description: error.message, variant: "destructive" });
    setProducts((prev) => prev.filter((x) => x.id !== p.id));
    toast({ title: "Moved to Trash", description: "Restore from Admin → Trash within 30 days." });
    load();
  };

  type PdfScope =
    | { type: "all" }
    | { type: "main"; id: string }
    | { type: "sub"; id: string }
    | { type: "product"; id: string };

  const downloadProductsPdf = async (
    mode: "all" | "ready" | "none",
    scope: PdfScope = { type: "all" },
  ) => {
    setPdfBusy(true);
    try {
      // Filter by stock mode
      const pool = products.filter((p) => {
        if (p.deleted_at) return false;
        if (scope.type === "main" && p.main_category_id !== scope.id) return false;
        if (scope.type === "sub" && p.sub_category_id !== scope.id) return false;
        if (scope.type === "product" && p.id !== scope.id) return false;
        if (mode === "ready") return p.stock_status === "in_stock" && p.stock_quantity > 0;
        if (mode === "none") return p.stock_status === "out_of_stock" || p.stock_quantity <= 0;
        return true;
      });

      if (pool.length === 0) {
        toast({ title: "Nothing to download", description: "No products match this filter." });
        return;
      }

      // Group by Main Category → Sub-category, ordered by display_order
      const productToItem = (p: typeof pool[number]) => {
        const cover = [...(p.product_images ?? [])]
          .sort((a, b) => a.display_order - b.display_order)[0]?.image_url ?? null;
        return {
          product_name: p.product_name,
          product_code: p.product_code,
          mrp: Number(p.mrp),
          offer_price: p.offer_price != null ? Number(p.offer_price) : null,
          material: p.material ?? null,
          dimensions: p.dimensions ?? null,
          cover_image: cover,
          stock_quantity: Number(p.stock_quantity) || 0,
          stock_status: p.stock_status,
        };
      };

      const orderedMains = [...mainCats].sort(
        (a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name),
      );
      // Track unknown main category for any orphan products
      const sectionsBuilt = orderedMains
        .map((mc) => {
          const mainItems = pool.filter((p) => p.main_category_id === mc.id);
          if (mainItems.length === 0) return null;
          const mainSubs = subCats
            .filter((s) => s.main_category_id === mc.id)
            .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name));

          const subSections: { sub_name: string; sub_banner: string | null; items: ReturnType<typeof productToItem>[] }[] = [];
          for (const sc of mainSubs) {
            const subItems = mainItems
              .filter((p) => p.sub_category_id === sc.id)
              .sort((a, b) => a.product_name.localeCompare(b.product_name));
            if (subItems.length === 0) continue;
            subSections.push({
              sub_name: sc.name,
              sub_banner: sc.image_url ?? null,
              items: subItems.map(productToItem),
            });
          }
          // Products without a sub-category
          const orphanSubItems = mainItems
            .filter((p) => !p.sub_category_id || !mainSubs.some((s) => s.id === p.sub_category_id))
            .sort((a, b) => a.product_name.localeCompare(b.product_name));
          if (orphanSubItems.length > 0) {
            subSections.push({
              sub_name: "Other",
              sub_banner: null,
              items: orphanSubItems.map(productToItem),
            });
          }
          return {
            main_name: mc.name,
            main_banner: mc.image_url ?? null,
            subs: subSections,
          };
        })
        .filter(Boolean) as { main_name: string; main_banner: string | null; subs: { sub_name: string; sub_banner: string | null; items: ReturnType<typeof productToItem>[] }[] }[];

      // Products with an unknown main category
      const uncategorisedItems = pool
        .filter((p) => !orderedMains.some((m) => m.id === p.main_category_id))
        .sort((a, b) => a.product_name.localeCompare(b.product_name));
      if (uncategorisedItems.length > 0) {
        sectionsBuilt.push({
          main_name: "Uncategorised",
          main_banner: null,
          subs: [{ sub_name: "All", sub_banner: null, items: uncategorisedItems.map(productToItem) }],
        });
      }

      // Fetch homepage settings (brand details + about) for the cover page
      const { data: hp } = await supabase
        .from("homepage_settings")
        .select("brand_tagline, footer_about, contact_phone, contact_phone_secondary, contact_email, address_lines")
        .limit(1)
        .maybeSingle();

      const { lazyImport } = await import("@/lib/lazyImport");
      const [{ generateStructuredCatalogPdf }, { downloadBlob }, brand] = await Promise.all([
        lazyImport(() => import("@/lib/catalogPdf")),
        lazyImport(() => import("@/lib/downloadBlob")),
        import("@/lib/brand"),
      ]);

      const stockTitleMap = {
        all: "Complete Product Catalog",
        ready: "Ready Stock Catalog",
        none: "No-Stock Inventory Catalog",
      } as const;
      const stockFileMap = {
        all: "all",
        ready: "ready-stock",
        none: "no-stock",
      } as const;
      const slug = (s: string) =>
        s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
      let title: string = stockTitleMap[mode];
      let fileName: string = `hitech-products-${stockFileMap[mode]}.pdf`;
      if (scope.type === "main") {
        const mc = mainCats.find((m) => m.id === scope.id);
        const cname = mc?.name ?? "Category";
        title = `${cname} — ${stockTitleMap[mode]}`;
        fileName = `hitech-${slug(cname)}-${stockFileMap[mode]}.pdf`;
      } else if (scope.type === "sub") {
        const sc = subCats.find((s) => s.id === scope.id);
        const mc = sc ? mainCats.find((m) => m.id === sc.main_category_id) : undefined;
        const sname = sc?.name ?? "Sub-category";
        const mname = mc?.name ?? "";
        title = `${mname ? `${mname} › ` : ""}${sname} — ${stockTitleMap[mode]}`;
        fileName = `hitech-${mname ? `${slug(mname)}-` : ""}${slug(sname)}-${stockFileMap[mode]}.pdf`;
      } else if (scope.type === "product") {
        const prod = products.find((p) => p.id === scope.id);
        const pname = prod?.product_name ?? "Product";
        title = pname;
        fileName = `hitech-${slug(pname)}.pdf`;
      }

      const contactLines: string[] = [];
      if (hp?.contact_phone) contactLines.push(hp.contact_phone);
      if (hp?.contact_phone_secondary) contactLines.push(hp.contact_phone_secondary);
      if (hp?.contact_email) contactLines.push(hp.contact_email);
      if (Array.isArray(hp?.address_lines)) contactLines.push(...hp.address_lines.filter(Boolean));
      if (contactLines.length === 0) contactLines.push(brand.CONTACT_LINE);

      const blob = await generateStructuredCatalogPdf(
        sectionsBuilt,
        {
          title,
          brand_name: brand.BRAND_FULL_NAME,
          tagline: hp?.brand_tagline ?? brand.BRAND_TAGLINE,
          about: hp?.footer_about ?? null,
          contact_lines: contactLines,
        },
        brand.CONTACT_LINE,
      );
      downloadBlob(blob, fileName);
      toast({
        title: "PDF downloaded",
        description: `${pool.length} products across ${sectionsBuilt.length} main categor${sectionsBuilt.length === 1 ? "y" : "ies"}.`,
      });
    } catch (e) {
      console.error(e);
      toast({ title: "PDF generation failed", description: "Please try again.", variant: "destructive" });
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <AdminShell>
      {!authLoading && !isOfficeStaff && (
        <div className="rounded-xl border bg-card p-6 text-center">
          <h1 className="font-display text-xl">Staff only</h1>
          <p className="mt-2 text-sm text-muted-foreground">You don't have permission to view Products.</p>
        </div>
      )}
      {!authLoading && isOfficeStaff && (<>
      <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl">Products</h1>
          <p className="mt-1 text-sm text-muted-foreground sm:text-base">
            {/* Show the count of what is actually visible in the list so the
                header never disagrees with the rendered rows. When a search
                or low-stock filter is active, also show the total in brackets. */}
            {filtered.length} {filtered.length === 1 ? "item" : "items"}
            {hasActiveFilters && filtered.length !== products.length && (
              <span className="text-muted-foreground/70"> of {products.length}</span>
            )}
            {" "}in your catalog
            {lowStockCount > 0 && (
              <span className="ml-2 inline-flex items-center gap-1 text-destructive">
                · <AlertTriangle className="h-3.5 w-3.5" /> {lowStockCount} low stock
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setLocationsDialogOpen(true)} className="gap-1.5">
            <MapPin className="h-4 w-4" /> Locations
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="gap-1.5" disabled={pdfBusy}>
                {pdfBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                Catalog PDF
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>Stock filter</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={pdfStockFilter}
                onValueChange={(v) => setPdfStockFilter(v as "all" | "ready" | "none")}
              >
                <DropdownMenuRadioItem value="all">All products</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="ready">Ready stock only</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="none">No-stock inventory only</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Category</DropdownMenuLabel>
              <div className="px-2 pb-2" onClick={(e) => e.stopPropagation()}>
                <SearchableSelect
                  value={pdfMainCat}
                  onChange={(v) => { setPdfMainCat(v); setPdfSubCat("__all__"); }}
                  options={[{ value: "__all__", label: "All categories" }, ...mainCats.map((mc) => ({ value: mc.id, label: toTitleCase(mc.name) }))]}
                  placeholder="Choose category"
                />
              </div>
              {pdfMainCat !== "__all__" && (
                <>
                  <DropdownMenuLabel>Sub-category</DropdownMenuLabel>
                  <div className="px-2 pb-2" onClick={(e) => e.stopPropagation()}>
                    <SearchableSelect
                      value={pdfSubCat}
                      onChange={setPdfSubCat}
                      options={[
                        { value: "__all__", label: `All ${toTitleCase(mainCats.find((mc) => mc.id === pdfMainCat)?.name || "products")}` },
                        ...subCats.filter((sc) => sc.main_category_id === pdfMainCat).map((sc) => ({ value: sc.id, label: toTitleCase(sc.name) })),
                      ]}
                      placeholder="Choose sub-category"
                    />
                  </div>
                </>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Download</DropdownMenuLabel>
              <DropdownMenuItem
                onClick={() => downloadProductsPdf(
                  pdfStockFilter,
                  pdfSubCat !== "__all__"
                    ? { type: "sub", id: pdfSubCat }
                    : pdfMainCat !== "__all__"
                      ? { type: "main", id: pdfMainCat }
                      : { type: "all" },
                )}
              >
                {pdfSubCat !== "__all__"
                  ? `Download ${toTitleCase(subCats.find((sc) => sc.id === pdfSubCat)?.name || "sub-category")} PDF`
                  : pdfMainCat !== "__all__"
                    ? `Download all ${toTitleCase(mainCats.find((mc) => mc.id === pdfMainCat)?.name || "category")} PDF`
                    : "Download entire catalog PDF"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" onClick={() => setPinDialogOpen(true)} className="gap-1.5">
            <KeyRound className="h-4 w-4" /> Catalog PIN
          </Button>
          <Button asChild variant="outline" className="gap-1.5">
            <Link to="/admin/products/bulk"><Upload className="h-4 w-4" /> Bulk create</Link>
          </Button>
          <Button onClick={openNew} className="w-full sm:w-auto"><Plus className="mr-1 h-4 w-4" /> Add product</Button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search product name, code, model/material, color…" className="pl-9" />
        </div>
        <div className="w-44">
          <SearchableSelect
            value={filterProductName}
            onChange={(v) => setFilterProductName(v)}
            options={[{ value: "__all__", label: "All product names" }, ...allProductNames.map((n) => ({ value: n, label: n }))]}
            placeholder="Product name"
          />
        </div>
        <div className="w-40">
          <SearchableSelect
            value={filterProductCode}
            onChange={(v) => setFilterProductCode(v)}
            options={[{ value: "__all__", label: "All product codes" }, ...allProductCodes.map((c) => ({ value: c, label: c }))]}
            placeholder="Product code"
          />
        </div>
        <Button
          type="button"
          variant={showLowStockOnly ? "default" : "outline"}
          size="sm"
          onClick={() => setShowLowStockOnly((v) => !v)}
          className="gap-1.5"
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          Low stock {lowStockCount > 0 && `(${lowStockCount})`}
        </Button>
        <Button
          type="button"
          variant={showDraftsOnly ? "default" : "outline"}
          size="sm"
          onClick={() => setShowDraftsOnly((v) => !v)}
          className="gap-1.5"
        >
          <EyeOff className="h-3.5 w-3.5" />
          Drafts {draftCount > 0 && `(${draftCount})`}
        </Button>
      </div>

      {/* Needs details: tap a gap to list the products missing it, then open and fill. */}
      <div className="mb-4 rounded-lg border border-amber-300/60 bg-amber-50/60 p-3 dark:bg-amber-950/20">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">Needs details · വിവരം കുറവുള്ളവ</p>
          <p className="text-xs text-muted-foreground">Tap one to list those products, then open each and fill it in. Nothing is hidden or removed.</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(GAP_LABEL) as Gap[]).map((g) => (
            <Button
              key={g}
              type="button"
              size="sm"
              variant={filterGap === g ? "default" : "outline"}
              onClick={() => setFilterGap((cur) => (cur === g ? "__all__" : g))}
              className={filterGap === g ? "h-8 gap-1 text-xs" : "h-8 gap-1 bg-background text-xs"}
              disabled={gapCounts[g] === 0 && filterGap !== g}
            >
              {GAP_LABEL[g]}
              <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-foreground">{gapCounts[g]}</span>
            </Button>
          ))}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="w-40">
          <SearchableSelect
            value={filterMainCat}
            onChange={(v) => { setFilterMainCat(v); setFilterSubCat("__all__"); }}
            options={[{ value: "__all__", label: "All main categories" }, ...mainCats.map((c) => ({ value: c.id, label: toTitleCase(c.name) }))]}
            placeholder="Main category"
          />
        </div>
        <div className="w-40">
          <SearchableSelect
            value={filterSubCat}
            onChange={(v) => setFilterSubCat(v)}
            options={[{ value: "__all__", label: "All sub-categories" }, ...subCatsForFilter.map((s) => ({ value: s.id, label: toTitleCase(s.name) }))]}
            placeholder="Sub-category"
            disabled={filterMainCat === "__all__" && subCatsForFilter.length === 0}
          />
        </div>
        <div className="w-40">
          <SearchableSelect
            value={filterBuilding}
            onChange={(v) => { setFilterBuilding(v); setFilterFloor("__all__"); setFilterLocId("__all__"); }}
            options={[{ value: "__all__", label: "All shops" }, { value: "__none__", label: `No location (${products.filter((p) => !locations.some((x) => x.id === p.location_id)).length})` }, ...fBuildings.map((b) => ({ value: b, label: b }))]}
            placeholder="Shop"
          />
        </div>
        <div className="w-36">
          <SearchableSelect
            value={filterFloor}
            onChange={(v) => { setFilterFloor(v); setFilterLocId("__all__"); }}
            options={[{ value: "__all__", label: "All floors" }, ...fFloors.map((f) => ({ value: f, label: f }))]}
            placeholder="Floor"
          />
        </div>
        <div className="w-40">
          <SearchableSelect
            value={filterLocId}
            onChange={(v) => setFilterLocId(v)}
            options={[{ value: "__all__", label: "All parts" }, ...fParts.map((l) => ({ value: l.id, label: [filterFloor === "__all__" ? l.floor : null, l.part || l.section || "Main"].filter(Boolean).join(" · ") }))]}
            placeholder="Part"
          />
        </div>
        <div className="w-36">
          <SearchableSelect
            value={filterColor}
            onChange={(v) => setFilterColor(v)}
            options={[{ value: "__all__", label: "All colors" }, ...allColors.map((c) => ({ value: c, label: c }))]}
            placeholder="Color"
          />
        </div>
        <Input
          type="number"
          min={0}
          value={filterPriceMin}
          onChange={(e) => setFilterPriceMin(e.target.value)}
          placeholder="Min price ₹"
          className="w-28"
        />
        <Input
          type="number"
          min={0}
          value={filterPriceMax}
          onChange={(e) => setFilterPriceMax(e.target.value)}
          placeholder="Max price ₹"
          className="w-28"
        />
        {hasActiveFilters && (
          <Button type="button" variant="ghost" size="sm" onClick={clearAllFilters} className="gap-1.5">
            <X className="h-3.5 w-3.5" /> Clear filters
          </Button>
        )}
        <div className="ml-auto inline-flex rounded-md border bg-background p-0.5">
          <Button
            type="button"
            size="sm"
            variant={viewMode === "list" ? "default" : "ghost"}
            onClick={() => setViewMode("list")}
            className="h-8 gap-1.5 px-2"
            title="List view"
          >
            <ListIcon className="h-3.5 w-3.5" /> List
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === "grid" ? "default" : "ghost"}
            onClick={() => setViewMode("grid")}
            className="h-8 gap-1.5 px-2"
            title="Grid view"
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Grid
          </Button>
          <Button
            type="button"
            size="sm"
            variant={viewMode === "stock" ? "default" : "ghost"}
            onClick={() => setViewMode("stock")}
            className="h-8 gap-1.5 px-2"
            title="Closing stock by category"
          >
            <Package className="h-3.5 w-3.5" /> Stock
          </Button>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-primary/5 px-4 py-3">
          <p className="text-sm font-medium">
            <Tag className="mr-1.5 inline h-4 w-4 text-primary" />
            {selected.size} selected for label printing
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={clearSelection}>
              <X className="mr-1 h-3.5 w-3.5" /> Clear
            </Button>
            <Button size="sm" onClick={() => setLabelDialogOpen(true)}>
              <Printer className="mr-1.5 h-3.5 w-3.5" /> Print labels
            </Button>
          </div>
        </div>
      )}

      {viewMode === "stock" ? (
        <Card>
          <CardContent className="p-2 sm:p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-2 py-3 sm:px-5">
              <div>
                <p className="font-display text-base sm:text-lg">Closing Stock by Category</p>
                <p className="text-xs text-muted-foreground">Valuation uses cost price (fallback: offer / MRP).</p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-right">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Total Qty</p>
                  <p className="font-display text-lg sm:text-xl">{stockTotals.qty}</p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Total Value</p>
                  <p className="font-display text-lg text-primary sm:text-xl">{formatINR(stockTotals.amount)}</p>
                </div>
                <div className="inline-flex rounded-md border bg-background p-0.5">
                  <Button type="button" size="sm" variant={stockItemView === "grid" ? "default" : "ghost"} onClick={() => setStockItemView("grid")} className="h-7 gap-1 px-2 text-xs"><LayoutGrid className="h-3 w-3" /></Button>
                  <Button type="button" size="sm" variant={stockItemView === "list" ? "default" : "ghost"} onClick={() => setStockItemView("list")} className="h-7 gap-1 px-2 text-xs"><ListIcon className="h-3 w-3" /></Button>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b px-2 py-2 sm:px-5 sm:py-2">
              <Button type="button" size="sm" variant={stockFilter === "all" ? "default" : "ghost"} onClick={() => setStockFilter("all")} className="h-7 text-xs">
                All
              </Button>
              <Button type="button" size="sm" variant={stockFilter === "with_stock" ? "default" : "ghost"} onClick={() => setStockFilter("with_stock")} className="h-7 text-xs">
                With stock
              </Button>
              <Button type="button" size="sm" variant={stockFilter === "without_stock" ? "default" : "ghost"} onClick={() => setStockFilter("without_stock")} className="h-7 text-xs">
                Without stock or total items
              </Button>
            </div>
            {stockByCategory.length === 0 ? (
              <div className="p-12 text-center text-muted-foreground">No stock data yet.</div>
            ) : (
              <ul className="divide-y divide-border">
                {stockByCategory.map((g) => {
                  const open = expandedCats.has(g.id);
                  return (
                    <li key={g.id}>
                      <button
                        type="button"
                        onClick={() => toggleCat(g.id)}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/40 sm:px-5"
                      >
                        {open ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{toTitleCase(g.name)}</p>
                          <p className="text-xs text-muted-foreground">{g.items.length} {g.items.length === 1 ? "product" : "products"}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-xs text-muted-foreground">Qty</p>
                          <p className="font-display text-base">{g.qty}</p>
                        </div>
                        <div className="w-28 text-right sm:w-36">
                          <p className="text-xs text-muted-foreground">Value</p>
                          <p className="font-display text-base text-primary">{formatINR(g.amount)}</p>
                        </div>
                      </button>
                      {open && (
                        <div className="border-t bg-muted/20 px-3 py-3 sm:px-5 sm:py-4">
                          {g.items.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No items.</p>
                          ) : stockItemView === "grid" ? (
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                              {g.items.map((p) => {
                                const cover = p.product_images.sort((a, b) => a.display_order - b.display_order)[0]?.image_url;
                                const unit = Number(p.cost_price ?? p.offer_price ?? p.mrp ?? 0);
                                const isLow = p.stock_quantity <= (p.reorder_level ?? 5);
                                return (
                                  <button
                                    type="button"
                                    key={p.id}
                                    onClick={() => openEdit(p)}
                                    className="group flex flex-col overflow-hidden rounded-xl border bg-card text-left transition-shadow hover:shadow-md"
                                  >
                                    <div className="relative aspect-square bg-muted">
                                      {cover ? (
                                        <img src={thumb(cover, 420)} alt={p.product_name} loading="lazy" decoding="async" className="h-full w-full object-contain p-2" />
                                      ) : (
                                        <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">No image</div>
                                      )}
                                      {isLow && (
                                        <Badge variant="destructive" className="absolute right-2 top-2 gap-0.5 text-[10px]">
                                          <AlertTriangle className="h-2.5 w-2.5" />
                                          {p.stock_quantity === 0 ? "Out" : "Low"}
                                        </Badge>
                                      )}
                                    </div>
                                    <div className="flex flex-1 flex-col gap-0.5 p-3">
                                      <p className="line-clamp-2 text-sm font-medium leading-snug">{toTitleCase(p.product_name)}</p>
                                      <p className="truncate text-[11px] text-muted-foreground">Code · {p.product_code}</p>
                                      <span className="mt-1 inline-flex w-fit items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium text-primary"><Pencil className="h-3 w-3" /> Edit</span>
                                      <div className="mt-1 flex items-end justify-between gap-2">
                                        <div>
                                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Qty</p>
                                          <p className="font-display text-base">{p.stock_quantity}</p>
                                        </div>
                                        <div className="text-right">
                                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Value</p>
                                          <p className="font-display text-sm text-primary">{formatINR(unit * (p.stock_quantity || 0))}</p>
                                        </div>
                                      </div>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <ul className="divide-y divide-border rounded-lg border bg-card">
                              {g.items.map((p) => {
                                const cover = p.product_images.sort((a, b) => a.display_order - b.display_order)[0]?.image_url;
                                const unit = Number(p.cost_price ?? p.offer_price ?? p.mrp ?? 0);
                                const isLow = p.stock_quantity <= (p.reorder_level ?? 5);
                                return (
                                  <li key={p.id}>
                                    <button
                                      type="button"
                                      onClick={() => openEdit(p)}
                                      className="flex w-full items-center gap-3 p-3 text-left hover:bg-accent/40"
                                    >
                                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md bg-muted">
                                        {cover ? <img src={thumb(cover, 160)} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain p-1" /> : null}
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-medium">{toTitleCase(p.product_name)}</p>
                                        <p className="truncate text-[11px] text-muted-foreground">Code · {p.product_code}</p>
                                      </div>
                                      {isLow && (
                                        <Badge variant="destructive" className="shrink-0 gap-0.5 text-[10px]">
                                          <AlertTriangle className="h-2.5 w-2.5" />
                                          {p.stock_quantity === 0 ? "Out" : "Low"}
                                        </Badge>
                                      )}
                                      <div className="w-14 shrink-0 text-right">
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Qty</p>
                                        <p className="font-display text-sm">{p.stock_quantity}</p>
                                      </div>
                                      <div className="w-24 shrink-0 text-right sm:w-32">
                                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Value</p>
                                        <p className="font-display text-sm text-primary">{formatINR(unit * (p.stock_quantity || 0))}</p>
                                      </div>
                                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-primary" title="Edit"><Pencil className="h-4 w-4" /></span>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : viewMode === "list" ? (
      <Card>
        <CardContent className="p-0">
          <ul className="divide-y divide-border">
            {filtered.length === 0 && (
              <li className="p-12 text-center text-muted-foreground">No products yet. Click "Add product" to begin.</li>
            )}
            {visible.map((p) => {
              const cover = p.product_images.sort((a, b) => a.display_order - b.display_order)[0]?.image_url;
              const isSelected = selected.has(p.id);
              const isLow = p.stock_quantity <= (p.reorder_level ?? 5);
              return (
                <li key={p.id} className={`flex items-center gap-3 p-3 sm:gap-4 sm:p-4 ${isSelected ? "bg-primary/5" : ""}`}>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(p.id)}
                    aria-label={`Select ${p.product_name} for label printing`}
                    className="h-4 w-4 shrink-0 cursor-pointer accent-primary"
                  />
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted sm:h-16 sm:w-16">
                    {cover ? <img src={thumb(cover, 160)} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain p-1" /> : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="min-w-0 truncate font-medium">{toTitleCase(p.product_name)}</p>
                      {p.is_featured && <Badge className="bg-accent text-accent-foreground shrink-0 text-[10px]">Featured</Badge>}
                      {!p.is_published && <Badge variant="secondary" className="shrink-0 text-[10px]">Hidden</Badge>}
                      {isLow && (
                        <Badge variant="destructive" className="shrink-0 gap-0.5 text-[10px]">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          {p.stock_quantity === 0 ? "Out" : "Low"}
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">Code · {p.product_code}</p>
                    <p className="truncate text-sm">
                      <span className="font-semibold text-primary">{formatINR(p.offer_price ?? p.mrp)}</span>
                      {" · "}
                      <button
                        type="button"
                        onClick={() => openStock(p, "in")}
                        className={`underline-offset-2 hover:underline ${isLow ? "text-destructive font-semibold" : "text-foreground/70"}`}
                        title="Manage stock"
                      >
                        On {p.stock_quantity} · Res {reservedOf(p.id)} · Avail {availableOf(p.id, p.stock_quantity)}
                      </button>
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => openStock(p, "in")} title="Manage inventory">
                      <Boxes className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9"
                      onClick={() => downloadProductsPdf("all", { type: "product", id: p.id })}
                      disabled={pdfBusy}
                      title="Download this product as PDF"
                    >
                      <FileDown className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-9 w-9"
                      onClick={() => setQrTarget({ productId: p.id, productName: p.product_name, productCode: p.product_code })}
                      title="Generate QR"
                    >
                      <QrCode className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => openEdit(p)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    {isOfficeStaff && (
                      <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => remove(p)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {visible.length < filtered.length && (
            <div ref={loadMoreRef} className="p-4 text-center text-xs text-muted-foreground">
              Showing {visible.length} of {filtered.length} — loading more…
            </div>
          )}
        </CardContent>
      </Card>
      ) : (
        <div>
          {filtered.length === 0 ? (
            <div className="rounded-xl border bg-card p-12 text-center text-muted-foreground">
              No products yet. Click "Add product" to begin.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
              {visible.map((p) => {
                const cover = p.product_images.sort((a, b) => a.display_order - b.display_order)[0]?.image_url;
                const isSelected = selected.has(p.id);
                const isLow = p.stock_quantity <= (p.reorder_level ?? 5);
                return (
                  <div
                    key={p.id}
                    className={`group flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md ${isSelected ? "ring-2 ring-primary" : ""}`}
                  >
                    <div
                      className="relative aspect-square cursor-pointer bg-muted"
                      onDoubleClick={() => openEdit(p)}
                      title="Double-click photo to edit product"
                    >
                      {cover ? (
                        <img src={thumb(cover, 420)} alt={p.product_name} loading="lazy" decoding="async" className="h-full w-full object-contain p-2" draggable={false} />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">No image</div>
                      )}
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelect(p.id)}
                        aria-label={`Select ${p.product_name} for label printing`}
                        className="absolute left-2 top-2 h-4 w-4 cursor-pointer accent-primary"
                      />
                      <div className="absolute right-2 top-2 flex flex-col items-end gap-1">
                        {p.is_featured && <Badge className="bg-accent text-accent-foreground text-[10px]">Featured</Badge>}
                        {!p.is_published && <Badge variant="secondary" className="text-[10px]">Hidden</Badge>}
                        {isLow && (
                          <Badge variant="destructive" className="gap-0.5 text-[10px]">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            {p.stock_quantity === 0 ? "Out" : "Low"}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-1 flex-col gap-1.5 p-3">
                      <p className="line-clamp-2 text-sm font-semibold leading-snug" title={toTitleCase(p.product_name)}>
                        {toTitleCase(p.product_name)}
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[11px] text-muted-foreground">Code · {p.product_code}</p>
                        <span className="shrink-0 text-sm font-bold text-primary">{formatINR(p.offer_price ?? p.mrp)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openStock(p, "history")}
                        className={`mt-1 grid grid-cols-3 rounded-xl border bg-muted/35 px-2 py-2 text-center transition hover:bg-muted/60 ${isLow ? "border-destructive/30" : ""}`}
                        title="View stock history"
                      >
                        <span><b className="block text-sm">{p.stock_quantity}</b><small className="text-[9px] uppercase tracking-wide text-muted-foreground">Stock</small></span>
                        <span className="border-x"><b className="block text-sm">{reservedOf(p.id)}</b><small className="text-[9px] uppercase tracking-wide text-muted-foreground">Reserved</small></span>
                        <span><b className={`block text-sm ${isLow ? "text-destructive" : "text-primary"}`}>{availableOf(p.id, p.stock_quantity)}</b><small className="text-[9px] uppercase tracking-wide text-muted-foreground">Available</small></span>
                      </button>
                    </div>
                    <div className="border-t bg-muted/15 p-2">
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => openStock(p, "in")} className="flex h-9 items-center justify-center gap-1.5 rounded-lg bg-primary px-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90" title="Stock In">
                          <ArrowDownToLine className="h-3.5 w-3.5" /><span>Stock In</span>
                        </button>
                        <button type="button" onClick={() => openStock(p, "out")} className="flex h-9 items-center justify-center gap-1.5 rounded-lg border bg-background px-2 text-xs font-semibold shadow-sm transition hover:bg-accent" title="Stock Out">
                          <ArrowUpFromLine className="h-3.5 w-3.5" /><span>Stock Out</span>
                        </button>
                      </div>
                      <div className="mt-2 flex items-center justify-center gap-1">
                        <Button type="button" size="sm" variant="ghost" className="h-8 flex-1 gap-1 px-1 text-[11px]" onClick={() => downloadProductsPdf("all", { type: "product", id: p.id })} disabled={pdfBusy} title="Download product PDF">
                          <FileDown className="h-3.5 w-3.5" /> PDF
                        </Button>
                        <Button type="button" size="sm" variant="ghost" className="h-8 flex-1 gap-1 px-1 text-[11px]" onClick={() => setQrTarget({ productId: p.id, productName: p.product_name, productCode: p.product_code })} title="Generate QR code">
                          <QrCode className="h-3.5 w-3.5" /> QR
                        </Button>
                        <Button type="button" size="sm" variant="ghost" className="h-8 flex-1 gap-1 px-1 text-[11px]" onClick={() => openEdit(p)} title="Edit product">
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        {isOfficeStaff && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0" title="More actions"><MoreHorizontal className="h-4 w-4" /></Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => openStock(p, "history")}><Boxes className="mr-2 h-4 w-4" />Stock history</DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => remove(p)} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" />Delete product</DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {visible.length < filtered.length && (
            <div ref={loadMoreRef} className="p-4 text-center text-xs text-muted-foreground">
              Showing {visible.length} of {filtered.length} — loading more…
            </div>
          )}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-full flex-col gap-0 rounded-none p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-lg">
          <DialogHeader className="shrink-0 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
            <DialogTitle className="font-display text-xl sm:text-2xl">
              {editing ? "Edit product" : "New product"}
            </DialogTitle>
          </DialogHeader>

          <div
            className="grid flex-1 gap-4 overflow-y-auto px-4 py-4 sm:grid-cols-2 sm:px-6"
            onFocusCapture={scrollFocusedIntoView}
          >
            {/* ── 1. Images ───────────────────────────────────────────── */}
            <div className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-1">Images</div>
            <Field label="Images *" wide>
              <ImageUploader value={form.images} onChange={(images) => setForm({ ...form, images })} />
            </Field>

            {/* ── 2. Identity ─────────────────────────────────────────── */}
            <div className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-2">Identity</div>
            <Field label="Product name *">
              <AutoSuggestInput
                value={form.product_name}
                onChange={(v) => setForm({ ...form, product_name: v })}
                onBlur={() => setForm((prev) => ({ ...prev, product_name: toTitleCase(prev.product_name) }))}
                placeholder="Start typing to search existing products…"
                fetchSuggestions={(q) => {
                  const qq = q.toLowerCase();
                  return products
                    .filter((p) => p.id !== editing?.id)
                    .filter(
                      (p) =>
                        p.product_name.toLowerCase().includes(qq) ||
                        p.product_code.toLowerCase().includes(qq),
                    )
                    .map<Suggestion<Product>>((p) => ({
                      label: p.product_name,
                      sub: `${p.product_code} · ${formatINR(p.offer_price ?? p.mrp)}`,
                      image: p.product_images.sort((a, b) => a.display_order - b.display_order)[0]?.image_url,
                      data: p,
                    }));
                }}
                onPick={(s) => {
                  const p = s.data as Product;
                  if (!p) return;
                  setForm((prev) => ({
                    ...prev,
                    product_name: p.product_name,
                    product_code: p.product_code,
                    main_category_id: p.main_category_id,
                    sub_category_id: p.sub_category_id ?? "",
                    mrp: prev.mrp || p.mrp.toString(),
                    offer_price: prev.offer_price || (p.offer_price?.toString() ?? ""),
                    material: prev.material || (p.material ?? ""),
                    dimensions: prev.dimensions || (p.dimensions ?? ""),
                  }));
                }}
              />
            </Field>
            <Field label="Product code">
              <div className="space-y-2">
                <Input
                  value={form.product_code}
                  onChange={(e) => setForm({ ...form, product_code: e.target.value })}
                  onBlur={(e) => setForm((prev) => ({ ...prev, product_code: e.target.value.trim() }))}
                  placeholder="e.g. HS-234"
                  className={`tracking-wide ${duplicateCodeProduct ? "border-destructive focus-visible:ring-destructive" : ""}`}
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                />
                {duplicateCodeProduct && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3">
                    <p className="text-sm font-semibold text-destructive">This product code already exists</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {duplicateCodeProduct.product_code} · {duplicateCodeProduct.product_name}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      onClick={() => { setOpen(false); void openEdit(duplicateCodeProduct); }}
                    >
                      Open existing product
                    </Button>
                  </div>
                )}
              </div>
            </Field>
            {!editing && possibleNameDuplicates.length > 0 && (
              <div className="sm:col-span-2 rounded-md border border-amber-300 bg-amber-50 p-3">
                <p className="text-sm font-medium text-amber-900">Possible existing product</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {possibleNameDuplicates.map((p) => (
                    <Button
                      key={p.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => { setOpen(false); void openEdit(p); }}
                    >
                      {p.product_name} · {p.product_code}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <Field label="Main category">
              <SearchableSelect
                value={form.main_category_id}
                onChange={(v) => setForm({ ...form, main_category_id: v, sub_category_id: "" })}
                options={mainCats.map((c) => ({ value: c.id, label: toTitleCase(c.name) }))}
                placeholder="Choose…"
              />
            </Field>
            <Field label="Sub-category">
              <SearchableSelect
                value={form.sub_category_id || "__none"}
                onChange={(v) => setForm({ ...form, sub_category_id: v === "__none" ? "" : v })}
                options={[{ value: "__none", label: "— None —" }, ...subsForForm.map((s) => ({ value: s.id, label: toTitleCase(s.name) }))]}
                placeholder="Optional"
                disabled={!form.main_category_id}
              />
            </Field>
            <Field label="Description" wide>
              <Textarea rows={4} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>

            {/* ── 3. Location ─────────────────────────────────────────── */}
            <div className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-2">Location</div>
            <Field label="Building" >
              <SearchableSelect
                value={formBuilding || "__none"}
                onChange={(v) => v === "__none" ? setForm({ ...form, location_id: "", location_building: "", location_floor: "", location_section: "" }) : pickBuilding(v)}
                options={[{ value: "__none", label: "— Not assigned —" }, ...buildingOptions.map((b) => ({ value: b, label: b }))]}
                placeholder="Choose building…"
              />
            </Field>
            <Field label="Floor">
              <SearchableSelect
                value={formFloor || ""}
                onChange={(v) => v && pickFloor(formBuilding, v)}
                options={floorOptions.map((f) => ({ value: f, label: f }))}
                placeholder={formBuilding ? "Choose floor…" : "Pick a building first"}
                disabled={!formBuilding}
              />
            </Field>
            <Field label="Part" wide>
              <div className="space-y-2">
                <SearchableSelect
                  value={form.location_id || ""}
                  onChange={(v) => v && pickPart(v)}
                  options={partOptions.map((l) => ({
                    value: l.id,
                    label: l.part || l.section || "General / no part",
                  }))}
                  placeholder={formFloor ? "Choose Part A / Part B…" : "Pick a floor first"}
                  disabled={!formFloor}
                />
                {formBuilding && formFloor && (
                  <div className="flex gap-2">
                    <Input
                      value={newSection}
                      onChange={(e) => setNewSection(e.target.value)}
                      placeholder="+ Add new part (e.g. Part A)"
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addInlineSection(); } }}
                    />
                    <Button type="button" variant="outline" onClick={addInlineSection} disabled={addingSection || !newSection.trim()}>
                      {addingSection ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    </Button>
                  </div>
                )}
              </div>
            </Field>

            {/* ── 4. Pricing & tax ────────────────────────────────────── */}
            <div className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-2">Pricing &amp; tax</div>
            <Field label="MRP (₹)">
              <Input type="number" min={0} value={form.mrp} onChange={(e) => setForm({ ...form, mrp: e.target.value })} />
            </Field>
            <Field label="Offer price (₹)">
              <Input type="number" min={0} value={form.offer_price} onChange={(e) => setForm({ ...form, offer_price: e.target.value })} />
            </Field>
            {isOfficeStaff && (
              <Field label="Cost price (₹) — staff only">
                <Input type="number" min={0} value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: e.target.value })} />
              </Field>
            )}
            {editing && (
              <Field label="Price effective from">
                <Input
                  type="date"
                  value={priceEffectiveDate}
                  onChange={(e) => setPriceEffectiveDate(e.target.value)}
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Used only when MRP / Selling / Cost is changed. Catalog always shows the current price.
                </p>
              </Field>
            )}
            {isOfficeStaff && (
              <Field label="HSN code">
                <Input value={form.hsn_code} onChange={(e) => setForm({ ...form, hsn_code: e.target.value })} placeholder="e.g. 94036000" />
              </Field>
            )}
            {isOfficeStaff && (
              <Field label="GST rate (%)">
                <Input type="number" min={0} max={100} value={form.gst_rate} onChange={(e) => setForm({ ...form, gst_rate: e.target.value })} placeholder="e.g. 12" />
              </Field>
            )}

            {/* ── 5. Stock ────────────────────────────────────────────── */}
            <div className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-2">Stock</div>
            <Field label="Stock quantity">
              <Input type="number" min={0} value={form.stock_quantity} onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })} />
            </Field>
            <Field label="Stock status">
              <Select value={form.stock_status} onValueChange={(v: "in_stock" | "out_of_stock") => setForm({ ...form, stock_status: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="in_stock">In Stock — available for sale</SelectItem>
                  <SelectItem value="out_of_stock">Out of Stock — keep as showcase</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field label="Reorder level (low-stock alert)">
              <Input type="number" min={0} value={form.reorder_level} onChange={(e) => setForm({ ...form, reorder_level: e.target.value })} />
            </Field>

            {/* ── 6. Physical details ─────────────────────────────────── */}
            <div className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-2">Physical details</div>
            <Field label="Primary material">
              <Select value={form.primary_material || "__none"} onValueChange={(v) => setForm({ ...form, primary_material: v === "__none" ? "" : v })}>
                <SelectTrigger><SelectValue placeholder="Select material…" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">— None —</SelectItem>
                  {["Teak", "Mahogany", "Sheesham", "Engineered Wood", "Metal", "Plastic", "Fabric", "Leather", "Glass", "Bamboo", "Rattan"].map((m) => (
                    <SelectItem key={m} value={m}>{m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Secondary material">
              <Input value={form.secondary_material} onChange={(e) => setForm({ ...form, secondary_material: e.target.value })} placeholder="e.g. Fabric, Steel" />
            </Field>
            <Field label="Material (free text)">
              <Input value={form.material} onChange={(e) => setForm({ ...form, material: e.target.value })} placeholder="e.g. Solid wood, fabric" />
            </Field>
            <Field label="Color / finish">
              <Input value={form.color_finish} onChange={(e) => setForm({ ...form, color_finish: e.target.value })} placeholder="e.g. Walnut, Matte Black" />
            </Field>
            <Field label="Dimensions (free text)">
              <Input value={form.dimensions} onChange={(e) => setForm({ ...form, dimensions: e.target.value })} placeholder='e.g. 84" x 36" x 32"' />
            </Field>
            <Field label="Height (inches)">
              <Input type="number" min={0} step={0.1} value={form.dim_height} onChange={(e) => setForm({ ...form, dim_height: e.target.value })} placeholder="e.g. 36" />
            </Field>
            <Field label="Width (inches)">
              <Input type="number" min={0} step={0.1} value={form.dim_width} onChange={(e) => setForm({ ...form, dim_width: e.target.value })} placeholder="e.g. 72" />
            </Field>
            <Field label="Depth (inches)">
              <Input type="number" min={0} step={0.1} value={form.dim_depth} onChange={(e) => setForm({ ...form, dim_depth: e.target.value })} placeholder="e.g. 30" />
            </Field>
            <Field label="Warranty period">
              <Input value={form.warranty_period} onChange={(e) => setForm({ ...form, warranty_period: e.target.value })} placeholder="e.g. 1 year, 6 months" />
            </Field>
            <Field label="Delivery condition">
              <Select value={form.delivery_condition || "__none"} onValueChange={(v) => setForm({ ...form, delivery_condition: v === "__none" ? "" : v })}>
                <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">— Not specified —</SelectItem>
                  <SelectItem value="pre_assembled">Pre-assembled</SelectItem>
                  <SelectItem value="assembly_required">Assembly Required</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            {/* ── 7. Variants ─────────────────────────────────────────── */}
            <div className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-2">Color variants</div>
            <Field label="Color variants & per-color stock" wide>
              <ProductVariantsEditor
                variants={form.variants}
                onChange={(variants) => setForm({ ...form, variants })}
                locations={locations.filter((l) => l.is_active).map((l) => ({ id: l.id, building: l.building, floor: l.floor, section: l.section }))}
                defaultLocationId={form.location_id || null}
              />
              <p className="mt-2 text-[11px] text-muted-foreground">
                Tip: each color shows as a swatch in the catalog. Click a swatch to switch the photo. Set a per-color location to track which floor that color is physically displayed on.
              </p>
            </Field>

            {/* ── 8. Visibility ───────────────────────────────────────── */}
            <div className="sm:col-span-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground pt-2">Visibility</div>
            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-medium">Featured on homepage</p>
                <p className="text-xs text-muted-foreground">Shown in the "Hand-picked" section.</p>
              </div>
              <Switch checked={form.is_featured} onCheckedChange={(v) => setForm({ ...form, is_featured: v })} />
            </div>
            {editing ? (
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium">Published</p>
                  <p className="text-xs text-muted-foreground">Hide to keep as draft.</p>
                </div>
                <Switch checked={form.is_published} onCheckedChange={(v) => setForm({ ...form, is_published: v })} />
              </div>
            ) : isAdmin ? (
              <div className="flex items-center justify-between rounded-lg border border-border bg-amber-50 p-3">
                <div>
                  <p className="text-sm font-medium">Publish & approve immediately</p>
                  <p className="text-xs text-muted-foreground">Admin only. Uncheck to send to Supervisor Approval queue.</p>
                </div>
                <Switch checked={form.publish_immediately} onCheckedChange={(v) => setForm({ ...form, publish_immediately: v })} />
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                This product will be sent to the Supervisor Approval queue before going live.
              </div>
            )}
            {editing && (
              <div className="sm:col-span-2 space-y-2 rounded-lg border border-border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Price history</p>
                  <p className="text-[11px] text-muted-foreground">Most recent first</p>
                </div>
                <PriceHistorySection
                  productId={editing.id}
                  showCost={isOfficeStaff}
                  reloadKey={historyReloadKey}
                />
              </div>
            )}
          </div>

          <DialogFooter className="shrink-0 flex-col-reverse gap-2 border-t border-border bg-background px-4 py-3 sm:flex-row sm:px-6 sm:py-4">
            <Button variant="outline" onClick={() => setOpen(false)} className="w-full sm:w-auto">Cancel</Button>
            <Button onClick={save} disabled={saving || !!duplicateCodeProduct} className="w-full sm:w-auto">
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing ? "Save changes" : "Create product"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </>)}

      <StockMovementDialog
        product={stockProduct}
        open={!!stockProduct}
        onOpenChange={(o) => { if (!o) setStockProduct(null); }}
        onChanged={load}
        initialTab={stockInitialTab}
      />
      <PriceLabelPrintDialog
        open={labelDialogOpen}
        onOpenChange={setLabelDialogOpen}
        products={selectedProducts as unknown as LabelProduct[]}
      />
      <LocationsDialog
        open={locationsDialogOpen}
        onOpenChange={setLocationsDialogOpen}
        locations={locations}
        onChanged={loadLocations}
      />
      <CatalogPinDialog open={pinDialogOpen} onOpenChange={setPinDialogOpen} />
      <ProductQrDialog
        open={!!qrTarget}
        onOpenChange={(o) => { if (!o) setQrTarget(null); }}
        target={qrTarget}
      />
    </AdminShell>
  );
};

const Field = ({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) => (
  <div className={`space-y-1.5 ${wide ? "sm:col-span-2" : ""}`}>
    <Label className="text-xs uppercase tracking-wider text-muted-foreground">{label}</Label>
    {children}
  </div>
);

export default AdminProducts;
