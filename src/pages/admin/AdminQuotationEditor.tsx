import { photoGateMessage } from "@/lib/orderPhotoGate";
import { usePipelineRoutes, routeErrorText } from "@/lib/pipelineRoutes";
import { stockShortageMessage } from "@/lib/orderStockCheck";
import { QuotationOrigin } from "@/components/leads/QuotationOrigin";
import { MeasurementAssignment } from '@/components/admin/MeasurementAssignment';
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { AdminShell } from "@/components/admin/AdminShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { AttachmentThumbStrip } from "@/components/admin/AttachmentThumbStrip";
import { QuotationItemMediaStack } from "@/components/admin/QuotationItemMediaStack";
import { ContactPicker } from "@/components/admin/ContactPicker";
import { useAuth } from "@/hooks/useAuth";
import { mergedQuotationItemNotes } from "@/lib/outputBooksNarration";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/hooks/use-toast";
import { MarkDeliveredButton } from "@/components/admin/MarkDeliveredDialog";
import { isOrderConfirmed } from "@/lib/deliveryPlanning";
import { useRealtimeQuotation } from "@/hooks/useRealtimeQuotations";
import { DeliveryRoutePicker } from "@/components/logistics/DeliveryRoutePicker";
import { titleCaseTrim, toTitleCase } from "@/lib/textCase";
import {
  Loader2, ArrowLeft, Plus, Trash2, Save, Download, MessageCircle, Image as ImageIcon,
  Package, HardHat, Send, FileText, Search, ShoppingCart, CheckCircle2, Columns2,
  Ruler, ChevronDown, Truck,
} from "lucide-react";
import {
  DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors, useDroppable,
  type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { SplitPane } from "@/components/admin/quotation-dnd/SplitPane";
import { CatalogDndPanel, type CatalogProduct } from "@/components/admin/quotation-dnd/CatalogDndPanel";
// PDF renderer is heavy (~600KB). Lazy-load on first share/download instead
// of blocking initial page paint on mobile. lazyImport reloads the page if
// the cached chunk hash is stale after a redeploy.
import { lazyImport } from "@/lib/lazyImport";
const loadPdfLib = () => lazyImport(() => import("@/lib/quotationPdf"));
const loadJpgLib = () => lazyImport(() => import("@/lib/pdfToJpg"));
import { formatINR } from "@/lib/brand";
import { scrollFocusedIntoView } from "@/lib/mobileFocusScroll";
import { handleEnterAsNext } from "@/lib/enterKeyNav";
import { AutoSuggestInput, type Suggestion } from "@/components/admin/AutoSuggestInput";
import { type DocType, isPO, docLabel, docLabelShort, docPartyLabel } from "@/lib/docType";
import { ShoppingCart as ShoppingCartIcon, MoreHorizontal, MapPin, Pencil, StickyNote, FileDown, ImageDown, Link2 } from "lucide-react";
import { openWhatsAppApp } from "@/lib/whatsapp";
import { DownloadShareMenu } from "@/components/admin/DownloadShareMenu";
import { shareLiveLink } from "@/lib/shareLink";
import { AttachedNotesButton } from "@/components/admin/AttachedNotesButton";
import { QuotationJourney } from "@/components/admin/QuotationJourney";
import { notesWindow } from "@/components/admin/notesWindowStore";
import { shareFilesNative } from "@/lib/nativeShare";
import { QuotationStatusHistory } from "@/components/admin/QuotationStatusHistory";
import { STAGE_DEFS, stageToneClasses, type PipelineStage } from "@/lib/quotationPipeline";
import { QuotationFlowLinks } from "@/components/admin/QuotationFlowLinks";
import { ReadyStockSplitEditor } from "@/components/admin/ReadyStockSplitEditor";

type QItem = {
  id: string;
  description: string;
  item_notes: string | null;
  item_image_url: string | null;
  measurement: string | null;
  measurement_image_url: string | null;
  catalog_text: string | null;
  catalog_image_url: string | null;
  sketch_url: string | null;
  site_photos: string | null;
  ob_line_key?: string | null;
  quantity: number;
  unit_price: number;
  amount: number;
  display_order: number;
  product_id: string | null;
  bundle_id: string | null;
  fulfillment_route: "ready_stock" | "custom";
  ready_stock_qty?: number;
  stock_decision?: "ready_stock" | "custom" | null;
  dispatched_at?: string | null;
  delivered_at?: string | null;
  client_item_key?: string | null;
  ordered_qty?: number;
  conversion_status?: "open" | "partially_ordered" | "ordered" | "lost" | "closed";
  converted_at?: string | null;
  converted_by?: string | null;
  cancelled_qty?: number;
  cancellation_reason?: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  _isNew?: boolean;
  _dirty?: boolean;
  // Stable React list key, independent of `id`. `id` starts as a `tmp-...`
  // placeholder and is swapped for the real DB uuid once autosave inserts
  // the row — but the list `key` must NEVER change, or React unmounts and
  // remounts the row's <input> mid-keystroke, dropping focus/cursor and
  // whatever the user was typing. Set once at creation and preserved
  // through every save/merge/reload.
  _clientKey: string;
};

// ---- Unsaved-work draft kept on this device (26 Dec 2026) ----
const DRAFT_PREFIX = "mh_qdraft_";
const DRAFT_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const DRAFT_ITEM_FIELDS = [
  "description", "item_notes", "item_image_url", "measurement", "measurement_image_url",
  "catalog_text", "catalog_image_url", "sketch_url", "site_photos", "quantity", "unit_price",
  "display_order", "product_id", "bundle_id", "fulfillment_route", "stock_decision",
] as const;
const DRAFT_HEADER_FIELDS = [
  "party_name", "party_place", "party_phone", "party_address", "site_location_url", "quotation_date",
  "expected_delivery_date", "gst_percent", "advance_amount", "discount_amount", "notes", "terms",
  "show_seal_sign", "salesperson_name", "delivery_place", "delivery_route_id",
] as const;
type QuotationDraft = { at: number; header: Record<string, unknown> | null; items: Record<string, unknown>[] };

function writeQuotationDraft(id: string, header: Record<string, any> | null, dirtyItems: Record<string, any>[]) {
  try {
    const key = DRAFT_PREFIX + id;
    if (!header && dirtyItems.length === 0) { localStorage.removeItem(key); return; }
    const pick = (o: Record<string, any>, keys: readonly string[]) => Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
    const draft: QuotationDraft = {
      at: Date.now(),
      header: header ? pick(header, DRAFT_HEADER_FIELDS) : null,
      items: dirtyItems.map((it) => ({ ...pick(it, DRAFT_ITEM_FIELDS), id: it.id, client_item_key: it.client_item_key ?? null, _isNew: !!it._isNew, _clientKey: it._clientKey })),
    };
    localStorage.setItem(key, JSON.stringify(draft));
  } catch { /* storage full or blocked: the page still autosaves normally */ }
}

function readQuotationDraft(id: string): QuotationDraft | null {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + id);
    if (!raw) return null;
    const d = JSON.parse(raw) as QuotationDraft;
    if (!d || typeof d.at !== "number" || Date.now() - d.at > DRAFT_MAX_AGE_MS) { localStorage.removeItem(DRAFT_PREFIX + id); return null; }
    if (!d.header && !(d.items?.length)) return null;
    return d;
  } catch { return null; }
}

function applyQuotationDraft<Q extends Record<string, any>, I extends Record<string, any>>(draft: QuotationDraft, q: Q, items: I[]) {
  let header = false;
  let count = 0;
  let nextQ = q;
  if (draft.header) {
    const changed = DRAFT_HEADER_FIELDS.some((k) => (draft.header as any)[k] !== undefined && String((draft.header as any)[k] ?? "") !== String(q[k] ?? ""));
    if (changed) { nextQ = { ...q, ...draft.header }; header = true; }
  }
  const nextItems = [...items];
  for (const d of draft.items || []) {
    const fields = Object.fromEntries(DRAFT_ITEM_FIELDS.map((k) => [k, (d as any)[k]]));
    const idx = nextItems.findIndex((it) =>
      (typeof d.id === "string" && !String(d.id).startsWith("tmp-") && it.id === d.id) ||
      (d.client_item_key && it.client_item_key === d.client_item_key));
    if (idx >= 0) {
      const cur = nextItems[idx];
      const differs = DRAFT_ITEM_FIELDS.some((k) => String(fields[k] ?? "") !== String(cur[k] ?? ""));
      if (!differs) continue;
      nextItems[idx] = { ...cur, ...fields, _dirty: true };
      count++;
    } else if (d._isNew) {
      const key = String(d._clientKey || d.id || `tmp-${crypto.randomUUID()}`);
      nextItems.push({ ...fields, id: String(d.id || key), _clientKey: key, client_item_key: d.client_item_key ?? null, _isNew: true, _dirty: true } as unknown as I);
      count++;
    }
    // A saved line that was deleted on the server meanwhile is not brought back.
  }
  return { q: nextQ, items: nextItems, header, count };
}

type Quotation = {
  id: string;
  quotation_id: string;
  party_name: string;
  party_place: string;
  party_phone: string | null;
  party_address: string | null;
  site_location_url?: string | null;
  quotation_date: string;
  expected_delivery_date: string | null;
  ob_quote_no?: string | null;
  gst_percent: number;
  subtotal: number;
  gst_amount: number;
  total: number;
  advance_amount: number;
  discount_amount: number;
  status: string;
  notes: string | null;
  terms: string | null;
  show_seal_sign?: boolean | null;
  delivery_route_id: string | null;
  delivery_place: string | null;
  document_type: DocType;
  salesperson_name: string | null;
  source_task_id?: string | null;
  submitted_for_pricing_at?: string | null;
  lead_type?: string | null;
  is_direct_order?: boolean | null;
  commercial_status?: string | null;
  pipeline_stage?: number | null;
  confirmed_at?: string | null;
  item_conversion_status?: "open" | "partial" | "converted" | "lost" | null;
};

const DEFAULT_TERMS = `1. This quotation is valid for 30 days from the date of issue.
2. Your order is confirmed only after we receive the advance. Please pay the balance before delivery, unless we agree otherwise in writing.
3. GST, transport and installation charges are applied as shown in the quotation.
4. Delivery dates are estimates. They can change with stock, production work and transport.
5. Small differences in colour, texture, wood grain and finish can happen.
6. Custom-made furniture cannot be cancelled or returned once we start making it.
7. Guarantee is for wooden items only, against manufacturing defects. Other items are covered only by the maker's warranty, if any.
8. Please tell us quickly about any damage or missing items. We will solve genuine complaints as per the warranty, return rules and consumer law.`;

type Worker = { id: string; name: string; whatsapp_number: string; trade: string | null };
type ItemWorkSummary = {
  assigned: number;
  completed: number;
  received: number;
  pending: number;
  workers: string[];
  due_at: string | null;
  statuses: string[];
};
type Product = {
  id: string;
  product_name: string;
  product_code: string;
  mrp: number;
  offer_price: number | null;
  main_category_id: string;
  sub_category_id: string | null;
  primary_image_url?: string | null;
  product_images: { image_url: string }[];
  stock_quantity?: number | null;
  /** Free shop stock = stock minus pieces held by other confirmed, undelivered orders. */
  free_stock?: number | null;
};
type MainCat = { id: string; name: string; image_url: string | null };
type SubCat = { id: string; main_category_id: string; name: string; image_url: string | null };
type Bundle = {
  id: string;
  bundle_code: string;
  name: string;
  mrp: number;
  offer_price: number | null;
  main_image_url: string | null;
  stock_status: string;
  items_count?: number;
};

const GST_OPTIONS = [0, 5, 9, 12, 18, 28];
// Simplified 4-status lifecycle. Any legacy values still in the DB are
// normalised to one of these for display via `statusLabel` below.
export const STATUS_OPTIONS = ["drafted", "finalized", "delivered", "rejected"] as const;

// Map any legacy status to its new bucket so old rows still render correctly.
export const normalizeStatus = (s: string): string => {
  switch (s) {
    case "draft":
      return "drafted";
    case "sent":
    case "accepted":
      return "finalized";
    case "completed":
      return "delivered";
    default:
      return s;
  }
};

export const statusBadgeVariant = (s: string): "default" | "secondary" | "destructive" | "outline" => {
  switch (normalizeStatus(s)) {
    case "delivered":
      return "default";
    case "finalized":
      return "secondary";
    case "rejected":
      return "destructive";
    default:
      return "outline"; // drafted
  }
};

const ProductRow = ({
  p,
  onPick,
}: {
  p: Product;
  onPick: (p: Product) => void;
}) => (
  <button
    type="button"
    onClick={() => onPick(p)}
    className="flex w-full items-center gap-3 rounded-md border bg-card p-2 text-left transition-smooth hover:border-primary hover:bg-muted"
  >
    <div className="h-12 w-12 shrink-0 overflow-hidden rounded bg-muted">
      {(p.product_images?.[0]?.image_url || p.primary_image_url) && (
        <img
          src={p.product_images?.[0]?.image_url || p.primary_image_url || ""}
          alt=""
          className="h-full w-full object-contain p-0.5"
        />
      )}
    </div>
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-medium">{p.product_name}</p>
      <p className="text-xs text-muted-foreground">
        {p.product_code}
        {p.free_stock != null && (
          <span className={`ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${p.free_stock > 0 ? "bg-emerald-50 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>
            {p.free_stock > 0 ? `${p.free_stock} free in shop` : "Out of stock · make / order"}
          </span>
        )}
      </p>
    </div>
    <span className="font-mono text-sm">{formatINR(p.offer_price ?? p.mrp)}</span>
  </button>
);

// Drop target for the D&D split view. Harmless (inert) when rendered
// outside a DndContext, so it's safe to always wrap the Items card with it.
const ItemsDropZone = ({ children }: { children: React.ReactNode }) => {
  const { setNodeRef, isOver } = useDroppable({ id: "quotation-items-dropzone" });
  return (
    <div
      ref={setNodeRef}
      className={`rounded-xl transition-shadow ${isOver ? "ring-2 ring-primary" : ""}`}
    >
      {children}
    </div>
  );
};

export const statusLabel = (s: string) => {
  const map: Record<string, string> = {
    drafted: "Drafted",
    finalized: "Finalized",
    delivered: "Delivered",
    rejected: "Rejected",
  };
  return map[normalizeStatus(s)] ?? s;
};

const SectionCard = ({
  step, title, hint, actions, children,
}: {
  step: number;
  title: ReactNode;
  hint?: string;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <section className="mb-4 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{step}</span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-tight">{title}</h2>
          {hint && <p className="mt-0.5 hidden text-xs text-muted-foreground sm:block">{hint}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
    {children}
  </section>
);

const GroupTitle = ({ children }: { children: ReactNode }) => (
  <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</h3>
);

const AdminQuotationEditor = () => {
  const pipeRoutes = usePipelineRoutes();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, isAdmin, isOfficeStaff, isMeasurementStaff, isWarehouse, isDelivery } = useAuth();

  useEffect(() => {
    if (!user) return;
    if ((isWarehouse || isDelivery) && !isOfficeStaff && !isAdmin) {
      if (id) navigate(`/admin/quotations/${id}/preview`, { replace: true });
      else navigate(isWarehouse ? "/admin/warehouse" : "/admin/my-trips", { replace: true });
    }
  }, [user, isWarehouse, isDelivery, isOfficeStaff, isAdmin, id, navigate]);

  const [q, setQ] = useState<Quotation | null>(null);
  const [items, setItems] = useState<QItem[]>([]);
  const qRef = useRef<Quotation | null>(null);
  const itemsRef = useRef<QItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [headerDirty, setHeaderDirty] = useState(false);
  const savingRef = useRef(false);
  const headerDirtyRef = useRef(false);
  const tmpIdMapRef = useRef<Record<string, string>>({});
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  // 26 Dec 2026: when the server is slow, autosave used to retry every 0.7 s and show a
  // new error each time. Now failures are counted, retries back off (2, 4, 8 ... 30 s)
  // and the error shows once. Unsaved work is also kept on this device (see draft below).
  const saveFailRef = useRef(0);
  const [saveFailCount, setSaveFailCount] = useState(0);
  const pendingFocusItemRef = useRef<string | null>(null);
  const [statusHistoryKey, setStatusHistoryKey] = useState(0);

  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [productSearch, setProductSearch] = useState("");
  const [mainCats, setMainCats] = useState<MainCat[]>([]);
  const [subCats, setSubCats] = useState<SubCat[]>([]);
  const [pickerMainId, setPickerMainId] = useState<string | null>(null);
  const [pickerSubId, setPickerSubId] = useState<string | null>(null);
  const [pickerTab, setPickerTab] = useState<"products" | "bundles">("products");
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [dndOpen, setDndOpen] = useState(false);
  const [dragProduct, setDragProduct] = useState<CatalogProduct | null>(null);

  const [measurementOpen, setMeasurementOpen] = useState(false);
  const [measurementItems, setMeasurementItems] = useState<QItem[]>([]);
  const [jobOpen, setJobOpen] = useState(false);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [selectedWorker, setSelectedWorker] = useState<string>("");
  const [jobNotes, setJobNotes] = useState("");
  const [jobDueDate, setJobDueDate] = useState("");
  const [generatingJob, setGeneratingJob] = useState(false);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  // UI-only: collapsed customer card, notes-per-item, terms panel
  const [partyEditing, setPartyEditing] = useState<boolean | null>(null);
  const [noteOpenIds, setNoteOpenIds] = useState<Set<string>>(new Set());
  const [termsOpen, setTermsOpen] = useState(false);
  const [livePreviewOpen, setLivePreviewOpen] = useState(false);
  const [jobAssignmentKey, setJobAssignmentKey] = useState<string | null>(null);
  const [itemWorkMap, setItemWorkMap] = useState<Record<string, ItemWorkSummary>>({});

  const canEditPrice = isOfficeStaff;
  const isFieldOnly = isMeasurementStaff && !isOfficeStaff;
  const submittedForPricing = !!q?.submitted_for_pricing_at;
  const fieldReadOnly = isFieldOnly && submittedForPricing;
  const po = isPO(q?.document_type);
  const showPricing = !po;

  const loadItemWorkSummary = async (quotationItems: QItem[]) => {
    const itemIds = quotationItems.filter((it) => !it._isNew).map((it) => it.id);
    if (!itemIds.length) {
      setItemWorkMap({});
      return;
    }

    const db = supabase as any;
    const { data: progressRows } = await db
      .from("job_work_order_items")
      .select("job_id, quotation_item_id, assigned_qty, completed_qty, received_qty")
      .in("quotation_item_id", itemIds);

    const rows = (progressRows ?? []) as any[];
    const jobIds = Array.from(new Set(rows.map((row) => row.job_id).filter(Boolean)));
    if (!jobIds.length) {
      setItemWorkMap({});
      return;
    }

    const { data: jobs } = await db
      .from("job_work_orders")
      .select("id, worker_id, due_at, status")
      .in("id", jobIds)
      .is("deleted_at", null);

    const jobRows = (jobs ?? []) as any[];
    const workerIds = Array.from(new Set(jobRows.map((job) => job.worker_id).filter(Boolean)));
    const { data: workerRows } = workerIds.length
      ? await db.from("workers").select("id, name").in("id", workerIds)
      : { data: [] };

    const workerNames = Object.fromEntries(((workerRows ?? []) as any[]).map((w) => [w.id, w.name]));
    const jobsById = Object.fromEntries(jobRows.map((job) => [job.id, job]));
    const next: Record<string, ItemWorkSummary> = {};

    for (const row of rows) {
      const job = jobsById[row.job_id];
      if (!job) continue;
      const key = row.quotation_item_id as string;
      const cur = next[key] ?? { assigned: 0, completed: 0, received: 0, pending: 0, workers: [], due_at: null, statuses: [] };
      const assigned = Number(row.assigned_qty ?? 0);
      const completed = Number(row.completed_qty ?? 0);
      cur.assigned += assigned;
      cur.completed += completed;
      cur.received += Number(row.received_qty ?? 0);
      cur.pending += Math.max(0, assigned - completed);
      const workerName = workerNames[job.worker_id];
      if (workerName && !cur.workers.includes(workerName)) cur.workers.push(workerName);
      if (job.status && !cur.statuses.includes(job.status)) cur.statuses.push(job.status);
      if (job.due_at && (!cur.due_at || new Date(job.due_at).getTime() < new Date(cur.due_at).getTime())) {
        cur.due_at = job.due_at;
      }
      next[key] = cur;
    }

    setItemWorkMap(next);
  };

  const load = async (opts: { silent?: boolean } = {}) => {
    if (!id) return;
    if (!opts.silent) setLoading(true);
    const [{ data: quote, error: e1 }, { data: lines, error: e2 }] = await Promise.all([
      supabase.from("quotations").select("*").eq("id", id).maybeSingle(),
      supabase.from("quotation_items").select("*").eq("quotation_id", id).order("display_order", { ascending: true }),
    ]);
    if (e1 || !quote) {
      toast({ title: "Quotation not found", variant: "destructive" });
      navigate("/admin/quotations");
      return;
    }
    if (e2) toast({ title: "Items load failed", description: e2.message, variant: "destructive" });
    const nextQ = quote as Quotation;
    const nextItems = ((lines ?? []) as unknown as Omit<QItem, "_clientKey">[]).map((x) => {
      const existing = itemsRef.current.find((it) => it.id === x.id);
      return { ...x, _clientKey: existing?._clientKey ?? x.id } as QItem;
    });
    // Background (realtime) refresh: if nothing actually changed, keep the
    // current state untouched so the screen never flickers or jumps while
    // photos / catalog entries are being added.
    if (opts.silent && qRef.current && JSON.stringify(qRef.current) === JSON.stringify(nextQ)
      && itemsRef.current.length === nextItems.length
      && JSON.stringify(itemsRef.current.map(({ _clientKey, _dirty, _isNew, ...r }: any) => r)) === JSON.stringify(nextItems.map(({ _clientKey, ...r }: any) => r))) {
      return;
    }
    let restoredHeader = false;
    let restoredCount = 0;
    let finalQ = nextQ;
    let finalItems = nextItems;
    if (!opts.silent) {
      const draft = readQuotationDraft(id);
      if (draft) {
        const r = applyQuotationDraft(draft, nextQ, nextItems);
        finalQ = r.q;
        finalItems = r.items;
        restoredHeader = r.header;
        restoredCount = r.count;
      }
    }
    qRef.current = finalQ;
    itemsRef.current = finalItems;
    setQ(finalQ);
    setItems(finalItems);
    void loadItemWorkSummary(finalItems);
    headerDirtyRef.current = restoredHeader;
    setHeaderDirty(restoredHeader);
    if (restoredHeader || restoredCount) {
      toast({
        title: "Unsaved work brought back",
        description: "Changes typed earlier on this device were not saved yet. They are back on the page and will save automatically.",
      });
    }
    if (!opts.silent) setLoading(false);
  };

  // Keep every unsaved change on this device until the server has it, so a slow server,
  // a lost connection, a logout or a closed tab never loses typed work.
  useEffect(() => {
    if (loading || !id) return;
    writeQuotationDraft(id, headerDirty ? q : null, items.filter((it) => it._dirty || it._isNew));
  }, [items, q, headerDirty, loading, id]);

  // Warn before closing the tab while something is not saved yet.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const dirty = headerDirtyRef.current || savingRef.current || itemsRef.current.some((it) => it._dirty || it._isNew);
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  useEffect(() => {
    if (!loading && q && fieldReadOnly) {
      navigate(`/admin/quotations/${q.id}/preview`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, fieldReadOnly, q?.id]);

  useEffect(() => {
    loadProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rtTimer = useRef<number | null>(null);
  useEffect(() => () => { if (rtTimer.current) window.clearTimeout(rtTimer.current); }, []);
  useRealtimeQuotation(id, () => {
    // Debounce bursts (every save echoes several row events) and re-check the
    // unsaved/saving flags when the timer fires, not when the event arrives.
    if (rtTimer.current) window.clearTimeout(rtTimer.current);
    rtTimer.current = window.setTimeout(() => {
      const hasUnsavedItems = itemsRef.current.some((it) => it._dirty || it._isNew);
      if (!headerDirtyRef.current && !hasUnsavedItems && !savingRef.current && !document.hidden) {
        load({ silent: true });
        setStatusHistoryKey((k) => k + 1);
      }
    }, 1200);
  });

  const subtotal = useMemo(() => items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0), [items]);
  const discountAmount = Math.min(Math.max(0, Number(q?.discount_amount) || 0), subtotal);
  const taxableBase = Math.max(0, subtotal - discountAmount);
  const gstAmount = useMemo(() => Math.round(taxableBase * ((q?.gst_percent ?? 0) / 100) * 100) / 100, [taxableBase, q?.gst_percent]);
  const grandTotal = taxableBase + gstAmount;
  const advanceAmount = Math.max(0, Number(q?.advance_amount) || 0);
  const balanceDue = Math.max(0, grandTotal - advanceAmount);
  const total = grandTotal;

  const updateHeader = (patch: Partial<Quotation>) => {
    setQ((prev) => {
      const next = prev ? { ...prev, ...patch } : prev;
      qRef.current = next;
      return next;
    });
    headerDirtyRef.current = true;
    setHeaderDirty(true);
  };

  const [staffOptions, setStaffOptions] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.functions.invoke("list-staff-users");
      if (cancelled || error) return;
      const users = (data?.users ?? []) as Array<{ display_name?: string | null; email?: string | null; role?: string | null }>;
      const names = users
        .filter((u) => u.role && u.role !== "delivery")
        .map((u) => (u.display_name || u.email || "").trim())
        .filter(Boolean);
      setStaffOptions(Array.from(new Set(names)).sort((a, b) => a.localeCompare(b)));
    })();
    return () => { cancelled = true; };
  }, []);

  const addBlankItem = () => {
    const clientItemKey = crypto.randomUUID();
    const tmpId = `tmp-${clientItemKey}`;
    const next: QItem = {
      id: tmpId,
      _clientKey: tmpId,
      client_item_key: clientItemKey,
      description: "",
      item_notes: null,
      item_image_url: null,
      measurement: null,
      measurement_image_url: null,
      catalog_text: null,
      catalog_image_url: null,
      sketch_url: null,
      site_photos: null,
      quantity: 1,
      unit_price: 0,
      amount: 0,
      display_order: (items.reduce((m, i) => Math.max(m, i.display_order ?? -1), -1)) + 1,
      product_id: null,
      bundle_id: null,
      fulfillment_route: "custom",
      stock_decision: null,
      _isNew: true,
      _dirty: true,
    };
    setItems((p) => {
      const updated = [...p, next];
      itemsRef.current = updated;
      return updated;
    });
    pendingFocusItemRef.current = next.id;
  };

  const updateItem = (id: string, patch: Partial<QItem>) => {
    const resolved = tmpIdMapRef.current[id] ?? id;
    const customizationKeys: (keyof QItem)[] = [
      "measurement",
      "measurement_image_url",
      "sketch_url",
      "site_photos",
      "catalog_image_url",
    ];
    const touchedCustomization = customizationKeys.some((k) => k in patch && !!patch[k]);
    const routeExplicit = "fulfillment_route" in patch;
    setItems((p) => {
      const next = p.map((it) => {
        if (it.id !== resolved) return it;
        const merged: QItem = { ...it, ...patch, _dirty: true };
        if (touchedCustomization && !routeExplicit && merged.fulfillment_route === "ready_stock") {
          merged.fulfillment_route = "custom";
        }
        return merged;
      });
      itemsRef.current = next;
      return next;
    });
  };

  useEffect(() => {
    const pendingId = pendingFocusItemRef.current;
    if (!pendingId) return;
    if (!items.some((i) => i.id === pendingId)) return;
    pendingFocusItemRef.current = null;
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-item-id="${pendingId}"]`);
      if (!row) return;
      const input = row.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        "input, textarea",
      );
      input?.focus({ preventScroll: true });
    });
  }, [items]);

  const removeItem = async (item: QItem) => {
    if (!item._isNew) {
      const { error } = await supabase.from("quotation_items").delete().eq("id", item.id);
      if (error) {
        toast({ title: "Delete failed", description: error.message, variant: "destructive" });
        return;
      }
    }
    setItems((p) => {
      const updated = p.filter((i) => i.id !== item.id);
      itemsRef.current = updated;
      return updated;
    });
  };

  const setItemFulfillmentTimestamps = async (
    item: QItem,
    patch: { dispatched_at?: string | null; delivered_at?: string | null },
  ) => {
    if (item._isNew) {
      toast({ title: "Save the item first", description: "Add a description so we can save it before marking dispatch/delivery.", variant: "destructive" });
      return;
    }
    const { error } = await supabase.from("quotation_items").update(patch).eq("id", item.id);
    if (error) {
      toast({ title: "Update failed", description: error.message, variant: "destructive" });
      return;
    }
    setItems((p) => {
      const updated = p.map((i) => (i.id === item.id ? { ...i, ...patch } : i));
      itemsRef.current = updated;
      return updated;
    });
    toast({ title: patch.delivered_at ? "Marked delivered" : patch.dispatched_at ? "Marked dispatched" : "Reset to pending" });
  };

  const loadProducts = async () => {
    const [{ data: pr }, { data: mc }, { data: sc }, bRes, biRes] = await Promise.all([
      supabase
        .from("products")
        .select("id, product_name, product_code, mrp, offer_price, main_category_id, sub_category_id, primary_image_url, stock_quantity, product_images(image_url)")
        .eq("is_published", true)
        .is("deleted_at", null)
        .order("product_name", { ascending: true })
        .limit(500),
      supabase
        .from("main_categories")
        .select("id, name, image_url")
        .is("deleted_at", null)
        .order("display_order"),
      supabase
        .from("sub_categories")
        .select("id, main_category_id, name, image_url")
        .is("deleted_at", null)
        .order("display_order"),
      (supabase as any)
        .from("product_bundles")
        .select("id, bundle_code, name, mrp, offer_price, main_image_url, stock_status")
        .eq("is_published", true)
        .is("deleted_at", null)
        .order("name", { ascending: true })
        .limit(500),
      (supabase as any).from("bundle_items").select("bundle_id"),
    ]);
    // Free stock: pieces held by other confirmed orders are not offered again.
    let heldMap: Record<string, number> = {};
    try {
      const { data: rs } = await (supabase as any).rpc("get_reserved_stock");
      ((rs ?? []) as { product_id: string; reserved: number }[]).forEach((r) => { heldMap[r.product_id] = Number(r.reserved) || 0; });
    } catch { heldMap = {}; }
    // This quotation's own held pieces are not "taken" from this quotation.
    items.forEach((it) => {
      if (!it.product_id || it.id.startsWith("tmp-")) return;
      const own = it.fulfillment_route === "ready_stock" ? Number(it.quantity ?? 0) : Number(it.ready_stock_qty ?? 0);
      if (q && !["drafted", "rejected", "delivered"].includes(q.status ?? "")) heldMap[it.product_id] = Math.max(0, (heldMap[it.product_id] ?? 0) - own);
    });
    setProducts(((pr ?? []) as Product[]).map((p) => ({
      ...p,
      free_stock: Math.max(0, Number(p.stock_quantity ?? 0) - (heldMap[p.id] ?? 0)),
    })));
    setMainCats((mc ?? []) as MainCat[]);
    setSubCats((sc ?? []) as SubCat[]);
    const counts = new Map<string, number>();
    ((biRes?.data ?? []) as { bundle_id: string }[]).forEach((r) => {
      counts.set(r.bundle_id, (counts.get(r.bundle_id) ?? 0) + 1);
    });
    setBundles(((bRes?.data ?? []) as Bundle[]).map((b) => ({ ...b, items_count: counts.get(b.id) ?? 0 })));
  };

  const openProductPicker = async () => {
    await loadProducts();
    setPickerMainId(null);
    setPickerSubId(null);
    setProductSearch("");
    setPickerTab("products");
    setProductPickerOpen(true);
  };

  const addFromProduct = (p: Product) => {
    const clientItemKey = crypto.randomUUID();
    const tmpId = `tmp-${clientItemKey}`;
    const next: QItem = {
      id: tmpId,
      _clientKey: tmpId,
      client_item_key: clientItemKey,
      description: `${p.product_name} (${p.product_code})`,
      item_notes: null,
      item_image_url: p.product_images?.[0]?.image_url ?? p.primary_image_url ?? null,
      measurement: null,
      measurement_image_url: null,
      catalog_text: p.product_code ?? null,
      catalog_image_url: null,
      sketch_url: null,
      site_photos: null,
      quantity: 1,
      unit_price: Number(p.offer_price ?? p.mrp ?? 0),
      amount: Number(p.offer_price ?? p.mrp ?? 0),
      display_order: (items.reduce((m, i) => Math.max(m, i.display_order ?? -1), -1)) + 1,
      product_id: p.id,
      bundle_id: null,
      // Free piece in the shop: pick it from stock (held for this order once confirmed).
      // Nothing free: leave it to be made by a worker or ordered from a supplier.
      fulfillment_route: (p.free_stock ?? 0) > 0 ? "ready_stock" : "custom",
      ready_stock_qty: (p.free_stock ?? 0) > 0 ? 1 : 0,
      stock_decision: (p.free_stock ?? 0) > 0 ? "ready_stock" : null,
      _isNew: true,
      _dirty: true,
    };
    setItems((prev) => {
      const updated = [...prev, next];
      itemsRef.current = updated;
      return updated;
    });
    setProductPickerOpen(false);
    toast({
      title: "Item added",
      description: (p.free_stock ?? 0) > 0 ? `From shop stock (${p.free_stock} free).` : "Not in shop stock: give it to a worker or supplier after confirming.",
    });
  };

  const addFromBundle = (b: Bundle) => {
    const price = Number(b.offer_price ?? b.mrp ?? 0);
    const clientItemKey = crypto.randomUUID();
    const tmpId = `tmp-${clientItemKey}`;
    const next: QItem = {
      id: tmpId,
      _clientKey: tmpId,
      client_item_key: clientItemKey,
      description: b.name,
      item_notes: null,
      item_image_url: b.main_image_url ?? null,
      measurement: null,
      measurement_image_url: null,
      catalog_text: b.bundle_code ?? null,
      catalog_image_url: null,
      sketch_url: null,
      site_photos: null,
      quantity: 1,
      unit_price: price,
      amount: price,
      display_order: (items.reduce((m, i) => Math.max(m, i.display_order ?? -1), -1)) + 1,
      product_id: null,
      bundle_id: b.id,
      fulfillment_route: "custom",
      stock_decision: null,
      _isNew: true,
      _dirty: true,
    };
    setItems((prev) => {
      const updated = [...prev, next];
      itemsRef.current = updated;
      return updated;
    });
    setProductPickerOpen(false);
    toast({ title: "Bundle added" });
  };

  const addFromCatalogViewProduct = (p: CatalogProduct) => {
    const price = Number(p.offer_price ?? p.mrp ?? 0);
    const clientItemKey = crypto.randomUUID();
    const tmpId = `tmp-${clientItemKey}`;
    const next: QItem = {
      id: tmpId,
      _clientKey: tmpId,
      client_item_key: clientItemKey,
      description: `${p.product_name} (${p.product_code})`,
      item_notes: null,
      item_image_url: p.primary_image_url ?? null,
      measurement: null,
      measurement_image_url: null,
      catalog_text: p.product_code ?? null,
      catalog_image_url: null,
      sketch_url: null,
      site_photos: null,
      quantity: 1,
      unit_price: price,
      amount: price,
      display_order: (items.reduce((m, i) => Math.max(m, i.display_order ?? -1), -1)) + 1,
      product_id: p.id,
      bundle_id: null,
      fulfillment_route: "custom",
      stock_decision: null,
      _isNew: true,
      _dirty: true,
    };
    setItems((prev) => {
      const updated = [...prev, next];
      itemsRef.current = updated;
      return updated;
    });
    toast({ title: "Item added", description: `${p.product_name} added from catalog.` });
  };

  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
  );

  const handleCatalogDragStart = (e: DragStartEvent) => {
    setDragProduct((e.active.data.current?.product as CatalogProduct | undefined) ?? null);
  };

  const handleCatalogDragCancel = () => setDragProduct(null);

  const handleCatalogDragEnd = (e: DragEndEvent) => {
    setDragProduct(null);
    const { active, over } = e;
    if (!over || over.id !== "quotation-items-dropzone") return;
    const product = active.data.current?.product as CatalogProduct | undefined;
    if (product) addFromCatalogViewProduct(product);
  };

  const saveAll = async (opts: { silent?: boolean } = {}): Promise<{ idMap: Record<string, string>; savedItems: QItem[] } | null> => {
    const saveQ = qRef.current ?? q;
    if (!saveQ) return null;
    const failSave = (title: string, description: string) => {
      savingRef.current = false;
      setSaving(false);
      const first = saveFailRef.current === 0;
      saveFailRef.current += 1;
      setSaveFailCount(saveFailRef.current);
      if (!opts.silent || first) {
        toast({
          title,
          description: `${description} Your changes are kept on this device and will be saved automatically.`,
          variant: "destructive",
        });
      }
      return null;
    };
    const saveItems = itemsRef.current;
    const itemFingerprint = (it: QItem) => JSON.stringify([
      it.description,
      it.item_notes,
      it.item_image_url,
      it.measurement,
      it.measurement_image_url,
      it.catalog_text,
      it.catalog_image_url,
      it.sketch_url,
      it.site_photos,
      it.quantity,
      it.unit_price,
      it.display_order,
      it.product_id,
      it.bundle_id,
      it.fulfillment_route,
      it.dispatched_at ?? null,
      it.delivered_at ?? null,
    ]);
    const headerFingerprint = (h: Quotation | null) => h ? JSON.stringify([
      h.party_name,
      h.party_place,
      h.party_phone,
      h.party_address,
      h.site_location_url,
      h.quotation_date,
      h.expected_delivery_date,
      h.gst_percent,
      h.advance_amount,
      h.discount_amount,
      h.status,
      h.notes,
      h.terms,
      h.show_seal_sign ? 1 : 0,
      h.salesperson_name,
      h.delivery_place,
      h.delivery_route_id,
    ]) : "";
    const itemSnapshots = new Map(saveItems.map((it) => [it._clientKey, itemFingerprint(it)]));
    const headerSnapshot = headerFingerprint(saveQ);
    savingRef.current = true;
    setSaving(true);
    if (headerDirtyRef.current) {
      const { error } = await supabase.from("quotations").update({
        party_name: titleCaseTrim(saveQ.party_name),
        party_place: saveQ.party_place,
        party_phone: saveQ.party_phone,
        party_address: saveQ.party_address,
        site_location_url: saveQ.site_location_url?.trim() || null,
        quotation_date: saveQ.quotation_date,
        expected_delivery_date: saveQ.expected_delivery_date,
        ...(!saveQ.ob_quote_no ? { gst_percent: saveQ.gst_percent } : {}),
        advance_amount: Math.max(0, Number(saveQ.advance_amount) || 0),
        discount_amount: Math.max(0, Number(saveQ.discount_amount) || 0),
        status: saveQ.status,
        notes: saveQ.notes,
        terms: saveQ.terms,
        show_seal_sign: !!saveQ.show_seal_sign,
        salesperson_name: saveQ.salesperson_name,
        delivery_place: saveQ.delivery_place?.trim() || null,
        delivery_route_id: saveQ.delivery_route_id || null,
      } as any).eq("id", saveQ.id);
      if (error) return failSave("Not saved yet", error.message);
    }
    const idMap: Record<string, string> = {};
    const updated: QItem[] = [...saveItems];

    type Job = { index: number; payload: any; isNew: boolean; tmpId: string; existingId: string };
    const jobs: Job[] = [];
    for (let i = 0; i < updated.length; i++) {
      const it = updated[i];
      if (!it._dirty) continue;
      const hasAnyContent =
        it.description.trim() ||
        it.item_notes?.trim() ||
        it.item_image_url ||
        it.measurement ||
        it.measurement_image_url ||
        it.catalog_text ||
        it.catalog_image_url ||
        it.sketch_url ||
        it.site_photos ||
        it.product_id ||
        it.bundle_id ||
        (Number(it.quantity) || 0) > 0 ||
        (Number(it.unit_price) || 0) > 0;
      if (!hasAnyContent) continue;
      const safeDescription = toTitleCase(it.description.trim()) || "(measurement item)";
      jobs.push({
        index: i,
        isNew: !!it._isNew,
        tmpId: it.id,
        existingId: it.id,
        payload: {
          quotation_id: saveQ.id,
          description: safeDescription,
          item_notes: it.item_notes,
          item_image_url: it.item_image_url,
          measurement: it.measurement,
          measurement_image_url: it.measurement_image_url,
          ...(!(saveQ.ob_quote_no && !it._isNew) ? { catalog_text: it.catalog_text } : {}),
          catalog_image_url: it.catalog_image_url,
          sketch_url: it.sketch_url,
          site_photos: it.site_photos,
          // Existing imported lines keep their latest Output Books quantity and price,
          // even if staff save website-only notes or photos from an older tab.
          ...(!(it.ob_line_key || (saveQ.ob_quote_no && !it._isNew)) ? {
            quantity: Number(it.quantity) || 0,
            unit_price: canEditPrice ? Number(it.unit_price) || 0 : 0,
            amount: (Number(it.quantity) || 0) * (canEditPrice ? Number(it.unit_price) || 0 : 0),
          } : {}),
          display_order: it.display_order,
          product_id: it.product_id,
          bundle_id: it.bundle_id,
          fulfillment_route: it.fulfillment_route ?? "ready_stock",
          ...(it._isNew && it.stock_decision ? { stock_decision: it.stock_decision } : {}),
          dispatched_at: it.dispatched_at ?? null,
          delivered_at: it.delivered_at ?? null,
          client_item_key: it.client_item_key ?? null,
        },
      });
    }

    // Save at most 3 lines at a time (all lines at once queued up on a busy server).
    const runJob = (j: Job) =>
      j.isNew
        ? (supabase as any)
            .from("quotation_items")
            .upsert(j.payload, { onConflict: "quotation_id,client_item_key" })
            .select("id")
            .single()
        : supabase.from("quotation_items").update(j.payload).eq("id", j.existingId).select("id").single();
    const results: any[] = [];
    for (let b = 0; b < jobs.length; b += 3) {
      const part = await Promise.all(jobs.slice(b, b + 3).map(runJob));
      results.push(...part);
      if (part.some((r: any) => r?.error)) break;
    }

    for (let k = 0; k < jobs.length; k++) {
      const j = jobs[k];
      const res: any = results[k];
      if (!res) break; // not sent because an earlier line failed; it stays unsaved and retries
      if (res.error) {
        // Lines saved before this one keep their new ids, so a retry never duplicates them.
        for (let m = 0; m < k; m++) {
          const done = jobs[m];
          const doneId = (results[m] as any)?.data?.id ?? done.existingId;
          if (done.isNew) { idMap[done.tmpId] = doneId; tmpIdMapRef.current[done.tmpId] = doneId; }
        }
        const doneKeys = new Map(jobs.slice(0, k).map((d, m) => [updated[d.index]._clientKey, (results[m] as any)?.data?.id ?? d.existingId]));
        setItems((prev) => {
          const next = prev.map((it) => doneKeys.has(it._clientKey) && it.id.startsWith("tmp-") ? { ...it, id: doneKeys.get(it._clientKey)!, _isNew: false } : it);
          itemsRef.current = next;
          return next;
        });
        return failSave("Not saved yet", res.error.message);
      }
      const newId = res.data?.id ?? j.existingId;
      if (j.isNew) {
        idMap[j.tmpId] = newId;
        tmpIdMapRef.current[j.tmpId] = newId;
      }
      updated[j.index] = { ...updated[j.index], id: newId, _isNew: false, _dirty: false };
    }

    const latestItems = itemsRef.current;
    const merged = updated.map((saved) => {
      const latest = latestItems.find((it) => it._clientKey === saved._clientKey);
      if (latest && itemFingerprint(latest) !== itemSnapshots.get(saved._clientKey)) {
        return { ...latest, id: saved.id, _isNew: false, _dirty: true };
      }
      return saved;
    });
    latestItems.forEach((latest) => {
      if (!merged.some((it) => it._clientKey === latest._clientKey)) {
        merged.push(latest);
      }
    });
    itemsRef.current = merged;
    setItems(merged);
    if (headerFingerprint(qRef.current) === headerSnapshot) {
      headerDirtyRef.current = false;
      setHeaderDirty(false);
    }

    // Output Books totals are recalculated on the server from stored lines.
    // Do not overwrite those with quantity/rate values from an older editor tab.
    if (!saveQ.ob_quote_no) {
      const newSubtotal = merged.reduce(
        (s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0),
        0,
      );
      const newDiscount = Math.min(
        Math.max(0, Number(saveQ.discount_amount) || 0),
        newSubtotal,
      );
      const taxable = Math.max(0, newSubtotal - newDiscount);
      const newGst = taxable * ((Number(saveQ.gst_percent) || 0) / 100);
      const newTotal = taxable + newGst;
      // On iOS Safari the request immediately following several item saves can
      // occasionally fail at the transport layer with "TypeError: Load failed".
      // Retrying this idempotent totals update is safe (unlike retrying item
      // inserts, which could create duplicates) and prevents a completed save
      // from being reported as failed because of a brief mobile-network hiccup.
      let totErr: { message: string } | null = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const result = await supabase
          .from("quotations")
          .update({
            subtotal: newSubtotal,
            gst_amount: newGst,
            total: newTotal,
          })
          .eq("id", saveQ.id);
        totErr = result.error;
        if (!totErr) break;

        const transientNetworkError = /load failed|failed to fetch|network(?:error| request)?/i.test(totErr.message);
        if (!transientNetworkError || attempt === 2) break;
        await new Promise((resolve) => window.setTimeout(resolve, 400 * (attempt + 1)));
      }
      if (totErr) return failSave("Total not saved yet", totErr.message);
      setQ((prev) => {
        const next = prev ? { ...prev, subtotal: newSubtotal, gst_amount: newGst, total: newTotal } : prev;
        qRef.current = next;
        return next;
      });
    }

    savingRef.current = false;
    setSaving(false);

    if (canEditPrice) {
      const { data: fresh } = await supabase
        .from("quotations")
        .select("status, advance_amount")
        .eq("id", saveQ.id)
        .maybeSingle();
      if (fresh && fresh.status !== saveQ.status) {
        setQ((prev) => {
          const next = prev ? { ...prev, status: fresh.status } : prev;
          qRef.current = next;
          return next;
        });
        setStatusHistoryKey((k) => k + 1);
      }
    }

    saveFailRef.current = 0;
    setSaveFailCount(0);
    if (!opts.silent) toast({ title: "Saved" });
    return { idMap, savedItems: updated };
  };

  const ensureSaved = async (): Promise<QItem[] | null> => {
    const hasPending = headerDirty || items.some((i) => i._dirty || i._isNew);
    if (!hasPending) return items;
    const result = await saveAll();
    if (!result) return null;
    if (Object.keys(result.idMap).length > 0) {
      setSelectedItemIds((prev) => {
        const next = new Set<string>();
        prev.forEach((id) => next.add(result.idMap[id] ?? id));
        return next;
      });
    }
    return result.savedItems;
  };

  const imageFingerprint = useMemo(
    () => [
      q?.party_name ?? "",
      q?.party_place ?? "",
      q?.party_phone ?? "",
      q?.party_address ?? "",
      q?.site_location_url ?? "",
      q?.quotation_date ?? "",
      q?.expected_delivery_date ?? "",
      q?.gst_percent ?? "",
      q?.discount_amount ?? "",
      q?.advance_amount ?? "",
      q?.notes ?? "",
      q?.terms ?? "",
      q?.show_seal_sign ? 1 : 0,
      q?.salesperson_name ?? "",
      q?.delivery_place ?? "",
      q?.delivery_route_id ?? "",
      "ITEMS",
      ...items.map((it) =>
      [
        it.id,
        it.description ?? "",
        it.item_notes ?? "",
        it.quantity ?? "",
        it.unit_price ?? "",
        it.measurement ?? "",
        it.catalog_text ?? "",
        it.item_image_url ?? "",
        it.measurement_image_url ?? "",
        it.site_photos ?? "",
        it.catalog_image_url ?? "",
        it.sketch_url ?? "",
      ].join("|")
      ),
    ].join("\n"),
    [items, q]
  );
  const lastSavedFingerprintRef = useRef<string>("");
  useEffect(() => {
    if (loading) {
      lastSavedFingerprintRef.current = imageFingerprint;
      return;
    }
    if (imageFingerprint === lastSavedFingerprintRef.current) return;
    const hasSavableItem = items.some(
      (it) =>
        it._dirty &&
        (it.description.trim() ||
          it.item_notes?.trim() ||
          it.item_image_url ||
          it.measurement ||
          it.measurement_image_url ||
          it.catalog_text ||
          it.catalog_image_url ||
          it.sketch_url ||
          it.site_photos ||
          it.product_id),
    );
    const hasPending = hasSavableItem || headerDirty;
    if (!hasPending || saving) return;
    const t = setTimeout(async () => {
      const result = await saveAll({ silent: true });
      if (result) {
        lastSavedFingerprintRef.current = imageFingerprint;
        setLastSavedAt(new Date());
        if (Object.keys(result.idMap).length > 0) {
          setSelectedItemIds((prev) => {
            const next = new Set<string>();
            prev.forEach((id) => next.add(result.idMap[id] ?? id));
            return next;
          });
        }
      }
    }, saveFailRef.current > 0 ? Math.min(30_000, 2000 * 2 ** (saveFailRef.current - 1)) : 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageFingerprint, loading, saving, saveFailCount]);

  const buildPdfData = () => {
    if (!q) return null;
    return {
      quotation_id: q.quotation_id,
      party_name: q.party_name,
      party_place: q.party_place,
      party_phone: q.party_phone,
      party_address: q.party_address,
      quotation_date: new Date(q.quotation_date).toLocaleDateString("en-IN"),
      expected_delivery_date: q.expected_delivery_date ? new Date(q.expected_delivery_date).toLocaleDateString("en-IN") : null,
      gst_percent: q.gst_percent,
      subtotal,
      discount_amount: discountAmount,
      gst_amount: gstAmount,
      total: grandTotal,
      advance_amount: advanceAmount,
      balance_due: balanceDue,
      notes: q.notes,
      terms: q.terms ?? DEFAULT_TERMS,
      show_seal_sign: !!q.show_seal_sign,
      is_po: po,
      items: items.map((it) => ({
        description: it.description,
        item_notes: mergedQuotationItemNotes(q.ob_quote_no, it),
        item_image_url: it.item_image_url,
        measurement: it.measurement,
        measurement_image_url: it.measurement_image_url,
        catalog_text: q.ob_quote_no ? null : it.catalog_text,
        catalog_image_url: it.catalog_image_url,
        fulfillment_route: (it as any).fulfillment_route ?? null,
        stock_decision: (it as any).stock_decision ?? null,
        sketch_url: it.sketch_url,
        site_photos: it.site_photos,
        quantity: it.quantity,
        unit_price: it.unit_price,
        amount: (it.quantity || 0) * (it.unit_price || 0),
      })),
    };
  };

  const SHARE_PDF_OPTIONS = { image: { maxSide: 700, jpegQuality: 0.6 } } as const;

  const buildJpgPages = async (
    mode: "download" | "share" = "download"
  ): Promise<{ blobs: Blob[]; baseName: string } | null> => {
    if (items.length === 0) { toast({ title: "Add at least one item", variant: "destructive" }); return null; }
    const saved = await ensureSaved();
    if (!saved) return null;
    const data = buildPdfData();
    if (!data) return null;
    try {
      const { generateQuotationPdf } = await loadPdfLib();
      const pdfBlob = await generateQuotationPdf(data, mode === "share" ? SHARE_PDF_OPTIONS : undefined);
      const { pdfBlobToJpgPages } = await loadJpgLib();
      const blobs = await pdfBlobToJpgPages(pdfBlob);
      return { blobs, baseName: data.quotation_id };
    } catch (e: any) {
      console.error("Image generation failed:", e);
      toast({ title: "Image generation failed", description: e?.message ?? "An image may be blocked. Re-upload item/measurement images.", variant: "destructive" });
      return null;
    }
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadJpg = async (): Promise<boolean> => {
    const r = await buildJpgPages("download");
    if (!r) return false;
    const isMulti = r.blobs.length > 1;
    r.blobs.forEach((b, i) => {
      const fn = isMulti ? `${r.baseName}_Page${i + 1}.jpg` : `${r.baseName}.jpg`;
      setTimeout(() => downloadBlob(b, fn), i * 250);
    });
    toast({
      title: isMulti ? `${r.blobs.length} images downloaded` : "Image downloaded",
      description: "Check your Downloads folder.",
    });
    return true;
  };

  const downloadPdf = async (): Promise<boolean> => {
    if (items.length === 0) {
      toast({ title: "Add at least one item", variant: "destructive" });
      return false;
    }
    const saved = await ensureSaved();
    if (!saved) return false;
    const data = buildPdfData();
    if (!data) return false;
    try {
      const { generateQuotationPdf } = await loadPdfLib();
      const pdfBlob = await generateQuotationPdf(data);
      downloadBlob(pdfBlob, `${data.quotation_id}.pdf`);
      toast({ title: "PDF downloaded", description: "Check your Downloads folder." });
      return true;
    } catch (e: any) {
      console.error("PDF generation failed:", e);
      toast({
        title: "PDF generation failed",
        description: e?.message ?? "Try again.",
        variant: "destructive",
      });
      return false;
    }
  };

  const saveAndPreview = async () => {
    const result = await saveAll();
    if (!result) return;
    if (result.savedItems.length === 0) return;
    notesWindow.close();
    navigate(`/admin/quotations/${q!.id}/preview`);
  };

  const submitForPricing = async () => {
    if (!q) return;
    if (items.length === 0 || !items.some((i) => i.description.trim())) {
      toast({ title: "Add at least one item before submitting", variant: "destructive" });
      return;
    }
    const result = await saveAll();
    if (!result) return;
    const nowIso = new Date().toISOString();
    const { error: qErr } = await supabase
      .from("quotations")
      .update({ submitted_for_pricing_at: nowIso })
      .eq("id", q.id);
    if (qErr) {
      toast({ title: "Submit failed", description: qErr.message, variant: "destructive" });
      return;
    }
    setQ((prev) => {
      const next = prev ? { ...prev, submitted_for_pricing_at: nowIso } : prev;
      qRef.current = next;
      return next;
    });
    if (q.source_task_id) {
      const { error } = await supabase
        .from("measurement_tasks")
        .update({ status: "completed", completed_at: new Date().toISOString() })
        .eq("id", q.source_task_id);
      if (error) {
        toast({ title: "Couldn't mark task complete", description: error.message, variant: "destructive" });
        return;
      }
    }
    toast({ title: "Submitted for pricing", description: "Office staff have been notified." });
    notesWindow.close();
    navigate("/admin/measurement-tasks");
  };

  const setStatus = async (newStatus: string, opts: { silent?: boolean } = {}) => {
    if (!q || q.status === newStatus) return;
    if (newStatus === "delivered") {
      const { count } = await supabase
        .from("trip_quotations")
        .select("id", { count: "exact", head: true })
        .eq("quotation_id", q.id)
        .not("delivered_at", "is", null);
      if (!count || count === 0) {
        const ok = window.confirm(
          "No trip/driver delivery record exists for this quotation.\n\n" +
            "Marking it delivered here bypasses the trip workflow — route, " +
            "driver, and dispatch details will not be captured.\n\nContinue anyway?",
        );
        if (!ok) return;
      }
    }
    const { error } = await supabase.from("quotations").update({ status: newStatus }).eq("id", q.id);
    if (error) {
      toast({ title: "Status update failed", description: error.message, variant: "destructive" });
      return;
    }
    setQ((prev) => {
      const next = prev ? { ...prev, status: newStatus } : prev;
      qRef.current = next;
      return next;
    });
    setStatusHistoryKey((k) => k + 1);
    if (!opts.silent) toast({ title: `Marked ${statusLabel(newStatus)}` });
  };

  const shareJpgPagesViaWhatsApp = async (
    blobs: Blob[],
    baseName: string,
    phone: string | null,
    message: string,
  ): Promise<"shared" | "fallback"> => {
    const isMulti = blobs.length > 1;
    const files = blobs.map((b, i) =>
      new File(
        [b],
        isMulti ? `${baseName}_Page${i + 1}.jpg` : `${baseName}.jpg`,
        { type: "image/jpeg" },
      ),
    );
    const navAny = navigator as any;
    const cleanPhone = phone ? phone.replace(/[^0-9]/g, "") : "";

    if (navAny.canShare && navAny.canShare({ files })) {
      try {
        await navAny.share({ files, title: baseName, text: message });
        return "shared";
      } catch (e) {
        console.warn("Web Share cancelled/failed, falling back:", e);
      }
    }

    files.forEach((f, idx) => {
      setTimeout(() => downloadBlob(f, f.name), idx * 250);
    });
    toast({
      title: isMulti ? `${files.length} images downloaded` : "Image downloaded",
      description: cleanPhone
        ? "Opening WhatsApp app now. Tap the paperclip and attach the downloaded images in order."
        : undefined,
      duration: 8000,
    });
    if (cleanPhone) {
      setTimeout(() => openWhatsAppApp(cleanPhone, message), 400 + files.length * 250);
    }
    return "fallback";
  };

  const shareWhatsApp = async () => {
    if (!q) return;
    if (!q.party_phone) { toast({ title: "No party phone on file", variant: "destructive" }); return; }
    const r = await buildJpgPages("share");
    if (!r) return;

    const msg = po
      ? `Hi ${q.party_name},\n\nPurchase Order ${q.quotation_id} attached.\nItems: ${items.length}\n\n— Hitech Furniture & Interiors`
      : (() => {
          const balanceLine = advanceAmount > 0
            ? `Total: ${formatINR(grandTotal)}\nAdvance Received: ${formatINR(advanceAmount)}\nBalance Due: ${formatINR(balanceDue)}`
            : `Total: ${formatINR(grandTotal)}`;
          return `Dear ${q.party_name},\n\nPlease find attached our quotation ${q.quotation_id} from Hitech Furniture & Interiors.\n\n${balanceLine}\n\nThank you.`;
        })();

    await shareJpgPagesViaWhatsApp(r.blobs, r.baseName, q.party_phone, msg);
  };

  const shareLink = async () => {
    if (!q) return;
    const msg = po
      ? `Purchase Order ${q.quotation_id} — live document:`
      : `Quotation ${q.quotation_id} — live document (always latest):`;
    await shareLiveLink({
      kind: "quotation",
      rowId: q.id,
      message: msg,
      phone: q.party_phone,
      openWhatsApp: !!q.party_phone,
    });
  };

  const openJobDialog = async () => {
    const saved = await ensureSaved();
    if (!saved) return;
    // Workers and creditors are one list now: assign from the quotation page's creditor screen.
    if (q?.id) { navigate(`/admin/quotations/${q.id}/preview?assign=1`); return; }
    const { data } = await supabase.from("workers").select("id, name, whatsapp_number, trade").eq("is_active", true).order("name");
    setWorkers((data ?? []) as Worker[]);
    setSelectedWorker("");
    setJobNotes("");
    setJobAssignmentKey(crypto.randomUUID());
    if (q?.expected_delivery_date) {
      const [y, m, d] = q.expected_delivery_date.split("-").map(Number);
      const due = new Date(Date.UTC(y, m - 1, d));
      // Worker must hand over 2 days before the customer's delivery date (never the customer date itself).
      due.setUTCDate(due.getUTCDate() - 2);
      const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
      const dueDay = due.toISOString().slice(0, 10);
      setJobDueDate(dueDay < todayIst ? todayIst : dueDay);
    } else {
      setJobDueDate("");
    }
    setJobOpen(true);
  };

  const generateAndSendJob = async (format: "jpg" | "pdf" = "jpg", action: "send" | "download" | "share" = "send") => {
    if (!q) return;
    const worker = selectedWorker ? workers.find((w) => w.id === selectedWorker) : undefined;
    if (!worker) {
      toast({ title: "Select a worker", description: "Choose the worker first. The job will be added to that worker automatically.", variant: "destructive" });
      return;
    }

    const chosenItems = items.filter((it) => {
      if (!selectedItemIds.has(it.id) || it._isNew) return false;
      const readyQty = Math.min(Number(it.quantity ?? 0), Math.max(0, Number(it.ready_stock_qty ?? (it.fulfillment_route === "ready_stock" ? it.quantity : 0))));
      const customQty = Math.max(0, Number(it.quantity ?? 0) - readyQty);
      return customQty > 0 && Number(itemWorkMap[it.id]?.assigned ?? 0) === 0;
    });
    if (chosenItems.length === 0) {
      toast({ title: "No customize item selected", description: "Select only items that still need customization.", variant: "destructive" });
      return;
    }

    setGeneratingJob(true);
    try {
      const assignmentKey = jobAssignmentKey ?? crypto.randomUUID();
      setJobAssignmentKey(assignmentKey);

      const db = supabase as any;
      const { data: existingJob } = await db
        .from("job_work_orders")
        .select("id")
        .eq("client_assignment_key", assignmentKey)
        .maybeSingle();

      if (!existingJob?.id) {
        const { error: jobError } = await db.from("job_work_orders").insert({
          quotation_id: q.id,
          worker_id: worker.id,
          item_ids: chosenItems.map((c) => c.id),
          notes: jobNotes || null,
          due_at: jobDueDate ? new Date(`${jobDueDate}T18:00:00+05:30`).toISOString() : null,
          created_by: user?.id ?? null,
          client_assignment_key: assignmentKey,
        });

        if (jobError && !/duplicate|unique/i.test(jobError.message || "")) {
          toast({ title: "Failed to assign job", description: jobError.message, variant: "destructive" });
          return;
        }
      }

      await load({ silent: true });

      const { generateJobWorkPdf } = await loadPdfLib();
      const pdfBlob = await generateJobWorkPdf({
        quotation_id: q.quotation_id,
        customer_name: q.party_name,
        customer_place: q.party_place,
        worker_name: worker.name,
        date: new Date().toLocaleDateString("en-IN"),
        required_by: jobDueDate ? new Date(`${jobDueDate}T12:00:00`).toLocaleDateString("en-IN") : null,
        notes: jobNotes || null,
        items: chosenItems.map((it) => ({
          description: it.description,
          item_notes: it.item_notes,
          item_image_url: it.item_image_url,
          measurement: it.measurement,
          measurement_image_url: it.measurement_image_url,
          catalog_text: it.catalog_text,
          catalog_image_url: it.catalog_image_url,
          fulfillment_route: (it as any).fulfillment_route ?? null,
          stock_decision: (it as any).stock_decision ?? null,
          sketch_url: it.sketch_url,
          site_photos: it.site_photos,
          quantity: Math.max(
            0,
            Number(it.quantity ?? 0) -
              Math.min(Number(it.quantity ?? 0), Math.max(0, Number(it.ready_stock_qty ?? (it.fulfillment_route === "ready_stock" ? it.quantity : 0)))),
          ),
        })),
      }, format === "jpg" ? SHARE_PDF_OPTIONS : undefined);

      const baseFilename = `JobWork-${q.quotation_id}-${worker.name.replace(/\s+/g, "_")}`;
      const dueLine = jobDueDate ? `\nRequired by: ${new Date(`${jobDueDate}T12:00:00`).toLocaleDateString("en-IN")}` : "";
      const noteLine = jobNotes.trim() ? `\nNote: ${jobNotes.trim()}` : "";
      const msg = `Hi ${worker.name},\n\nNew job work assigned.\nCustomer: ${q.party_name}\nPlace: ${q.party_place}\nQuotation: ${q.quotation_id}\nItems: ${chosenItems.length}${dueLine}${noteLine}\n\n— Hitech Furniture & Interiors`;

      if (action === "download") {
        if (format === "pdf") {
          downloadBlob(pdfBlob, `${baseFilename}.pdf`);
        } else {
          const { pdfBlobToJpgPages } = await loadJpgLib();
          const blobs = await pdfBlobToJpgPages(pdfBlob);
          blobs.forEach((blob, index) => {
            setTimeout(
              () => downloadBlob(blob, `${baseFilename}${blobs.length > 1 ? `-${index + 1}` : ""}.jpg`),
              index * 300,
            );
          });
        }
        toast({ title: "Job assigned & file downloaded", description: `Added to ${worker.name}'s work list.` });
      } else if (action === "share") {
        if (format === "pdf") {
          await shareFilesNative([pdfBlob], baseFilename, msg, "pdf");
        } else {
          const { pdfBlobToJpgPages } = await loadJpgLib();
          const blobs = await pdfBlobToJpgPages(pdfBlob);
          await shareFilesNative(blobs, baseFilename, msg, "jpg");
        }
        toast({ title: "Job assigned & ready to share", description: `Added to ${worker.name}'s work list.` });
      } else if (format === "pdf") {
        downloadBlob(pdfBlob, `${baseFilename}.pdf`);
        toast({ title: "Job assigned", description: `Added to ${worker.name}'s work list and PDF downloaded.` });
      } else {
        const { pdfBlobToJpgPages } = await loadJpgLib();
        const blobs = await pdfBlobToJpgPages(pdfBlob);
        await shareJpgPagesViaWhatsApp(blobs, baseFilename, worker.whatsapp_number, msg);
        toast({ title: "Job assigned & sent", description: `Added to ${worker.name}'s work list.` });
      }

      setJobOpen(false);
      setSelectedItemIds(new Set());
      setJobAssignmentKey(null);
      await load({ silent: true });
    } catch (e: any) {
      console.error("Job assignment/file generation failed:", e);
      toast({ title: "Job failed", description: e?.message ?? "Try again.", variant: "destructive" });
    } finally {
      setGeneratingJob(false);
    }
  };

  const toggleItemSelect = (id: string, checked: boolean) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      checked ? next.add(id) : next.delete(id);
      return next;
    });
  };

  if (loading || !q) {
    return (
      <AdminShell>
        <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
      </AdminShell>
    );
  }

  const bypassStage = Number((q as any).pipeline_stage ?? 1);
  const bypassStatus = normalizeStatus(q.status);
  // Pipeline map arrows (admin can switch these routes off).
  const routeMeasure = pipeRoutes.isOn("quote_measurement");
  const routeCreditor = pipeRoutes.isOn("order_creditor");
  const canReject = canEditPrice && bypassStatus !== "rejected" && bypassStatus !== "delivered" && bypassStage <= 3 && pipeRoutes.isOn("quote_reject");
  const canBypass = canEditPrice && bypassStage <= 3 && bypassStatus !== "rejected" && pipeRoutes.isOn("order_jump");
  const pushToStage = async (target: 4 | 5 | 6, label: string) => {
    const ok = window.confirm(`Push this quotation directly to ${label}?`);
    if (!ok) return;
    const { error } = await supabase.rpc("override_advance_quotation", {
      _quotation_id: q.id,
      _target_stage: target,
    });
    if (error) {
      toast({ title: "Override failed", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: `Sent to ${label}` });
    const { data: fresh } = await supabase
      .from("quotations").select("status, pipeline_stage")
      .eq("id", q.id).maybeSingle();
    if (fresh) setQ((prev) => prev ? { ...prev, status: fresh.status, ...(fresh as any) } : prev);
    setStatusHistoryKey((k) => k + 1);
  };
  const closeRemainingItem = async (item: QItem) => {
    const remaining = Math.max(
      0,
      Number(item.quantity || 0) - Number(item.ordered_qty || 0) - Number(item.cancelled_qty || 0),
    );
    if (remaining <= 0) return;

    const reason = window.prompt(
      `Close the remaining ${remaining} qty of "${item.description || "this item"}"?\n\nEnter reason (required):`,
      "",
    );
    if (reason === null) return;
    if (!reason.trim()) {
      toast({ title: "Reason is required", variant: "destructive" });
      return;
    }

    const { data, error } = await (supabase as any).rpc("cancel_quotation_item_remaining", {
      _item_id: item.id,
      _reason: reason.trim(),
    });

    if (error || !data?.ok) {
      const message =
        data?.error === "active_job_exists" || data?.error === "job_exists"
          ? "A production/job assignment already exists for this item. Cancel or resolve that job before closing the remaining quantity."
          : data?.error === "item_already_dispatched_or_delivered"
            ? "Dispatched or delivered items cannot be closed here."
            : data?.error === "quotation_locked"
              ? "This quotation is already rejected or delivered."
              : data?.error || error?.message;
      toast({ title: "Could not close remaining quantity", description: message, variant: "destructive" });
      return;
    }

    await load({ silent: true });
    setStatusHistoryKey((k) => k + 1);
    toast({ title: "Remaining quantity closed", description: `${remaining} qty kept out of future order conversion.` });
  };

  const reopenCancelledItem = async (item: QItem) => {
    const cancelled = Number(item.cancelled_qty || 0);
    if (cancelled <= 0) return;

    const ok = window.confirm(
      `Reopen ${cancelled} cancelled qty of "${item.description || "this item"}"?\n\nIt will become available for later order conversion again.`,
    );
    if (!ok) return;

    const { data, error } = await (supabase as any).rpc("reopen_quotation_item_cancelled", {
      _item_id: item.id,
      _reason: "Reopened from quotation editor",
    });

    if (error || !data?.ok) {
      const message =
        data?.error === "item_already_dispatched_or_delivered"
          ? "Dispatched or delivered items cannot be reopened."
          : data?.error === "quotation_locked"
            ? "This quotation is already rejected or delivered."
            : data?.error || error?.message;
      toast({ title: "Could not reopen item", description: message, variant: "destructive" });
      return;
    }

    await load({ silent: true });
    setStatusHistoryKey((k) => k + 1);
    toast({ title: "Cancelled quantity reopened", description: `${cancelled} qty is open for conversion again.` });
  };

  const confirmToOrder = async () => {
    if (!q || !canEditPrice) return;
    const saved = await ensureSaved();
    if (!saved || saved.length === 0) {
      toast({ title: "Add and save at least one quotation item first", variant: "destructive" });
      return;
    }
    if (!q.delivery_route_id) {
      toast({
        title: "ഡെലിവറി റൂട്ട് തിരഞ്ഞെടുക്കുക",
        description: "ഓർഡർ കൺഫേം ചെയ്യുന്നതിന് മുമ്പ് Delivery place / route സെറ്റ് ചെയ്യണം (ഡെലിവറി ഗ്രൂപ്പിങ്ങിന് വേണ്ടി).",
        variant: "destructive",
      });
      return;
    }

    const photoProblem = await photoGateMessage(q.id);
    if (photoProblem) {
      toast({ title: "Photo ഇല്ലാതെ order confirm ചെയ്യാൻ പറ്റില്ല", description: photoProblem, variant: "destructive" });
      return;
    }

    const shortage = await stockShortageMessage(q.id);
    if (shortage && !window.confirm(shortage)) return;

    const ok = window.confirm(
      "Customer accepted this quotation?\n\nThis will confirm the quotation and move the SAME record to the existing Order / OPS stage."
    );
    if (!ok) return;

    const { data, error } = await (supabase as any).rpc("confirm_quotation_to_order", {
      _quotation_id: q.id,
    });
    if (error || !data?.ok) {
      toast({
        title: "Could not confirm quotation",
        description: routeErrorText(data?.error) ?? (data?.error === "no_orderable_items"
          ? "All quotation quantities are already closed/cancelled. Reopen an item before confirming the order."
          : data?.error || error?.message),
        variant: "destructive",
      });
      return;
    }

    setQ((prev) => {
      const next = prev ? {
        ...prev,
        status: data.status ?? "finalized",
        commercial_status: data.commercial_status ?? "confirmed",
        pipeline_stage: data.pipeline_stage ?? 3,
        confirmed_at: data.confirmed_at ?? prev.confirmed_at,
      } as Quotation : prev;
      qRef.current = next;
      return next;
    });
    setStatusHistoryKey((k) => k + 1);
    toast({
      title: data.already_confirmed ? "Order already confirmed" : "Quotation confirmed",
      description: "Moved to the existing Order / OPS pipeline. No duplicate record was created.",
    });
  };

  const handleReject = async () => {
    const ok = window.confirm("Reject this quotation? This cancels the order.");
    if (!ok) return;
    const { error } = await supabase.rpc("reject_quotation", { _quotation_id: q.id });
    if (error) {
      toast({ title: "Reject failed", description: error.message, variant: "destructive" });
      return;
    }
    setQ((prev) => prev ? { ...prev, status: "rejected" } : prev);
    setStatusHistoryKey((k) => k + 1);
    toast({ title: "Marked Rejected" });
  };
  const pushToSelectValueChange = (v: string) => {
    if (v === "production") pushToStage(4, "Production");
    else if (v === "warehouse") pushToStage(5, "Warehouse");
    else if (v === "logistics") pushToStage(6, "Logistics");
  };

  const formBody = (
      <div className="-mx-2 -my-2 rounded-xl bg-white p-3 text-foreground shadow-card-soft sm:-mx-4 sm:-my-4 sm:p-5">
      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[0.055] to-background p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <Button variant="outline" size="sm" asChild className="h-10 shrink-0 px-2.5 sm:h-9">
            <Link to="/admin/quotations" aria-label="Back to quotations">
              <ArrowLeft className="h-4 w-4 sm:mr-1" />
              <span className="hidden sm:inline">Back</span>
            </Link>
          </Button>
          <div className="min-w-0 flex-1">
            <p className="mb-0.5 truncate font-mono text-[11px] text-muted-foreground">{q.quotation_id}</p>
            <h1 className="truncate font-display text-lg font-semibold leading-tight sm:text-xl">
              {titleCaseTrim(q.party_name)} <span className="text-muted-foreground font-normal">· {q.party_place}</span>
            </h1>
            {(() => {
              const stage = (Number((q as any).pipeline_stage ?? 1) as PipelineStage);
              const def = STAGE_DEFS[stage] ?? STAGE_DEFS[1];
              const status = normalizeStatus(q.status);
              const sub = status === "rejected"
                ? "Rejected"
                : stage === 1
                  ? (q.is_direct_order ? "Direct" : q.source_task_id ? "Consultations" : items.some((i) => (i.fulfillment_route ?? "ready_stock") === "custom") ? "Custom Products" : "Leads")
                  : null;
              return (
                <Badge variant="outline" className={`mt-1 sm:hidden ${status === "rejected" ? "border-destructive/40 bg-destructive/10 text-destructive" : stageToneClasses(def.tone)}`}>
                  {status === "rejected" ? "Rejected" : def.label}{sub && status !== "rejected" ? ` · ${sub}` : ""}
                </Badge>
              );
            })()}
          </div>
          {(() => {
            const stage = (Number((q as any).pipeline_stage ?? 1) as PipelineStage);
            const def = STAGE_DEFS[stage] ?? STAGE_DEFS[1];
            const status = normalizeStatus(q.status);
            const sub = status === "rejected"
              ? null
              : stage === 1
                ? (q.is_direct_order ? "Direct" : q.source_task_id ? "Consultations" : items.some((i) => (i.fulfillment_route ?? "ready_stock") === "custom") ? "Custom Products" : "Leads")
                : null;
            return (
              <Badge variant="outline" className={`hidden shrink-0 sm:inline-flex ${status === "rejected" ? "border-destructive/40 bg-destructive/10 text-destructive" : stageToneClasses(def.tone)}`}>
                {status === "rejected" ? "Rejected" : def.label}{sub ? ` · ${sub}` : ""}
              </Badge>
            );
          })()}
          {canEditPrice && <div className="sm:hidden"><AttachedNotesButton quotationId={q.id} /></div>}
          {(isAdmin || canEditPrice) && q.status !== "delivered" && q.status !== "rejected" && isOrderConfirmed({ status: q.status ?? null, commercial_status: (q as { commercial_status?: string | null }).commercial_status ?? null }) && (
            <div className="shrink-0">
              <MarkDeliveredButton quotationId={q.id} onDone={() => void load({ silent: true })} />
            </div>
          )}
          {isOfficeStaff && q.status !== "delivered" && q.status !== "rejected" && items.some((i) => i.fulfillment_route === "custom" || (i as { stock_decision?: string | null }).stock_decision === "custom") && isOrderConfirmed({ status: q.status ?? null, commercial_status: (q as { commercial_status?: string | null }).commercial_status ?? null }) && (
            <Button asChild size="sm" variant="outline" className="shrink-0">
              <Link to={`/admin/supplier-orders?q=${q.id}`}><Truck className="mr-1 h-4 w-4" aria-hidden="true" />Supplier orders</Link>
            </Button>
          )}
          {(q as { ob_quote_no?: string | null }).ob_quote_no && (
            <Badge variant="outline" className="shrink-0 border-sky-300 bg-sky-50 text-sky-800" title="Items, quantity and rate come from Output Books. Change them there; photos, measurement and follow-up stay here.">
              Output Books {(q as { ob_quote_no?: string | null }).ob_quote_no} · edit items there
            </Badge>
          )}
          {q.status === "delivered" && (
            <Badge className="shrink-0 bg-emerald-600 text-white hover:bg-emerald-600">✓ Delivered{(q as { delivered_at?: string | null }).delivered_at ? ` · ${new Date((q as { delivered_at?: string | null }).delivered_at!).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}</Badge>
          )}
        </div>

        {!po && <QuotationJourney q={q as any} />}
        {!po && <QuotationOrigin quotationId={q.id} />}
        <QuotationFlowLinks quotationId={q.id} />

        <div className="hidden flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-background/80 p-2 shadow-sm sm:flex">
          <Button className="shrink-0" onClick={saveAndPreview} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Save
          </Button>
          {canEditPrice && bypassStatus === "drafted" && bypassStage < 3 && !po && (
            <Button
              size="sm"
              className="h-8 shrink-0 bg-emerald-600 text-white hover:bg-emerald-700"
              onClick={confirmToOrder}
              disabled={saving}
            >
              <CheckCircle2 className="mr-2 h-4 w-4" />Confirm & Convert to Order
            </Button>
          )}
          {isFieldOnly && q.source_task_id && !submittedForPricing && (
            <Button onClick={submitForPricing} disabled={saving} variant="default" className="shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white">
              <CheckCircle2 className="mr-2 h-4 w-4" />Submit for pricing
            </Button>
          )}
          {canEditPrice && (
            <>
              <span className="mx-1 h-6 w-px bg-border" aria-hidden />
              <DownloadShareMenu
                onPdf={downloadPdf}
                onJpg={downloadJpg}
                onShareLink={shareLink}
                pdfTooltip="PDF — full quotation for customer"
                jpgTooltip="JPG — high-res images for WhatsApp"
              />
              <Button variant="outline" className="shrink-0" onClick={shareWhatsApp}><MessageCircle className="mr-2 h-4 w-4 text-primary" />WhatsApp</Button>
              {routeCreditor && <Button variant="secondary" className="shrink-0" onClick={openJobDialog}><HardHat className="mr-2 h-4 w-4" />Assign job · Creditor</Button>}
              <AttachedNotesButton quotationId={q.id} />
            </>
          )}
          {(canEditPrice || canBypass || canReject) && (
            <div className="ml-auto">
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" className="shrink-0">
                    <ChevronDown className="mr-1.5 h-4 w-4" />Order actions
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {canEditPrice && routeMeasure && (
                    <>
                      <DropdownMenuLabel>Measurement</DropdownMenuLabel>
                      <DropdownMenuItem onSelect={async () => { const saved = await ensureSaved(); if (saved) { setMeasurementItems(saved); setMeasurementOpen(true); } }}>
                        <Ruler className="mr-2 h-4 w-4" />Assign measurement
                      </DropdownMenuItem>
                    </>
                  )}
                  {canBypass && (
                    <>
                      {canEditPrice && <DropdownMenuSeparator />}
                      <DropdownMenuLabel>Move order to</DropdownMenuLabel>
                      <DropdownMenuItem onSelect={() => pushToSelectValueChange("production")}>→ Production</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => pushToSelectValueChange("warehouse")}>→ Warehouse</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => pushToSelectValueChange("logistics")}>→ Logistics</DropdownMenuItem>
                    </>
                  )}
                  {canReject && (
                    <>
                      {(canEditPrice || canBypass) && <DropdownMenuSeparator />}
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => handleReject()}>
                        Reject quotation
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
      </div>

      {canEditPrice && submittedForPricing && normalizeStatus(q.status) === "drafted" && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <div className="text-sm">
            <p className="font-medium text-foreground">Measurement complete — OPS: In-Progress</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Field staff submitted measurements and items. Add unit prices, GST and any extra notes, then save.</p>
          </div>
        </div>
      )}

      <div className="mb-5">
      <SectionCard
        step={1}
        title={po ? "Purchase order details" : "Party & quotation details"}
        hint="Fill the customer details first, then add items below."
        actions={
          (partyEditing ?? !(q.party_name && q.party_place)) ? (
          <ContactPicker
            label="From Contacts"
            onPick={({ name, tel, place, address }) =>
              updateHeader({
                party_name: name || q.party_name,
                party_phone: tel || q.party_phone || "",
                party_place: place || q.party_place,
                party_address: address || q.party_address || "",
              })
            }
          />
          ) : (
            <Button type="button" size="sm" variant="outline" onClick={() => setPartyEditing(true)}>
              <Pencil className="mr-1.5 h-3.5 w-3.5" />Edit
            </Button>
          )
        }
      >
        {!(partyEditing ?? !(q.party_name && q.party_place)) ? (
          <button
            type="button"
            onClick={() => setPartyEditing(true)}
            className="grid w-full gap-x-6 gap-y-2 p-4 text-left text-sm sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="min-w-0"><p className="text-[11px] text-muted-foreground">{po ? "Supplier" : "Customer"}</p><p className="truncate font-semibold">{titleCaseTrim(q.party_name)}</p></div>
            <div className="min-w-0"><p className="text-[11px] text-muted-foreground">Place · Phone</p><p className="truncate">{q.party_place}{q.party_phone ? ` · ${q.party_phone}` : ""}</p></div>
            <div className="min-w-0"><p className="text-[11px] text-muted-foreground">Date · Delivery</p><p className="truncate">{q.quotation_date ? new Date(q.quotation_date).toLocaleDateString("en-IN") : "—"} · {q.expected_delivery_date ? new Date(q.expected_delivery_date).toLocaleDateString("en-IN") : "—"}</p></div>
            {q.site_location_url?.trim() && (
              <a
                href={/^https?:\/\//i.test(q.site_location_url.trim()) ? q.site_location_url.trim() : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q.site_location_url.trim())}`}
                target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}
                className="inline-flex w-fit items-center gap-1 rounded-full border border-primary/30 bg-primary/5 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/10"
              ><MapPin className="h-3.5 w-3.5" />Site location</a>
            )}
            {!po && <div className="min-w-0"><p className="text-[11px] text-muted-foreground">Salesperson · Route</p><p className={`truncate ${q.delivery_route_id ? "" : "text-amber-700"}`}>{q.salesperson_name || "—"} · {q.delivery_place || (q.delivery_route_id ? "Set" : "Route not set")}</p></div>}
          </button>
        ) : (
        <div
          className="grid gap-6 p-4 md:grid-cols-2"
          onKeyDown={(e) => handleEnterAsNext(e, () => { if (!saving) saveAndPreview(); })}
        >
          <div className="space-y-3">
            <GroupTitle>{po ? "Worker / supplier" : "Customer"}</GroupTitle>
            <div className="space-y-1.5"><Label>{po ? "Worker / Supplier *" : "Party name *"}</Label><Input className="h-11" value={q.party_name} onChange={(e) => updateHeader({ party_name: e.target.value })} onBlur={(e) => updateHeader({ party_name: toTitleCase(e.target.value) })} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label>Place *</Label><Input className="h-11" value={q.party_place} onChange={(e) => updateHeader({ party_place: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Phone</Label><Input className="h-11" inputMode="tel" value={q.party_phone ?? ""} onChange={(e) => updateHeader({ party_phone: e.target.value })} /></div>
            </div>
            <div className="space-y-1.5"><Label>Address</Label><Textarea rows={2} value={q.party_address ?? ""} onChange={(e) => updateHeader({ party_address: e.target.value })} /></div>
            <div className="space-y-1.5">
              <Label>Site / house location link</Label>
              <div className="flex gap-2">
                <Input className="h-11 flex-1" inputMode="url" placeholder="Paste Google Maps link" value={q.site_location_url ?? ""} onChange={(e) => updateHeader({ site_location_url: e.target.value })} />
                {q.site_location_url?.trim() && (
                  <Button type="button" variant="outline" className="h-11 px-3" asChild>
                    <a href={/^https?:\/\//i.test(q.site_location_url.trim()) ? q.site_location_url.trim() : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q.site_location_url.trim())}`} target="_blank" rel="noopener noreferrer" aria-label="Open location"><MapPin className="h-4 w-4" /></a>
                  </Button>
                )}
              </div>
            </div>
          </div>
          <div className="space-y-3 md:border-l md:border-border md:pl-6">
            <GroupTitle>{po ? "PO info" : "Quotation info"}</GroupTitle>
            <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label>{po ? "PO date" : "Quotation date"}</Label><Input className="h-11" type="date" value={q.quotation_date} onChange={(e) => updateHeader({ quotation_date: e.target.value })} /></div>
          <div className="space-y-1.5"><Label>Delivery date</Label><Input className="h-11" type="date" value={q.expected_delivery_date ?? ""} onChange={(e) => updateHeader({ expected_delivery_date: e.target.value || null })} /></div>
            </div>
          {!po && (
            <div className="space-y-1.5">
              <Label>Salesperson / Staff name</Label>
              <div className="flex gap-2">
                <SearchableSelect
                  className="h-11 flex-1"
                  value={q.salesperson_name ?? ""}
                  onChange={(v) => updateHeader({ salesperson_name: v })}
                  options={staffOptions.map((s) => ({ value: s, label: s }))}
                  placeholder="Select salesperson…"
                  emptyText="No staff found"
                />
                {q.salesperson_name ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={() => updateHeader({ salesperson_name: "" })}
                  >
                    Clear
                  </Button>
                ) : null}
              </div>
            </div>
          )}
          {!po && (
            <div className="sm:col-span-2 md:col-span-3">
              <DeliveryRoutePicker
                place={q.delivery_place ?? ""}
                routeId={q.delivery_route_id ?? null}
                onChange={(v) => updateHeader({ delivery_place: v.place || null, delivery_route_id: v.routeId })}
              />
            </div>
          )}
          </div>
          {q.party_name && q.party_place && (
            <div className="flex justify-end md:col-span-2">
              <Button type="button" size="sm" onClick={() => setPartyEditing(false)}>Done</Button>
            </div>
          )}
        </div>
        )}
      </SectionCard>

      <ItemsDropZone>
      <SectionCard
        step={2}
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span>Items ({items.length})</span>
            {items.length > 0 && (() => {
              const delivered = items.filter((i) => !!i.delivered_at).length;
              const dispatched = items.filter((i) => !!i.dispatched_at && !i.delivered_at).length;
              const pending = items.length - delivered - dispatched;
              return (
                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                  {delivered}/{items.length} delivered
                  {dispatched > 0 && <span className="text-sky-700 dark:text-sky-300">· {dispatched} in transit</span>}
                  {pending > 0 && <span>· {pending} pending</span>}
                </span>
              );
            })()}
          </span>
        }
        hint="Add each product, then set quantity and rate. Tap Details on a row for stock, delivery and attachments."
        actions={
          <>
            <Button type="button" size="sm" onClick={(e) => { e.preventDefault(); addBlankItem(); }}>
              <Plus className="mr-1.5 h-4 w-4" />Add item
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={openProductPicker}>
              <Package className="mr-1.5 h-4 w-4" />From catalog
            </Button>
            <Button
              type="button"
              size="sm"
              variant={dndOpen ? "default" : "outline"}
              className="hidden sm:inline-flex"
              onClick={() => setDndOpen((o) => !o)}
              title="Split-view catalog: drag products straight into this list"
            >
              <Columns2 className="mr-1.5 h-4 w-4" />Drag &amp; drop
            </Button>
            <Button type="button" size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => setLivePreviewOpen(true)} title="Live invoice preview">
              <FileText className="mr-1.5 h-4 w-4" />Preview
            </Button>
          </>
        }
      >
        <div className="space-y-3 p-2 sm:p-4">
          {items.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">No items yet. Tap "Add item" to begin.</p>
          )}
          {items.length > 0 && (
            <div className="hidden sm:grid grid-cols-[40px_minmax(0,1fr)_80px_120px_120px_88px] gap-2 rounded-md border bg-muted/50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span>#</span>
              <span>Item / Description</span>
              <span className="text-right">Qty</span>
              {showPricing && <span className="text-right">Rate (₹)</span>}
              {showPricing && <span className="text-right">Amount</span>}
              {!showPricing && <span />}
              {!showPricing && <span />}
              <span className="text-right">Actions</span>
            </div>
          )}
          {items.map((it, idx) => (
            <div key={it._clientKey} data-item-id={it.id} className={`overflow-hidden rounded-lg border bg-card shadow-sm transition-colors ${expandedItemId === it.id ? "border-primary/50 ring-1 ring-primary/20" : "border-border hover:border-primary/40"}`}>
              {canEditPrice && !it._isNew && (() => {
                const readyQty = Math.min(Number(it.quantity ?? 0), Math.max(0, Number(it.ready_stock_qty ?? (it.fulfillment_route === "ready_stock" ? it.quantity : 0))));
                const customQty = Math.max(0, Number(it.quantity ?? 0) - readyQty);
                const alreadyAssigned = Number(itemWorkMap[it.id]?.assigned ?? 0);
                const canAssign = customQty > 0 && alreadyAssigned === 0;
                if (!canAssign) return null;
                return (
                  <label className={`flex items-center gap-2 border-b border-border px-3 py-1.5 text-xs ${
                    canAssign ? "cursor-pointer bg-violet-500/[0.07]" : "cursor-default bg-muted/30 text-muted-foreground"
                  }`}>
                    <Checkbox
                      checked={selectedItemIds.has(it.id)}
                      disabled={!canAssign}
                      onCheckedChange={(v) => toggleItemSelect(it.id, !!v)}
                      aria-label={`Select item ${idx + 1} for job work`}
                    />
                    {canAssign
                      ? `Customize job · Qty ${customQty}`
                      : customQty === 0
                        ? "Ready stock · No job required"
                        : "Already assigned to worker"}
                  </label>
                );
              })()}
              <div className="flex flex-col gap-2 px-2 py-2 sm:grid sm:grid-cols-[40px_minmax(0,1fr)_80px_120px_120px_88px] sm:items-center sm:px-3">
                <div className="flex items-start gap-2 sm:contents">
                <div className="flex shrink-0 flex-row items-center gap-1 sm:flex-col sm:justify-center">
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">{idx + 1}</span>
                  {it.product_id && <Badge variant="outline" className="px-1 py-0 text-[9px] leading-none">Cat</Badge>}
                  {it.bundle_id && <Badge className="px-1 py-0 text-[9px] leading-none bg-violet-600 hover:bg-violet-600">Bundle</Badge>}
                </div>
                <div className="min-w-0 space-y-2">
                  <AutoSuggestInput
                    value={it.description}
                    onChange={(v) => updateItem(it.id, { description: v })}
                    onBlur={() => updateItem(it.id, { description: toTitleCase(it.description) })}
                    placeholder="Item name — type to search catalog"
                    inputClassName="h-10 border-transparent bg-muted/50 font-medium focus-visible:bg-background"
                    fetchSuggestions={(query) => {
                      const qq = query.toLowerCase();
                      return products
                        .filter((p) => p.product_name.toLowerCase().includes(qq) || p.product_code.toLowerCase().includes(qq))
                        .map<Suggestion<Product>>((p) => ({
                          label: `${p.product_name} (${p.product_code})`,
                          sub: formatINR(p.offer_price ?? p.mrp ?? 0),
                          image: p.product_images?.[0]?.image_url ?? p.primary_image_url ?? null,
                          data: p,
                        }));
                    }}
                    onPick={(s) => {
                      const p = s.data as Product;
                      if (!p) return;
                      updateItem(it.id, {
                        description: `${p.product_name} (${p.product_code})`,
                        item_image_url: p.product_images?.[0]?.image_url ?? p.primary_image_url ?? it.item_image_url,
                        catalog_text: q.ob_quote_no && !it._isNew ? it.catalog_text : (p.product_code ?? it.catalog_text ?? "").toUpperCase(),
                        unit_price: canEditPrice && !it.ob_line_key && !(q.ob_quote_no && !it._isNew) ? Number(p.offer_price ?? p.mrp ?? it.unit_price) : it.unit_price,
                        product_id: p.id,
                      });
                    }}
                  />
                  {q.ob_quote_no && it.catalog_text?.trim() && (
                    <div className="rounded-md border bg-muted/40 px-2 py-1.5 text-sm">
                      <span className="block text-xs font-medium text-muted-foreground">Output Books item note</span>
                      <p className="whitespace-pre-wrap">{it.catalog_text}</p>
                    </div>
                  )}
                  {(it.item_notes || noteOpenIds.has(it._clientKey)) ? (
                  <Textarea
                    rows={2}
                    autoFocus={!it.item_notes}
                    className="min-h-[44px] border-transparent bg-muted/50 text-sm focus-visible:bg-background"
                    value={it.item_notes ?? ""}
                    onChange={(e) => updateItem(it.id, { item_notes: e.target.value || null })}
                    placeholder="Size, colour, finish, customer notes"
                  />
                  ) : (
                    <button
                      type="button"
                      data-enter-skip
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary"
                      onClick={() => setNoteOpenIds((prev) => new Set(prev).add(it._clientKey))}
                    >
                      <StickyNote className="h-3.5 w-3.5" />Add note (size, colour…)
                    </button>
                  )}
                  <div data-enter-skip className="pt-1">
                    <QuotationItemMediaStack
                      item={it}
                      onChange={(patch) => updateItem(it.id, patch)}
                      disabled={fieldReadOnly}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[10px]">
                    {it.stock_decision && (
                      <span className={`rounded-full border px-1.5 py-0.5 font-semibold ${
                        it.stock_decision === "custom"
                          ? "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300"
                          : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      }`}>
                        {it.stock_decision === "custom" ? "Customize" : "Ready Stock"}
                      </span>
                    )}
                  {Number(it.ordered_qty ?? 0) < Number(it.quantity ?? 0) && (
                    <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                      Open {Math.max(0, Number(it.quantity ?? 0) - Number(it.ordered_qty ?? 0) - Number(it.cancelled_qty ?? 0))}
                    </span>
                  )}
                  {it.delivered_at && <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">✓ Delivered</span>}
                    {!it.delivered_at && it.dispatched_at && <span className="rounded-full border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 font-semibold text-sky-700 dark:text-sky-300">In transit</span>}
                  </div>
                </div>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:hidden">
                  <label className="flex flex-col gap-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Qty</span>
                    <Input
                      className="h-10 text-right"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      value={it.quantity || ""}
                      readOnly={Boolean(it.ob_line_key || (q.ob_quote_no && !it._isNew))}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const n = raw === "" ? 0 : Math.max(1, Math.floor(Number(raw)));
                        updateItem(it.id, { quantity: Number.isFinite(n) ? n : 1 });
                      }}
                      onFocus={(e) => e.currentTarget.select()}
                      onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
                      placeholder="1"
                    />
                  </label>
                  {showPricing ? (
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Rate</span>
                      <Input
                        className="h-10 text-right"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step="0.01"
                        value={it.unit_price || ""}
                        readOnly={Boolean(it.ob_line_key || (q.ob_quote_no && !it._isNew))}
                        onChange={(e) => updateItem(it.id, { unit_price: Number(e.target.value) || 0 })}
                        disabled={!canEditPrice}
                        onFocus={(e) => e.currentTarget.select()}
                        onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
                        placeholder="0"
                      />
                    </label>
                  ) : <span />}
                  {showPricing ? (
                    <label className="flex flex-col gap-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Amount</span>
                      <div className="flex h-10 items-center justify-end rounded-md border bg-primary/5 px-2 font-mono text-sm font-semibold text-primary">
                        {((Number(it.quantity) || 0) * (Number(it.unit_price) || 0)) > 0
                          ? formatINR((Number(it.quantity) || 0) * (Number(it.unit_price) || 0))
                          : <span className="font-normal text-muted-foreground">—</span>}
                      </div>
                    </label>
                  ) : <span />}
                </div>

                <div className="flex items-center justify-end gap-1 sm:hidden" data-enter-skip>
                  <Button
                    type="button"
                    size="sm"
                    variant={expandedItemId === it.id ? "secondary" : "outline"}
                    className="h-9 px-3 text-[11px]"
                    onClick={() => setExpandedItemId((cur) => (cur === it.id ? null : it.id))}
                  >
                    {expandedItemId === it.id ? "Close" : "Details"}
                  </Button>
                  <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => removeItem(it)} data-enter-skip>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>

                <Input
                  className="hidden h-10 text-right sm:block"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={it.quantity || ""}
                  readOnly={Boolean(it.ob_line_key || (q.ob_quote_no && !it._isNew))}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const n = raw === "" ? 0 : Math.max(1, Math.floor(Number(raw)));
                    updateItem(it.id, { quantity: Number.isFinite(n) ? n : 1 });
                  }}
                  onFocus={(e) => e.currentTarget.select()}
                  onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
                  placeholder="1"
                />
                {showPricing ? (
                  <Input
                    className="hidden h-10 text-right sm:block"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    value={it.unit_price || ""}
                    readOnly={Boolean(it.ob_line_key || (q.ob_quote_no && !it._isNew))}
                    onChange={(e) => updateItem(it.id, { unit_price: Number(e.target.value) || 0 })}
                    disabled={!canEditPrice}
                    onFocus={(e) => e.currentTarget.select()}
                    onWheel={(e) => (e.currentTarget as HTMLInputElement).blur()}
                    placeholder="0"
                  />
                ) : (
                  <span className="hidden sm:block" />
                )}
                {showPricing ? (
                  <div className="hidden h-10 items-center justify-end rounded-md border bg-primary/5 px-3 font-mono text-sm font-semibold text-primary sm:flex">
                    {((Number(it.quantity) || 0) * (Number(it.unit_price) || 0)) > 0
                      ? formatINR((Number(it.quantity) || 0) * (Number(it.unit_price) || 0))
                      : <span className="font-normal text-muted-foreground">—</span>}
                  </div>
                ) : (
                  <span className="hidden sm:block" />
                )}
                <div className="hidden items-center justify-end gap-1 sm:flex" data-enter-skip>
                  <Button
                    type="button"
                    size="sm"
                    variant={expandedItemId === it.id ? "secondary" : "outline"}
                    className="h-9 px-2 text-[11px]"
                    onClick={() => setExpandedItemId((cur) => (cur === it.id ? null : it.id))}
                    title="More details (photos, measurement, sketch)"
                  >
                    {expandedItemId === it.id ? "Close" : "Details"}
                  </Button>
                  <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => removeItem(it)} data-enter-skip>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>

              {expandedItemId === it.id && (
                <div className="space-y-4 border-t border-border bg-muted/20 p-3 sm:p-4">
                  <div>
                    <GroupTitle>Fulfilment</GroupTitle>
                    <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      updateItem(it.id, {
                        fulfillment_route: it.fulfillment_route === "custom" ? "ready_stock" : "custom",
                      })
                    }
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                      it.fulfillment_route === "custom"
                        ? "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300"
                        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    }`}
                    title="Toggle routing: Ready Stock skips production; Custom goes to Production Unit"
                  >
                    {it.fulfillment_route === "custom" ? "Custom / Production" : "Ready Stock"}
                  </button>
                  {!it._isNew && (it.delivered_at ? (
                    <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      ✓ Delivered
                    </span>
                  ) : it.dispatched_at ? (
                    <span className="rounded-full border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                      In transit
                    </span>
                  ) : null)}
                  {canEditPrice && !it._isNew && !it.delivered_at && (
                    <>
                      {!it.dispatched_at ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 px-2 text-[11px]"
                          onClick={() => setItemFulfillmentTimestamps(it, { dispatched_at: new Date().toISOString() })}
                          title="Mark this line as dispatched from warehouse"
                        >
                          Dispatch
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 px-2 text-[11px]"
                          onClick={() => setItemFulfillmentTimestamps(it, { delivered_at: new Date().toISOString() })}
                          title="Mark this line as delivered to the customer"
                        >
                          Deliver
                        </Button>
                      )}
                    </>
                  )}
                  {canEditPrice && !it._isNew && (it.dispatched_at || it.delivered_at) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2 text-[11px] text-muted-foreground"
                      onClick={() => setItemFulfillmentTimestamps(it, { dispatched_at: null, delivered_at: null })}
                      title="Reset dispatch/delivery state"
                    >
                      Reset
                    </Button>
                  )}
                    </div>
                  {canEditPrice && !it._isNew && (
                    <div className="pt-1">
                      <ReadyStockSplitEditor
                        itemId={it.id}
                        quantity={Number(it.quantity) || 0}
                        productId={it.product_id}
                        onRouteChange={(route, readyQty, decision) => {
                          setItems((prev) => {
                            const next = prev.map((row) =>
                              row.id === it.id
                                ? { ...row, fulfillment_route: route, ready_stock_qty: readyQty, stock_decision: decision }
                                : row
                            );
                            itemsRef.current = next;
                            return next;
                          });
                        }}
                      />
                    </div>
                  )}
                  </div>
                  {!it._isNew && (
                    <div>
                      <GroupTitle>Order progress</GroupTitle>
                      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                    {Number(it.ordered_qty ?? 0) > 0 && (
                    <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                      Ordered {Number(it.ordered_qty ?? 0)}/{Number(it.quantity ?? 0)}
                    </span>
                  )}
                  {Number(it.cancelled_qty ?? 0) > 0 && (
                    <span
                      className="rounded-full border border-stone-400/50 bg-stone-100 px-1.5 py-0.5 font-semibold text-stone-600"
                      title={it.cancellation_reason || "Cancelled quantity"}
                    >
                      Closed {Number(it.cancelled_qty ?? 0)}
                    </span>
                  )}
                  {canEditPrice && !it._isNew && Math.max(0, Number(it.quantity ?? 0) - Number(it.ordered_qty ?? 0) - Number(it.cancelled_qty ?? 0)) > 0 && (
                    <button
                      type="button"
                      className="rounded-full border border-amber-500/40 px-1.5 py-0.5 font-semibold text-amber-700 hover:bg-amber-50"
                      onClick={(e) => { e.stopPropagation(); void closeRemainingItem(it); }}
                    >
                      Close Remaining
                    </button>
                  )}
                  {canEditPrice && !it._isNew && Number(it.cancelled_qty ?? 0) > 0 && normalizeStatus(q.status) !== "delivered" && normalizeStatus(q.status) !== "rejected" && (
                    <button
                      type="button"
                      className="rounded-full border border-sky-500/40 px-1.5 py-0.5 font-semibold text-sky-700 hover:bg-sky-50"
                      onClick={(e) => { e.stopPropagation(); void reopenCancelledItem(it); }}
                    >
                      Reopen
                    </button>
                  )}
                      </div>
                  {!it._isNew && (() => {
                    const work = itemWorkMap[it.id];
                    const quoted = Number(it.quantity ?? 0);
                    const ordered = Number(it.ordered_qty ?? 0);
                    const ready = Math.min(quoted, Math.max(0, Number(it.ready_stock_qty ?? (it.fulfillment_route === "ready_stock" ? quoted : 0))));
                    const customPending = Math.max(0, quoted - ready);
                    return (
                      <div className="mt-1 grid gap-1 rounded-md border border-primary/20 bg-primary/[0.035] p-2 text-[10px] sm:grid-cols-2 lg:grid-cols-4">
                        <span><b>Quoted:</b> {quoted} · <b>Order:</b> {ordered}</span>
                        <span><b>Ready:</b> {ready} · <b>Custom pending:</b> {customPending}</span>
                        <span>
                          <b>Worker:</b> {work?.workers.length ? work.workers.join(", ") : "Not assigned"}
                          {work ? " · Complete " + work.completed + " · Pending " + work.pending : ""}
                        </span>
                        <span>
                          <b>Due:</b> {work?.due_at ? new Date(work.due_at).toLocaleDateString("en-IN") : "—"}
                          {work ? " · Received " + work.received : ""}
                        </span>
                      </div>
                    );
                  })()}
                    </div>
                  )}
              {(it.item_image_url || it.measurement_image_url || it.site_photos || it.catalog_image_url || it.sketch_url) && (
                <div>
                  <GroupTitle>Attachments</GroupTitle>
                  <AttachmentThumbStrip
                    itemImageUrl={it.item_image_url}
                    measurementImageUrl={it.measurement_image_url}
                    sitePhotos={it.site_photos}
                    catalogImageUrl={it.catalog_image_url}
                    sketchUrl={it.sketch_url}
                  />
                </div>
              )}
                </div>
              )}
            </div>
          ))}

          {items.length > 0 && (
            <Button type="button" variant="outline" className="h-12 w-full border-dashed" onClick={(e) => { e.preventDefault(); addBlankItem(); }}>
              <Plus className="mr-2 h-4 w-4" />Add another item
            </Button>
          )}
        </div>
      </SectionCard>
      </ItemsDropZone>

      <Dialog open={livePreviewOpen} onOpenChange={setLivePreviewOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Live preview · {q?.quotation_id}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-md border bg-muted/30 p-3 text-sm">
              <div className="font-semibold">{titleCaseTrim(q?.party_name ?? "")}</div>
              <div className="text-xs text-muted-foreground">
                {q?.party_place}{q?.party_phone ? ` · ${q.party_phone}` : ""}
              </div>
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 text-left">#</th>
                    <th className="px-2 py-2 text-left">Description</th>
                    <th className="px-2 py-2 text-right">Qty</th>
                    {showPricing && <th className="px-2 py-2 text-right">Rate</th>}
                    {showPricing && <th className="px-2 py-2 text-right">Amount</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => {
                    const amt = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0);
                    return (
                      <tr key={it._clientKey} className="border-t align-top">
                        <td className="px-2 py-2 text-muted-foreground">{idx + 1}</td>
                        <td className="px-2 py-2">
                          <div className="font-medium">{it.description || <span className="italic text-muted-foreground">Untitled</span>}</div>
                          {(it.catalog_text || it.measurement) && (
                            <div className="text-[11px] text-muted-foreground">
                              {it.catalog_text}{it.catalog_text && it.measurement ? " · " : ""}{it.measurement}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">{it.quantity}</td>
                        {showPricing && <td className="px-2 py-2 text-right tabular-nums">{formatINR(Number(it.unit_price) || 0)}</td>}
                        {showPricing && <td className="px-2 py-2 text-right font-mono font-semibold">{formatINR(amt)}</td>}
                      </tr>
                    );
                  })}
                  {items.length === 0 && (
                    <tr><td colSpan={showPricing ? 5 : 3} className="px-2 py-6 text-center text-muted-foreground">No items yet.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {showPricing && (
              <div className="flex justify-end pr-2 text-sm">
                <div className="space-y-1 text-right">
                  <div className="text-muted-foreground">Subtotal</div>
                  <div className="font-mono text-lg font-semibold text-primary">
                    {formatINR(items.reduce((s, it) => s + (Number(it.quantity) || 0) * (Number(it.unit_price) || 0), 0))}
                  </div>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLivePreviewOpen(false)}>Close</Button>
            <Button onClick={() => { setLivePreviewOpen(false); saveAndPreview(); }} disabled={saving}>
              Save &amp; open full preview
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {!po && (
      <div className="mb-4 grid items-start gap-4 lg:grid-cols-2 [&>section]:mb-0">
      <SectionCard step={3} title="Bill summary" hint="Discount, GST and advance are applied here. Totals update automatically.">
        <div className="p-4">
          <div className="w-full space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="font-medium">{formatINR(subtotal)}</span>
            </div>

            {canEditPrice ? (
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="discount-amt" className="shrink-0 text-sm text-muted-foreground">Discount</Label>
                <Input
                  id="discount-amt"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  className="h-9 w-24 min-w-0 text-right sm:w-32"
                  value={q.discount_amount ?? 0}
                  onChange={(e) => updateHeader({ discount_amount: Number(e.target.value) || 0 })}
                />
              </div>
            ) : discountAmount > 0 ? (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Discount</span>
                <span className="font-medium">- {formatINR(discountAmount)}</span>
              </div>
            ) : null}

            {canEditPrice && (
              <div className="flex items-center justify-between gap-2">
                <Label className="shrink-0 text-sm text-muted-foreground">GST rate</Label>
                <Select disabled={Boolean(q.ob_quote_no)} value={String(q.gst_percent)} onValueChange={(v) => updateHeader({ gst_percent: Number(v) })}>
                  <SelectTrigger className="h-9 w-24 sm:w-32"><SelectValue /></SelectTrigger>
                  <SelectContent>{GST_OPTIONS.map((g) => <SelectItem key={g} value={String(g)}>{g}%</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}

            {(q.gst_percent ?? 0) > 0 && gstAmount > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">GST ({q.gst_percent}%)</span>
                <span className="font-medium">{formatINR(gstAmount)}</span>
              </div>
            )}

            {canEditPrice ? (
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="advance-amt" className="shrink-0 text-sm text-muted-foreground">Advance Received</Label>
                <Input
                  id="advance-amt"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  className="h-9 w-24 min-w-0 text-right sm:w-32"
                  value={q.advance_amount ?? 0}
                  onChange={(e) => updateHeader({ advance_amount: Number(e.target.value) || 0 })}
                />
              </div>
            ) : advanceAmount > 0 ? (
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Advance Received</span>
                <span className="font-medium">- {formatINR(advanceAmount)}</span>
              </div>
            ) : null}

            <Separator />

            <div className="flex items-baseline justify-between">
              <span className="font-display text-base">{advanceAmount > 0 ? "Balance Due" : "Grand Total"}</span>
              <span className="font-display text-2xl font-bold text-primary">
                {formatINR(advanceAmount > 0 ? balanceDue : grandTotal)}
              </span>
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        step={4}
        title="Notes & terms"
        hint="Printed at the bottom of the quotation PDF."
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => setTermsOpen((o) => !o)}>
            {termsOpen ? "Close" : <><Pencil className="mr-1.5 h-3.5 w-3.5" />Edit</>}
          </Button>
        }
      >
        {!termsOpen ? (
          <button type="button" onClick={() => setTermsOpen(true)} className="flex w-full flex-wrap gap-x-6 gap-y-1 p-4 text-left text-sm">
            <span><span className="text-muted-foreground">Notes: </span>{q.notes?.trim() ? (q.notes.trim().length > 40 ? q.notes.trim().slice(0, 40) + "…" : q.notes.trim()) : "None"}</span>
            <span><span className="text-muted-foreground">Terms: </span>{(q.terms ?? DEFAULT_TERMS) === DEFAULT_TERMS ? "Standard" : "Custom"} ({(q.terms ?? DEFAULT_TERMS).split("\n").filter((l) => l.trim()).length} lines)</span>
            {isAdmin && <span><span className="text-muted-foreground">Seal &amp; sign: </span>{q.show_seal_sign ? "On" : "Off"}</span>}
          </button>
        ) : (
        <>
        <div className="grid gap-5 p-4 md:grid-cols-2">
          <div className="space-y-1.5"><Label>Notes</Label><Textarea rows={8} value={q.notes ?? ""} onChange={(e) => updateHeader({ notes: e.target.value })} placeholder="Internal notes, delivery info, special instructions..." /></div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>Terms & Conditions</Label>
                <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => updateHeader({ terms: DEFAULT_TERMS })}>
                  Reset to default
                </Button>
              </div>
              <Textarea
                rows={8}
                value={q.terms ?? DEFAULT_TERMS}
                onChange={(e) => updateHeader({ terms: e.target.value })}
                placeholder="Advance if any, delivery timeline, validity, GST, warranty..."
                className="font-mono text-xs"
              />
            </div>
        </div>
{isAdmin && !po && (
          <div className="px-4 pb-4">
              <div className="flex items-center justify-between rounded-md border border-primary/25 px-3 py-2">
                <div>
                  <Label className="text-sm">Add company seal &amp; signature</Label>
                  <p className="text-[10px] text-muted-foreground">Prints Hitech seal with sign under the terms. Off by default.</p>
                </div>
                <Switch checked={!!q.show_seal_sign} onCheckedChange={(v) => updateHeader({ show_seal_sign: v })} />
              </div>
          </div>
        )}
        </>
        )}
      </SectionCard>
      </div>
      )}
      {po && (
        <SectionCard step={3} title="Notes" hint="Instructions for the worker / supplier.">
          <div className="space-y-3 p-4">
            <div className="space-y-1.5">
              <Label>Notes for worker / supplier</Label>
              <Textarea rows={3} value={q.notes ?? ""} onChange={(e) => updateHeader({ notes: e.target.value })} placeholder="Material specs, delivery date, priority, finish type..." />
            </div>
            <p className="text-xs text-muted-foreground">
              No prices, GST, bank details or customer terms are shown on a Purchase Order.
              Use the <span className="font-semibold">Assign</span> button below to send this PO to a worker on WhatsApp.
            </p>
          </div>
        </SectionCard>
      )}
      </div>

      {isFieldOnly && (
        <p className="mb-24 text-center text-xs text-muted-foreground sm:mb-4">
          Save your work as you go. When all items + measurements are filled, tap <span className="font-semibold">Submit for pricing</span> — office staff will add prices and finalize.
        </p>
      )}

      {canEditPrice && (
        <QuotationStatusHistory quotationId={q.id} refreshKey={statusHistoryKey} />
      )}

      <div className="mt-6 hidden justify-end gap-2 sm:flex">
        <Button onClick={saveAndPreview} disabled={saving} size="lg" className="min-w-[180px]">
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Save Quotation
        </Button>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] backdrop-blur sm:hidden">
        {isFieldOnly && q.source_task_id && !submittedForPricing && (
          <Button
            onClick={submitForPricing}
            disabled={saving}
            className="mb-2 h-11 w-full bg-emerald-600 text-white hover:bg-emerald-700"
          >
            <CheckCircle2 className="mr-1.5 h-4 w-4" />Submit for pricing
          </Button>
        )}
        <div className="flex items-center gap-2">
          {showPricing && !po ? (
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[10px] text-muted-foreground">{advanceAmount > 0 ? "Balance due" : "Grand total"}</p>
              <p className="truncate font-display text-lg font-bold text-primary">{formatINR(advanceAmount > 0 ? balanceDue : grandTotal)}</p>
            </div>
          ) : <div className="flex-1" />}
          {(canEditPrice || canBypass || canReject) && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-11 px-3" aria-label="More actions">
                  <MoreHorizontal className="mr-1 h-4 w-4" />More
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top" className="w-60">
                {canEditPrice && (
                  <>
                    <DropdownMenuLabel>Send to customer</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => shareWhatsApp()}><MessageCircle className="mr-2 h-4 w-4" />WhatsApp</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => downloadPdf()}><FileDown className="mr-2 h-4 w-4" />Download PDF</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => downloadJpg()}><ImageDown className="mr-2 h-4 w-4" />Download JPG</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => shareLink()}><Link2 className="mr-2 h-4 w-4" />Share link</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Work</DropdownMenuLabel>
                    {routeCreditor && <DropdownMenuItem onSelect={() => openJobDialog()}><HardHat className="mr-2 h-4 w-4" />Assign job · Creditor</DropdownMenuItem>}
                    {routeMeasure && <DropdownMenuItem onSelect={async () => { const saved = await ensureSaved(); if (saved) { setMeasurementItems(saved); setMeasurementOpen(true); } }}>
                      <Ruler className="mr-2 h-4 w-4" />Assign measurement
                    </DropdownMenuItem>}
                  </>
                )}
                {canEditPrice && bypassStatus === "drafted" && bypassStage < 3 && !po && (
                  <DropdownMenuItem className="text-emerald-700 focus:text-emerald-700" onSelect={() => confirmToOrder()}>
                    <CheckCircle2 className="mr-2 h-4 w-4" />Confirm order
                  </DropdownMenuItem>
                )}
                {canBypass && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Move order to</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => pushToSelectValueChange("production")}>→ Production</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => pushToSelectValueChange("warehouse")}>→ Warehouse</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => pushToSelectValueChange("logistics")}>→ Logistics</DropdownMenuItem>
                  </>
                )}
                {canReject && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => handleReject()}>Reject quotation</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button onClick={saveAndPreview} disabled={saving} className="h-11 min-w-[96px]">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Save className="mr-1.5 h-4 w-4" />Save</>}
          </Button>
        </div>
      </div>
      <div className={isFieldOnly ? "h-32 sm:hidden" : "h-20 sm:hidden"} aria-hidden />

      <Dialog
        open={productPickerOpen}
        onOpenChange={setProductPickerOpen}
      >
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-full flex-col gap-0 rounded-none p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-3xl sm:rounded-lg">
          <DialogHeader className="shrink-0 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
            <DialogTitle className="flex items-center gap-2">
              {pickerTab === "products" && (pickerMainId || pickerSubId) && !productSearch && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="-ml-2 h-8 px-2"
                  onClick={() => {
                    if (pickerSubId) setPickerSubId(null);
                    else setPickerMainId(null);
                  }}
                >
                  <ArrowLeft className="mr-1 h-4 w-4" /> Back
                </Button>
              )}
              <span>
                {pickerTab === "bundles"
                  ? "Pick a bundle"
                  : productSearch
                  ? "Search results"
                  : pickerSubId
                    ? subCats.find((s) => s.id === pickerSubId)?.name ?? "Models"
                    : pickerMainId
                      ? mainCats.find((m) => m.id === pickerMainId)?.name ?? "Sub-categories"
                      : "Pick from catalog"}
              </span>
            </DialogTitle>
          </DialogHeader>
          <div
            className="flex flex-1 flex-col overflow-hidden px-4 py-4 sm:px-6"
            onFocusCapture={scrollFocusedIntoView}
          >
            <div className="mb-3 inline-flex shrink-0 self-start rounded-md border bg-muted p-0.5">
              <button
                type="button"
                onClick={() => { setPickerTab("products"); setPickerMainId(null); setPickerSubId(null); }}
                className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${pickerTab === "products" ? "bg-background shadow text-foreground" : "text-muted-foreground"}`}
              >
                Products ({products.length})
              </button>
              <button
                type="button"
                onClick={() => { setPickerTab("bundles"); setPickerMainId(null); setPickerSubId(null); }}
                className={`rounded px-3 py-1.5 text-xs font-semibold transition-colors ${pickerTab === "bundles" ? "bg-background shadow text-foreground" : "text-muted-foreground"}`}
              >
                Bundles ({bundles.length})
              </button>
            </div>
            <div className="relative mb-3 shrink-0">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder={pickerTab === "bundles" ? "Search bundles by name or code…" : "Search by name or code (or browse below)…"}
                className="pl-9"
              />
            </div>
            <div className="flex-1 overflow-y-auto">
              {pickerTab === "bundles" ? (
                (() => {
                  const list = bundles.filter((b) =>
                    !productSearch ||
                    `${b.name} ${b.bundle_code}`.toLowerCase().includes(productSearch.toLowerCase()),
                  );
                  if (list.length === 0) {
                    return (
                      <p className="py-8 text-center text-sm text-muted-foreground">
                        No bundles {productSearch ? "match your search." : "yet."}
                      </p>
                    );
                  }
                  return (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {list.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => addFromBundle(b)}
                          className="flex items-center gap-3 rounded-md border bg-card p-2 text-left transition-smooth hover:border-primary hover:bg-muted"
                        >
                          <div className="h-14 w-14 shrink-0 overflow-hidden rounded bg-muted">
                            {b.main_image_url ? (
                              <img src={b.main_image_url} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full items-center justify-center text-muted-foreground">
                                <Package className="h-5 w-5" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-sm font-medium">{b.name}</p>
                              <Badge className="bg-violet-600 hover:bg-violet-600 px-1 py-0 text-[9px] leading-none">Bundle</Badge>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {b.bundle_code} · {b.items_count ?? 0} item{(b.items_count ?? 0) === 1 ? "" : "s"}
                              {b.stock_status === "out_of_stock" ? " · low stock" : ""}
                            </p>
                          </div>
                          <span className="font-mono text-sm">{formatINR(b.offer_price ?? b.mrp)}</span>
                        </button>
                      ))}
                    </div>
                  );
                })()
              ) : productSearch ? (
                <div className="space-y-2">
                  {products
                    .filter((p) =>
                      `${p.product_name} ${p.product_code}`
                        .toLowerCase()
                        .includes(productSearch.toLowerCase()),
                    )
                    .map((p) => (
                      <ProductRow key={p.id} p={p} onPick={addFromProduct} />
                    ))}
                  {products.filter((p) =>
                    `${p.product_name} ${p.product_code}`
                      .toLowerCase()
                      .includes(productSearch.toLowerCase()),
                  ).length === 0 && (
                    <p className="py-6 text-center text-sm text-muted-foreground">
                      No matches.
                    </p>
                  )}
                </div>
              ) : !pickerMainId ? (
                mainCats.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    No categories yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {mainCats.map((m) => {
                      const count = products.filter((p) => p.main_category_id === m.id).length;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPickerMainId(m.id)}
                          className="group relative flex aspect-square flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-border bg-card p-3 text-center transition-smooth hover:border-primary hover:shadow"
                        >
                          {m.image_url ? (
                            <img
                              src={m.image_url}
                              alt={m.name}
                              loading="lazy"
                              className="absolute inset-0 h-full w-full object-contain p-3 opacity-90"
                            />
                          ) : (
                            <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-accent/10" />
                          )}
                          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-foreground/70 via-foreground/0 to-transparent" />
                          <span className="relative z-10 mt-auto font-display text-sm font-semibold text-background">
                            {m.name}
                          </span>
                          <span className="relative z-10 rounded-full bg-background/90 px-2 py-0.5 text-[10px] font-semibold text-foreground">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : !pickerSubId ? (
                (() => {
                  const subs = subCats.filter((s) => s.main_category_id === pickerMainId);
                  return (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      <button
                        type="button"
                        onClick={() => setPickerSubId("__all__")}
                        className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-border bg-gradient-to-br from-primary/10 to-accent/10 p-3 text-center transition-smooth hover:border-primary"
                      >
                        <span className="font-display text-base text-primary">All</span>
                        <span className="text-[11px] text-muted-foreground">
                          {products.filter((p) => p.main_category_id === pickerMainId).length} models
                        </span>
                      </button>
                      {subs.map((s) => {
                        const count = products.filter(
                          (p) => p.sub_category_id === s.id,
                        ).length;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => setPickerSubId(s.id)}
                            className="group relative flex aspect-square flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border border-border bg-card p-3 text-center transition-smooth hover:border-primary hover:shadow"
                          >
                            {s.image_url ? (
                              <img
                                src={s.image_url}
                                alt={s.name}
                                loading="lazy"
                                className="absolute inset-0 h-full w-full object-contain p-3 opacity-90"
                              />
                            ) : (
                              <div className="absolute inset-0 bg-gradient-to-br from-primary/10 to-accent/10" />
                            )}
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-foreground/70 via-foreground/0 to-transparent" />
                            <span className="relative z-10 mt-auto font-display text-sm font-semibold text-background">
                              {s.name}
                            </span>
                            <span className="relative z-10 rounded-full bg-background/90 px-2 py-0.5 text-[10px] font-semibold text-foreground">
                              {count}
                            </span>
                          </button>
                        );
                      })}
                      {subs.length === 0 && (
                        <p className="col-span-full py-6 text-center text-sm text-muted-foreground">
                          No sub-categories — tap "All" to browse models.
                        </p>
                      )}
                    </div>
                  );
                })()
              ) : (
                (() => {
                  const list = products.filter((p) => {
                    if (p.main_category_id !== pickerMainId) return false;
                    if (pickerSubId !== "__all__" && p.sub_category_id !== pickerSubId) return false;
                    return true;
                  });
                  return (
                    <div className="space-y-2">
                      {list.map((p) => (
                        <ProductRow key={p.id} p={p} onPick={addFromProduct} />
                      ))}
                      {list.length === 0 && (
                        <p className="py-6 text-center text-sm text-muted-foreground">
                          No models in this section yet.
                        </p>
                      )}
                    </div>
                  );
                })()
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <MeasurementAssignment quotationId={q.id} items={measurementItems} open={measurementOpen} onClose={() => setMeasurementOpen(false)} />
      <Dialog open={jobOpen} onOpenChange={setJobOpen}>
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-full flex-col gap-0 rounded-none p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:rounded-lg">
          <DialogHeader className="shrink-0 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
            <DialogTitle>Assign Job Work</DialogTitle>
          </DialogHeader>
          <div
            className="flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6"
            onFocusCapture={scrollFocusedIntoView}
          >
            <div className="rounded-lg border bg-muted/30 p-3">
              <p className="text-sm font-semibold text-foreground">{q.party_name}</p>
              <p className="text-xs text-muted-foreground">{q.party_place} · {q.quotation_id}</p>
              <p className="mt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Worker copy: customer phone is never included.</p>
            </div>
            <p className="text-sm text-muted-foreground">{selectedItemIds.size} item(s) selected. Worker image will exclude prices, GST and customer phone.</p>
            <fieldset className="space-y-2 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">Choose items / ഐറ്റം തിരഞ്ഞെടുക്കുക</legend>
              <p className="text-xs text-muted-foreground">ഈ worker-ന് നൽകേണ്ട items മാത്രം തിരഞ്ഞെടുക്കുക. മറ്റുള്ളവ അടുത്ത worker-ന് വേറെ assign ചെയ്യാം.</p>
              {(() => {
                const free = items.filter((it) => !it._isNew && !Number(itemWorkMap[it.id]?.assigned ?? 0));
                if (free.length < 2) return null;
                return (
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" className="h-9"
                      onClick={() => setSelectedItemIds(new Set(free.map((it) => it.id)))}>
                      Select all not given yet ({free.length})
                    </Button>
                    <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setSelectedItemIds(new Set())}>Clear</Button>
                  </div>
                );
              })()}
              {items.filter((it) => !it._isNew).map((it, index) => {
      const previewImage = (it.item_image_url ?? "")
        .split(/\r?\n/)
        .map((url) => url.trim())
        .find(Boolean) ?? null;
      const checked = selectedItemIds.has(it.id);
      return (
        <label
          key={it.id}
          className={`grid cursor-pointer grid-cols-[auto_72px_minmax(0,1fr)] items-center gap-3 rounded-xl border p-2.5 text-sm transition ${checked ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "hover:border-primary/40 hover:bg-muted/40"}`}
        >
          <Checkbox
            className="h-5 w-5"
            checked={checked}
            onCheckedChange={(v) => toggleItemSelect(it.id, !!v)}
            aria-label={`Assign ${it.description || "item"}`}
          />
          <div className="h-[72px] w-[72px] shrink-0 overflow-hidden rounded-lg border bg-muted">
            {previewImage ? (
              <img
                src={previewImage}
                alt={it.description || "Quotation item"}
                loading="eager"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                <ImageIcon className="h-6 w-6" />
              </div>
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold">#{index + 1}</span>
              <span className="text-xs font-semibold text-muted-foreground">Qty {it.quantity}</span>
            </div>
            <p className="mt-1 truncate font-semibold text-foreground">{it.description || "Unnamed item"}</p>
            {it.item_notes?.trim() ? (
              <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{it.item_notes}</p>
            ) : null}
            <p className="mt-1 text-[10px] font-medium text-muted-foreground">
              {it.fulfillment_route === "custom" ? "Custom / Production" : "Ready Stock"}
            </p>
            {itemWorkMap[it.id]?.workers?.length ? (
              <p className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                Given to {itemWorkMap[it.id].workers.join(", ")} for this quotation
              </p>
            ) : null}
          </div>
        </label>
      );
    })}
            </fieldset>

            <div className="space-y-1.5">
              <Label>Worker *</Label>
              <Select value={selectedWorker} onValueChange={setSelectedWorker}>
                <SelectTrigger><SelectValue placeholder="Choose worker" /></SelectTrigger>
                <SelectContent>
                  {workers.map((w) => (
                    <SelectItem key={w.id} value={w.id}>
                      {w.name}{w.trade ? ` (${w.trade})` : ""} — {w.whatsapp_number}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">
                Any Job File action below will automatically add these items to this worker's work list.
              </p>
              {workers.length === 0 && (
                <p className="text-xs text-muted-foreground">No active workers. <Link to="/admin/workers" className="text-primary underline">Add one</Link>.</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Required by / Delivery date for worker</Label>
              <Input type="date" value={jobDueDate} onChange={(e) => setJobDueDate(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">Choose the date this worker must finish/hand over the selected items. It starts 2 days before the customer delivery date. Change it to any date you agree with the worker; you can also change it later in Incoming items. The customer date is never shown to the worker.</p>
            </div>
            <div className="space-y-1.5"><Label>Narration / Instructions (optional)</Label><Textarea rows={2} value={jobNotes} onChange={(e) => setJobNotes(e.target.value)} placeholder="e.g. finish before evening, polish type, special instruction..." /></div>
          </div>
          <DialogFooter className="shrink-0 flex-col-reverse gap-2 border-t border-border bg-background px-4 py-3 sm:flex-row sm:px-6 sm:py-4">
            <Button variant="outline" onClick={() => setJobOpen(false)} className="w-full sm:w-auto">Cancel</Button>
            <DownloadShareMenu
              busy={generatingJob}
              disabled={selectedItemIds.size === 0 || !selectedWorker}
              onPdf={() => generateAndSendJob("pdf", "download")}
              onJpg={() => generateAndSendJob("jpg", "download")}
              onShareFile={() => generateAndSendJob("jpg", "share")}
              menuTitle="Job work file"
              menuDescription="Assigns the job to the selected worker first, then shares or downloads the worker-safe file."
              pdfLabel="Download PDF"
              jpgLabel="Download Image (JPG)"
              shareLabel="Share Job File"
              triggerVariant="default"
              triggerClassName="w-full sm:w-auto"
              label="Assign / Job File"
              pdfTooltip="PDF — worker-safe (no prices / no customer phone)"
              jpgTooltip="JPG — send via WhatsApp to worker now"
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="pointer-events-none fixed bottom-24 right-3 z-40 sm:bottom-4 sm:right-4">
        {(() => {
          const dirty = headerDirty || items.some((i) => i._dirty || i._isNew);
          if (dirty && saveFailCount > 0 && !saving) {
            return (
              <div className="flex max-w-[260px] items-center gap-2 rounded-2xl border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 shadow-md">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" /> Server slow, retrying. Your changes are kept on this device.
              </div>
            );
          }
          if (saving) {
            return (
              <div className="flex items-center gap-2 rounded-full border border-border bg-background/95 px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-md backdrop-blur">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
              </div>
            );
          }
          if (dirty) {
            return (
              <div className="flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-700 shadow-md">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> Unsaved changes
              </div>
            );
          }
          if (lastSavedAt) {
            return (
              <div className="flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 shadow-md">
                <CheckCircle2 className="h-3.5 w-3.5" /> All changes saved
              </div>
            );
          }
          return null;
        })()}
      </div>
      </div>
  );

  return (
    <AdminShell>
      {dndOpen ? (
        <DndContext
          sensors={dndSensors}
          onDragStart={handleCatalogDragStart}
          onDragEnd={handleCatalogDragEnd}
          onDragCancel={handleCatalogDragCancel}
        >
          <SplitPane
            leftLabel="Catalog"
            rightLabel="Quotation form"
            left={<CatalogDndPanel onPick={addFromCatalogViewProduct} />}
            right={<div className="p-1">{formBody}</div>}
          />
          <DragOverlay dropAnimation={null}>
            {dragProduct ? (
              <div className="flex items-center gap-2 rounded-md border bg-card p-2 shadow-lg">
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded bg-muted">
                  {dragProduct.primary_image_url && (
                    <img src={dragProduct.primary_image_url} alt="" className="h-full w-full object-contain p-0.5" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{dragProduct.product_name}</p>
                  <p className="truncate text-xs text-muted-foreground">{dragProduct.product_code}</p>
                </div>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : (
        formBody
      )}
    </AdminShell>
  );
};

export default AdminQuotationEditor;
