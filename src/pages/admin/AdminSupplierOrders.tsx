import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Clock3, Copy, FileDown, Loader2, MessageCircle, PackagePlus, Phone, PhoneCall, RefreshCw, Truck, XCircle } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { CustomOrderCreditorPicker } from "@/components/admin/CustomOrderCreditorPicker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { indiaDateKey } from "@/lib/deliveryPlanning";
import { addDays, arrivedMessage, indianPhone, lateness, PROGRESS_LABEL, type MessageLang, type SupplierOrderStatus, type SupplierProgress } from "@/lib/supplierOrders";
import { openWhatsAppApp } from "@/lib/whatsapp";
import { isCustomItem } from "@/lib/orderPhotoGate";
import { creditorPdfForOrder } from "@/lib/creditorOrderPdf";
import { creditorDue, creditorReminderText, creditorWaitingReport, creditorWhatsAppUrl, groupCreditorQuotations } from "@/lib/creditorQuotationGroups";
import { downloadBlob } from "@/lib/downloadBlob";
import { firstUrl } from "@/lib/firstUrl";
import { assignCreditorItems, bulkImportWorkCreditors, creditorKey, loadArchivedWorkCreditors, loadWorkCreditors, registerWorkCreditor, setWorkCreditorArchived, type WorkCreditor } from "@/lib/workCreditors";

// Supplier Orders: every custom piece (and stock purchase) ordered from a supplier, with the
// date the supplier promised. "Not ordered yet" lists confirmed custom items nobody has
// ordered. A daily 10 AM check alerts the office about late orders and about creditor
// follow-ups due. "By creditor" is the call list; "Arrived" is where staff pick a delivery
// day and tell the customer themselves (WhatsApp opens with the text, staff press send).

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tables are newer than the generated types
const db = supabase as any;

type StockToBuy = {
  product_id: string; product_name: string | null; product_code: string | null; image_url: string | null;
  needed: number; in_stock: number; on_order: number; short: number; first_delivery: string | null;
  orders: { quotation_id: string; code: string | null; party: string | null; qty: number; due: string | null }[] | null;
};
type NotOrdered = {
  item_id: string; quotation_id: string; quotation_code: string | null; party_name: string | null; party_place: string | null;
  description: string | null; quantity: number | null; image_url: string | null; expected_delivery_date: string | null;
};
type Order = {
  id: string; quotation_id: string | null; quotation_item_id: string | null; product_id: string | null;
  supplier_name: string; item_text: string | null; qty: number; ordered_on: string; expected_on: string;
  status: SupplierOrderStatus; received_on: string | null; note: string | null; created_at: string;
  progress: SupplierProgress; supplier_phone: string | null; last_followup_on: string | null; followup_note: string | null;
  next_followup_on: string | null; planned_delivery_on: string | null; customer_told_at: string | null;
  details_sent_at?: string | null; details_sent_by?: string | null;
  quotations: { quotation_id: string | null; party_name: string | null; party_place: string | null; party_phone: string | null; expected_delivery_date: string | null } | null;
  quotation_items: { description: string | null; item_image_url: string | null; catalog_image_url: string | null; sketch_url: string | null; fulfillment_route?: string | null; stock_decision?: string | null } | null;
  products: { product_name: string | null; primary_image_url: string | null } | null;
};
type Draft = {
  quotation_id: string | null; quotation_item_id: string | null; product_id: string | null;
  title: string; item_text: string; qty: string; supplier: string; phone: string; ordered_on: string; expected_on: string; note: string;
};
type FollowUp = { order: Order; progress: SupplierProgress; expected_on: string; note: string; next: string };
type Tab = "todo" | "waiting" | "creditor" | "arrived" | "done";

const fmt = (d: string | null) => d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—";
const orderWhat = (o: Order) => o.item_text || o.quotation_items?.description || o.products?.product_name || "Item";
// Custom item: never send the supplier the catalog reference model as if it were the order.
const orderImage = (o: Order) => {
  const qi = o.quotation_items;
  const catalog = qi && !isCustomItem(qi) ? qi.catalog_image_url : null;
  return qi?.item_image_url || qi?.sketch_url || catalog || o.products?.primary_image_url || null;
};

// An item can hold several photos in one field (one link per line): show the first one.
function Thumb({ src: value }: { src: string | null }) {
  const src = firstUrl(value);
  return src
    ? <img src={src} alt="" loading="lazy" decoding="async" className="h-14 w-14 shrink-0 rounded-lg border object-cover" />
    : <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border bg-muted text-[10px] text-muted-foreground">No photo</div>;
}

function SupplierOrdersPage() {
  const [params, setParams] = useSearchParams();
  const onlyQuote = params.get("q");
  const today = indiaDateKey();
  const startTab = params.get("tab");
  const [tab, setTab] = useState<Tab>(startTab === "waiting" || startTab === "creditor" || startTab === "arrived" || startTab === "done" ? startTab : "todo");
  const [loading, setLoading] = useState(true);
  const [todo, setTodo] = useState<NotOrdered[]>([]);
  const [toBuy, setToBuy] = useState<StockToBuy[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [creditors, setCreditors] = useState<WorkCreditor[]>([]);
  const [newCreditor, setNewCreditor] = useState<{ name: string; phone: string } | null>(null);
  const [creditorSearch, setCreditorSearch] = useState("");
  const [directoryError, setDirectoryError] = useState("");
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const [manageSearch, setManageSearch] = useState("");
  const [archived, setArchived] = useState<string[]>([]);
  const [directoryBusy, setDirectoryBusy] = useState(false);
  const [pasteNames, setPasteNames] = useState("");
  const [importSummary, setImportSummary] = useState("");
  const [archiveCandidate, setArchiveCandidate] = useState<string | null>(null);

  async function refreshDirectory() {
    const [activeNames, removedNames] = await Promise.all([loadWorkCreditors(), loadArchivedWorkCreditors()]);
    setCreditors(activeNames);
    setArchived(removedNames);
  }
  async function openDirectory() {
    setDirectoryOpen(true);
    setDirectoryBusy(true);
    try { await refreshDirectory(); } catch { toast.error("Could not load the creditor directory."); }
    finally { setDirectoryBusy(false); }
  }
  async function updateArchive(name: string, remove: boolean) {
    setDirectoryBusy(true);
    try {
      await setWorkCreditorArchived(name, remove);
      await refreshDirectory();
      setArchiveCandidate(null);
      toast.success(remove ? "Removed from new orders. Existing orders are unchanged." : "Creditor restored.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not update creditor."); }
    finally { setDirectoryBusy(false); }
  }
  async function importDirectory() {
    const names = [...new Set(pasteNames.split(/\r?\n/).map(name => name.trim().replace(/\s+/g, " ")).filter(Boolean))];
    if (!names.length || directoryBusy) return;
    setDirectoryBusy(true);
    try {
      const result = await bulkImportWorkCreditors(names);
      await refreshDirectory();
      setPasteNames("");
      setImportSummary(`${result.added} added. ${result.skipped} already in the list or removed earlier.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Import failed."); }
    finally { setDirectoryBusy(false); }
  }
  const [busy, setBusy] = useState<string | null>(null);
  const [follow, setFollow] = useState<FollowUp | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [slipChecked, setSlipChecked] = useState(false);
  const [jpgPages, setJpgPages] = useState<Blob[] | null>(null);
  const [jpgBusy, setJpgBusy] = useState(false);
  const [creditorFilter, setCreditorFilter] = useState<"all" | "waiting" | "overdue">("all");
  const [creditorExport, setCreditorExport] = useState<{ blob: Blob; fileName: string; title: string; url: string } | null>(null);

  useEffect(() => () => {
    if (creditorExport) URL.revokeObjectURL(creditorExport.url);
  }, [creditorExport]);

  async function prepareCreditorPdf(name: string, quoteId: string) {
    setPdfBusy(true);
    try {
      const ordersForQuote = [];
      for (let offset = 0; ; offset += 200) {
        const { data, error } = await db.from("supplier_orders")
          .select("quotation_id,quotation_item_id,supplier_name,status,qty,expected_on,ordered_on,note,item_text,quotations(quotation_id),quotation_items(description,item_notes,item_image_url,measurement,measurement_image_url,catalog_text,catalog_image_url,sketch_url,site_photos,fulfillment_route,stock_decision,display_order)")
          .eq("quotation_id", quoteId).in("status", ["ordered", "received"]).order("id").range(offset, offset + 199);
        if (error) throw new Error(error.message);
        ordersForQuote.push(...(data ?? []));
        if (!data || data.length < 200) break;
      }
      const info = creditorPdfForOrder(ordersForQuote, name, quoteId);
      const { generateJobWorkPdf } = await import("@/lib/quotationPdf");
      const blob = await generateJobWorkPdf(info);
      const fileName = ["Creditor", info.worker_name, info.quotation_id].join("-").replace(/[^\p{L}\p{N}_-]+/gu, "-") + ".pdf";
      setSlipChecked(false); setJpgPages(null);
      setCreditorExport({ blob, fileName, title: info.worker_name + " · " + info.quotation_id, url: URL.createObjectURL(blob) });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not prepare creditor PDF.");
    } finally {
      setPdfBusy(false);
    }
  }

  async function prepareCreditorJpg() {
    if (!creditorExport || !slipChecked || jpgBusy) return;
    setJpgBusy(true);
    try {
      const { pdfBlobToJpgPages } = await import("@/lib/pdfToJpg");
      setJpgPages(await pdfBlobToJpgPages(creditorExport.blob));
    } catch { toast.error("Could not prepare images. You can still use the PDF."); }
    finally { setJpgBusy(false); }
  }

  function jpgFiles() {
    const base = creditorExport?.fileName.replace(/\.pdf$/i, "") ?? "Creditor-slip";
    return (jpgPages ?? []).map((page, i) => new File([page], base + "-page-" + (i + 1) + ".jpg", { type: "image/jpeg" }));
  }

  async function shareCreditorJpg() {
    if (!slipChecked) return;
    const files = jpgFiles();
    if (!files.length) return;
    try {
      if (navigator.share && navigator.canShare?.({ files })) {
        await navigator.share({ files, title: creditorExport?.title });
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
    }
    toast.info("Use Download JPG, then attach the files to your message.");
  }

  async function shareCreditorPdf() {
    if (!creditorExport || !slipChecked) return;
    const { blob, fileName } = creditorExport;
    try {
      const file = new File([blob], fileName, { type: "application/pdf" });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: creditorExport.title });
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
    }
    downloadBlob(blob, fileName);
    toast.info("PDF downloaded. Attach it manually in WhatsApp or email.");
  }
  const [dayFor, setDayFor] = useState<Record<string, string>>({});
  // Write in the language the customer writes in: Malayalam (also for Manglish) or English.
  const [langFor, setLangFor] = useState<Record<string, MessageLang>>({});

  const load = async () => {
    setLoading(true);
    const since = addDays(today, -60);
    const [a, b, c, directory] = await Promise.all([
      db.rpc("custom_items_not_ordered"),
      db.from("supplier_orders")
        .select("id,quotation_id,quotation_item_id,product_id,supplier_name,item_text,qty,ordered_on,expected_on,status,received_on,note,created_at,progress,supplier_phone,last_followup_on,followup_note,next_followup_on,planned_delivery_on,customer_told_at,details_sent_at,details_sent_by,quotations(quotation_id,party_name,party_place,party_phone,expected_delivery_date),quotation_items(description,item_image_url,catalog_image_url,sketch_url,fulfillment_route,stock_decision),products(product_name,primary_image_url)")
        .or(`status.eq.ordered,updated_at.gte.${since},and(status.eq.received,customer_told_at.is.null,quotation_id.not.is.null)`)
        .order("expected_on", { ascending: true }).limit(500),
      db.rpc("stock_items_to_buy"),
      loadWorkCreditors().then(data => ({ data, error: "" })).catch((error: Error) => ({ data: [] as WorkCreditor[], error: error.message })),
    ]);
    if (a.error) toast.error(a.error.message); else setTodo(a.data ?? []);
    if (b.error) toast.error(b.error.message); else setOrders(b.data ?? []);
    // Older database without the helper: just show nothing here.
    setToBuy(c.error ? [] : (c.data ?? []));
    setCreditors(directory.data); setDirectoryError(directory.error);
    setLoading(false);
  };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Opened from the Reorder Report: start a stock purchase for that product.
  useEffect(() => {
    const productId = params.get("product");
    if (!productId) return;
    (async () => {
      const { data } = await db.from("products").select("id,product_name,product_code").eq("id", productId).maybeSingle();
      if (data) setDraft({ quotation_id: null, quotation_item_id: null, product_id: data.id, title: `Stock purchase · ${data.product_name}`,
        item_text: `${data.product_name}${data.product_code ? ` (${data.product_code})` : ""}`, qty: params.get("qty") || "1",
        supplier: "", phone: "", ordered_on: today, expected_on: addDays(today, 7), note: "" });
      const next = new URLSearchParams(params); next.delete("product"); next.delete("qty"); setParams(next, { replace: true });
    })();
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const suppliers = useMemo(() => {
    const names = new Map<string, string>();
    orders.forEach(o => names.set(creditorKey(o.supplier_name), o.supplier_name.trim()));
    creditors.forEach(c => names.set(creditorKey(c.vendor_name), c.vendor_name.trim()));
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }, [orders, creditors]);
  const inQuote = <T extends { quotation_id: string | null }>(rows: T[]) => onlyQuote ? rows.filter((r) => r.quotation_id === onlyQuote) : rows;
  const todoRows = inQuote(todo);
  const buyRows = onlyQuote ? toBuy.filter((r) => (r.orders ?? []).some((o) => o.quotation_id === onlyQuote)) : toBuy;
  const todoCount = todoRows.length + buyRows.length;
  const waiting = inQuote(orders.filter((o) => o.status === "ordered"));
  // Waiting list: one block per quotation and creditor, so one PDF covers everything given to that creditor.
  const waitingGroups = (() => {
    const g = new Map<string, { key: string; quoteId: string | null; reference: string; supplier: string; rows: Order[] }>();
    waiting.forEach((o) => {
      const key = JSON.stringify([o.quotation_id, creditorKey(o.supplier_name)]);
      const group = g.get(key) ?? { key, quoteId: o.quotation_id, supplier: o.supplier_name, rows: [],
        reference: o.quotation_id ? o.quotations?.quotation_id || o.quotations?.party_name || "Quotation" : "Stock purchase" };
      group.rows.push(o);
      g.set(key, group);
    });
    return [...g.values()];
  })();
  const arrivedRows = inQuote(orders.filter((o) => o.status === "received" && !!o.quotation_id && !o.customer_told_at));
  const done = inQuote(orders.filter((o) => o.status !== "ordered" && !(o.status === "received" && o.quotation_id && !o.customer_told_at)))
    .sort((x, y) => (y.received_on ?? y.created_at).localeCompare(x.received_on ?? x.created_at));
  const late = waiting.filter((o) => o.expected_on < today).length;
  const callDue = (o: Order) => o.expected_on <= today || (!!o.next_followup_on && o.next_followup_on <= today);
  const phoneOf = useMemo(() => {
    const m: Record<string, string> = {};
    [...orders].sort((a, b) => a.created_at.localeCompare(b.created_at)).forEach((o) => { if (o.supplier_phone) m[creditorKey(o.supplier_name)] = o.supplier_phone; });
    creditors.forEach(c => { if (c.work_phone) m[creditorKey(c.vendor_name)] = c.work_phone; });
    return m;
  }, [orders, creditors]);
  const byCreditor = (() => {
    const g = new Map<string, Order[]>();
    waiting.forEach((o) => { const k = creditorKey(o.supplier_name); g.set(k, [...(g.get(k) ?? []), o]); });
    return Array.from(g.entries()).map(([key, rows]) => ({
      name: suppliers.find(s => creditorKey(s) === key) ?? rows[0].supplier_name, rows: [...rows].sort((a, b) => a.expected_on.localeCompare(b.expected_on)), phone: phoneOf[key] ?? null,
      late: rows.filter((o) => o.expected_on < today).length,
      due: rows.filter(callDue).length,
      ready: rows.filter((o) => o.progress === "ready").length,
    })).sort((a, b) => b.due - a.due || b.late - a.late || a.name.localeCompare(b.name));
  })();
  const callsDue = byCreditor.filter((c) => c.due > 0).length;
  const receivedByCreditor = new Map<string, Order[]>();
  for (const order of inQuote(orders).filter(o => o.status === "received")) {
    const key = creditorKey(order.supplier_name);
    const rows = receivedByCreditor.get(key) ?? [];
    rows.push(order);
    receivedByCreditor.set(key, rows);
  }
  const pendingByName = new Map(byCreditor.map(row => [creditorKey(row.name), row]));
  const directoryNames = !onlyQuote ? suppliers : suppliers.filter(name => {
    const key = creditorKey(name);
    return pendingByName.has(key) || receivedByCreditor.has(key);
  });
  const directoryRows = directoryNames.map(name => {
    const key = creditorKey(name);
    return {
      ...(pendingByName.get(key) ?? { name, phone: phoneOf[key], rows: [] as Order[], late: 0, due: 0, ready: 0 }),
      received: (receivedByCreditor.get(key) ?? []).sort((a, b) =>
        (b.received_on ?? b.created_at).localeCompare(a.received_on ?? a.created_at)),
    };
  }).filter(c => !creditorSearch.trim() || creditorKey(c.name).includes(creditorKey(creditorSearch)))
    .filter(c => creditorFilter === "all" || (creditorFilter === "waiting" ? c.rows.length > 0 : c.late > 0))
    .sort((a, b) => b.due - a.due || b.late - a.late ||
      (a.rows[0]?.expected_on ?? "9999").localeCompare(b.rows[0]?.expected_on ?? "9999") || a.name.localeCompare(b.name));
  const openNewCreditor = () => setNewCreditor({ name: draft?.supplier ?? "", phone: draft?.phone ?? "" });
  const addCreditor = async () => {
    if (!newCreditor || busy === "creditor") return;
    setBusy("creditor");
    try {
      const entry = await registerWorkCreditor(newCreditor.name, newCreditor.phone);
      setCreditors(rows => [...rows.filter(c => creditorKey(c.vendor_name) !== creditorKey(entry.vendor_name)), entry]);
      if (draft) setDraft({ ...draft, supplier: entry.vendor_name, phone: entry.work_phone ?? newCreditor.phone });
      else { setCreditorSearch(entry.vendor_name); setTab("creditor"); }
      setNewCreditor(null);
      toast.success("Creditor saved. No worker account was created.");
    } catch (error) {
      toast.error((error as Error).message);
    } finally { setBusy(null); }
  };
  // Arrived pieces grouped by customer order, with what is still at a creditor for that order.
  const arrived = (() => {
    const g = new Map<string, Order[]>();
    arrivedRows.forEach((o) => g.set(o.quotation_id!, [...(g.get(o.quotation_id!) ?? []), o]));
    return Array.from(g.entries()).map(([qid, rows]) => ({
      qid, rows, q: rows[0].quotations,
      stillOut: orders.filter((o) => o.quotation_id === qid && o.status === "ordered"),
    }));
  })();

  const startFromItem = (r: NotOrdered) => setDraft({
    quotation_id: r.quotation_id, quotation_item_id: r.item_id, product_id: null,
    title: `${r.party_name ?? "Customer"}${r.quotation_code ? ` · ${r.quotation_code}` : ""}`,
    item_text: "", qty: String(Number(r.quantity) || 1), supplier: "", phone: "", ordered_on: today,
    // Default: two days before the customer's delivery date, else one week.
    expected_on: r.expected_delivery_date && addDays(r.expected_delivery_date, -2) > today ? addDays(r.expected_delivery_date, -2) : addDays(today, 7),
    note: "",
  });
  const startFromStock = (r: StockToBuy) => setDraft({
    quotation_id: null, quotation_item_id: null, product_id: r.product_id, title: `Stock purchase · ${r.product_name ?? "Item"}`,
    item_text: `${r.product_name ?? "Item"}${r.product_code ? ` (${r.product_code})` : ""}`, qty: String(Number(r.short) || 1),
    supplier: "", phone: "", ordered_on: today,
    expected_on: r.first_delivery && addDays(r.first_delivery, -2) > today ? addDays(r.first_delivery, -2) : addDays(today, 7),
    note: (r.orders ?? []).map((o) => `${o.party ?? "Customer"}${o.code ? ` ${o.code}` : ""} × ${Number(o.qty)}`).join(", ").slice(0, 300),
  });
  const startBlank = () => setDraft({ quotation_id: null, quotation_item_id: null, product_id: null, title: "Stock purchase / other", item_text: "",
    qty: "1", supplier: "", phone: "", ordered_on: today, expected_on: addDays(today, 7), note: "" });

  const save = async () => {
    if (!draft || busy === "save") return;
    if (!draft.supplier.trim()) return toast.error("Supplier-ന്റെ പേര് എഴുതുക");
    if (!draft.quotation_item_id && !draft.item_text.trim()) return toast.error("എന്താണ് order ചെയ്തത് എന്ന് എഴുതുക");
    if (!(Number(draft.qty) > 0)) return toast.error("Quantity ശരിയല്ല");
    if (draft.expected_on < draft.ordered_on) return toast.error("വരേണ്ട തീയതി order തീയതിക്ക് മുമ്പാകരുത്");
    if (draft.ordered_on > today) return toast.error("Order തീയതി ഭാവിയിലാകരുത്");
    setBusy("save");
    if (draft.quotation_id && draft.quotation_item_id) {
      try {
        await assignCreditorItems(draft.quotation_id, [draft.quotation_item_id], draft.supplier, draft.phone, draft.expected_on,
          [draft.item_text.trim(), draft.note.trim()].filter(Boolean).join("\n"));
        toast.success("Assigned to creditor. Track it under Waiting.");
        setDraft(null);
        setTab("waiting");
        void load();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not assign the creditor.");
      } finally {
        setBusy(null);
      }
      return;
    }
    let creditor: WorkCreditor;
    try {
      creditor = await registerWorkCreditor(draft.supplier, draft.phone);
    } catch (error) {
      setBusy(null);
      return toast.error((error as Error).message);
    }
    const { error } = await db.from("supplier_orders").insert({
      creditor_id: creditor.id,
      quotation_id: draft.quotation_id, quotation_item_id: draft.quotation_item_id, product_id: draft.product_id,
      supplier_name: creditor.vendor_name, item_text: draft.item_text.trim() || null, qty: Number(draft.qty),
      ordered_on: draft.ordered_on, expected_on: draft.expected_on, note: draft.note.trim() || null,
      supplier_phone: draft.phone.trim() || creditor.work_phone || phoneOf[creditorKey(draft.supplier)] || null,
      // First chase two days before the promised date (or on it, for short promises).
      next_followup_on: addDays(draft.expected_on, -2) > draft.ordered_on ? addDays(draft.expected_on, -2) : draft.expected_on,
    });
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success(`Saved. ${fmt(draft.expected_on)} കഴിഞ്ഞിട്ടും വന്നില്ലെങ്കിൽ alert വരും.`);
    setDraft(null); setTab("waiting"); void load();
  };

  const update = async (o: Order, patch: Partial<Pick<Order, "status" | "expected_on" | "progress">>, ok: string) => {
    setBusy(o.id);
    const { data, error } = await db.from("supplier_orders").update(patch).eq("id", o.id).eq("status", o.status).select("id").maybeSingle();
    setBusy(null);
    if (error) return toast.error(error.message);
    if (!data) { toast.error("This order changed. Please check its current status."); void load(); return; } toast.success(ok); void load();
  };

  const saveFollowUp = async () => {
    if (!follow) return;
    const o = follow.order;
    if (follow.expected_on < o.ordered_on) return toast.error("വരേണ്ട തീയതി order തീയതിക്ക് മുമ്പാകരുത്");
    setBusy(o.id);
    const { error } = await db.from("supplier_orders").update({
      progress: follow.progress, expected_on: follow.expected_on, followup_note: follow.note.trim() || null,
      last_followup_on: today, next_followup_on: follow.next || null,
    }).eq("id", o.id);
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success(follow.next ? `Saved. അടുത്ത call ${fmt(follow.next)}.` : "Saved.");
    setFollow(null); void load();
  };

  const openFollow = (o: Order) => setFollow({
    order: o, progress: o.progress ?? "given", expected_on: o.expected_on, note: o.followup_note ?? "",
    next: addDays(today, o.progress === "ready" ? 1 : 2),
  });

  // "Details sent to creditor" tick for one quotation + creditor (who and when are saved).
  const [staffNames, setStaffNames] = useState<Record<string, string>>({});
  useEffect(() => {
    (async () => {
      try {
        const { data } = await db.from("profiles").select("user_id,display_name");
        setStaffNames(Object.fromEntries(((data ?? []) as { user_id: string; display_name: string | null }[]).map((p) => [p.user_id, p.display_name || "Staff"])));
      } catch { /* names are only a label; the tick still works without them */ }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const markSent = async (quoteId: string | null, supplier: string, sent: boolean) => {
    const key = `sent:${quoteId}:${supplier}`;
    setBusy(key);
    const { error } = await db.rpc("mark_creditor_details_sent", { p_quote: quoteId, p_supplier: supplier, p_sent: sent });
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success(sent ? "Details അയച്ചു എന്ന് രേഖപ്പെടുത്തി" : "Tick മാറ്റി");
    await load();
  };
  const copy = async (text: string, ok: string) => {
    try { await navigator.clipboard.writeText(text); toast.success(ok); } catch { toast.error("Copy ചെയ്യാൻ പറ്റിയില്ല"); }
  };

  const markTold = async (rows: Order[], day: string) => {
    setBusy(rows[0].id);
    const { error } = await db.from("supplier_orders").update({ customer_told_at: new Date().toISOString(), planned_delivery_on: day })
      .in("id", rows.map((r) => r.id));
    setBusy(null);
    if (error) return toast.error(error.message);
    toast.success("Delivery plan saved on the supplier order."); void load(); void load();
  };

  return (
    <AdminShell>
      <div className="space-y-4">
        <div className="admin-page-head flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="admin-accent-tile admin-accent-blush flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><Truck className="h-5 w-5" /></div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl">Supplier Orders</h1>
              <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                Custom item creditor-ന് കൊടുത്താൽ ഇവിടെ എഴുതുക: ആർക്ക്, എന്ന്, എന്ന് റെഡിയാകും. Call ചെയ്യേണ്ട ദിവസവും തീയതി കഴിഞ്ഞതും രാവിലെ 10-ന് alert ആയി വരും.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void load()} disabled={loading}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <><RefreshCw className="mr-2 h-4 w-4" />Refresh</>}</Button>
            <Button variant="outline" onClick={openNewCreditor}>Add creditor</Button><Button onClick={startBlank}><PackagePlus className="mr-2 h-4 w-4" />New supplier order</Button>
          </div>
        </div>

        {onlyQuote && (
          <div className="flex items-center justify-between rounded-lg border bg-muted/40 px-3 py-2 text-sm">
            <span>Showing one order only.</span>
            <Button variant="ghost" size="sm" onClick={() => { const n = new URLSearchParams(params); n.delete("q"); setParams(n); }}>Show all</Button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button type="button" onClick={() => setTab("todo")} className={`rounded-xl border p-3 text-left ${todoCount ? "border-amber-300 bg-amber-50/60 dark:bg-amber-950/20" : ""}`}>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Not ordered yet</p><p className="mt-1 text-2xl font-semibold">{todoCount}</p>
          </button>
          <button type="button" onClick={() => setTab("waiting")} className="rounded-xl border p-3 text-left">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Waiting from supplier</p><p className="mt-1 text-2xl font-semibold">{waiting.length}</p>
          </button>
          <button type="button" onClick={() => setTab("creditor")} className={`rounded-xl border p-3 text-left ${late || callsDue ? "border-destructive/30 bg-destructive/10" : ""}`}>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Late · calls due</p><p className="mt-1 text-2xl font-semibold">{late} · {callsDue}</p>
          </button>
          <button type="button" onClick={() => setTab("arrived")} className={`rounded-xl border p-3 text-left ${arrived.length ? "border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/20" : ""}`}>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Arrived, tell customer</p><p className="mt-1 text-2xl font-semibold">{arrived.length}</p>
          </button>
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="todo">Not ordered yet ({todoCount})</TabsTrigger>
            <TabsTrigger value="waiting">Waiting ({waiting.length})</TabsTrigger>
            <TabsTrigger value="creditor">By creditor ({byCreditor.length} with pending work)</TabsTrigger>
            <TabsTrigger value="arrived">Arrived ({arrived.length})</TabsTrigger>
            <TabsTrigger value="done">Done ({done.length})</TabsTrigger>
          </TabsList>
        </Tabs>

        {loading ? <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div> : (
          <div className="space-y-2">
            {tab === "todo" && buyRows.length > 0 && (
              <div className="space-y-2">
                <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Stock to buy · confirmed orders-ന് stock തികയില്ല</p>
                {buyRows.map((r) => (
                  <div key={r.product_id} className="flex items-center gap-3 rounded-xl border border-amber-300 bg-card p-3">
                    <Thumb src={r.image_url} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{r.product_name ?? "Item"}{r.product_code ? <span className="text-muted-foreground"> · {r.product_code}</span> : null}</p>
                      <p className="text-xs text-muted-foreground">
                        വേണ്ടത് {Number(r.needed)} · stock {Number(r.in_stock)}{Number(r.on_order) ? ` · ഓർഡർ ചെയ്തത് ${Number(r.on_order)}` : ""} · <b className="text-amber-700 dark:text-amber-400">വാങ്ങേണ്ടത് {Number(r.short)}</b>
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {(r.orders ?? []).map((o, i) => (
                          <span key={`${o.quotation_id}-${i}`}>{i ? ", " : ""}<Link to={`/admin/quotations/${o.quotation_id}`} className="text-primary hover:underline">{o.party ?? "Customer"}{o.code ? ` · ${o.code}` : ""}</Link> × {Number(o.qty)}</span>
                        ))}
                      </p>
                      <p className={`text-xs ${r.first_delivery && r.first_delivery < today ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                        First delivery: {r.first_delivery ? fmt(r.first_delivery) : "date not set"}
                      </p>
                    </div>
                    <Button size="sm" onClick={() => startFromStock(r)}>Order from…</Button>
                  </div>
                ))}
                {todoRows.length > 0 && <p className="pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Custom items</p>}
              </div>
            )}
            {tab === "todo" && (todoRows.length === 0
              ? (buyRows.length === 0 ? <Empty text="എല്ലാ custom item-ഉം stock-ഉം order ചെയ്തിട്ടുണ്ട്." /> : null)
              : todoRows.map((r) => (
                <div key={r.item_id} className="flex items-center gap-3 rounded-xl border bg-card p-3">
                  <Thumb src={r.image_url} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{r.description || "Custom item"} <span className="text-muted-foreground">× {Number(r.quantity) || 1}</span></p>
                    <p className="truncate text-xs text-muted-foreground">
                      <Link to={`/admin/quotations/${r.quotation_id}`} className="text-primary hover:underline">{r.party_name ?? "Customer"}{r.quotation_code ? ` · ${r.quotation_code}` : ""}</Link>
                      {r.party_place ? ` · ${r.party_place}` : ""}
                    </p>
                    <p className={`text-xs ${r.expected_delivery_date && r.expected_delivery_date < today ? "font-medium text-destructive" : "text-muted-foreground"}`}>
                      Customer delivery: {r.expected_delivery_date ? fmt(r.expected_delivery_date) : "date not set"}
                    </p>
                  </div>
                  <Button size="sm" onClick={() => startFromItem(r)}>Order from…</Button>
                </div>
              )))}

            {tab === "waiting" && (waiting.length === 0
              ? <Empty text="Supplier-ൽ നിന്ന് വരാനുള്ള ഒന്നുമില്ല." />
              : waitingGroups.map((g) => (
              <section key={g.key} aria-label={`${g.reference} · ${g.supplier}`} className="space-y-2 rounded-xl border bg-muted/30 p-2">
                <div className="flex flex-wrap items-center gap-2 px-1">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="break-words text-sm font-semibold">{g.quoteId
                      ? <Link to={`/admin/quotations/${g.quoteId}`} className="text-primary hover:underline">{g.reference}</Link> : g.reference}</p>
                    <p className="break-words text-xs text-muted-foreground">{g.supplier} · {g.rows.length} item waiting</p>
                  </div>
                  {g.quoteId && g.rows.some((o) => o.quotation_item_id) && (
                    <Button type="button" size="sm" variant="outline" disabled={pdfBusy}
                      aria-label={`One PDF for ${g.supplier}, ${g.reference}`}
                      onClick={() => void prepareCreditorPdf(g.supplier, g.quoteId!)}>
                      <FileDown className="mr-1 h-4 w-4" />{pdfBusy ? "Preparing…" : "ഒറ്റ PDF"}
                    </Button>
                  )}
                </div>
                {g.rows.map((o) => {
                const lt = lateness(o.status, o.expected_on, today);
                return (
                  <div key={o.id} className={`rounded-xl border bg-card p-3 ${lt.kind === "late" ? "border-destructive/40" : ""}`}>
                    <div className="flex items-center gap-3">
                      <Thumb src={orderImage(o)} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{orderWhat(o)} <span className="text-muted-foreground">× {Number(o.qty)}</span></p>
                        <p className="truncate text-xs text-muted-foreground">
                          <b className="text-foreground">{o.supplier_name}</b> · ordered {fmt(o.ordered_on)}
                          {o.quotation_id ? <> · for <Link to={`/admin/quotations/${o.quotation_id}`} className="text-primary hover:underline">{o.quotations?.party_name ?? "customer"}</Link></> : " · stock"}
                        </p>
                        {o.note && <p className="truncate text-xs text-muted-foreground">{o.note}</p>}
                        <FollowLine o={o} today={today} />
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-medium">{fmt(o.expected_on)}</p>
                        <Badge variant={lt.kind === "late" ? "destructive" : "secondary"} className="mt-1">
                          {lt.kind === "late" ? <AlertTriangle className="mr-1 h-3 w-3" /> : <Clock3 className="mr-1 h-3 w-3" />}{lt.label}
                        </Badge>
                        <p className="mt-1"><ProgressBadge p={o.progress} /></p>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
                      <Button size="sm" className="bg-emerald-700 text-white hover:bg-emerald-800" disabled={busy === o.id}
                        onClick={() => void update(o, { status: "received" }, o.quotation_id ? "Received. ഇനി customer-ന്റെ delivery plan ചെയ്യുക." : "Received.")}>
                        <CheckCircle2 className="mr-1 h-4 w-4" />Received
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy === o.id} onClick={() => openFollow(o)}>
                        <PhoneCall className="mr-1 h-4 w-4" />Followed up
                      </Button>
                      {(o.supplier_phone || phoneOf[creditorKey(o.supplier_name)]) && (
                        <Button size="sm" variant="ghost" asChild>
                          <a href={`tel:${o.supplier_phone || phoneOf[creditorKey(o.supplier_name)]}`}><Phone className="mr-1 h-4 w-4" />Call</a>
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground" disabled={busy === o.id}
                        onClick={() => { if (window.confirm("ഈ supplier order cancel ചെയ്യണോ?")) void update(o, { status: "cancelled" }, "Cancelled."); }}>
                        <XCircle className="mr-1 h-4 w-4" />Cancel
                      </Button>
                    </div>
                  </div>
                );
                })}
              </section>
              )))}

            {tab === "creditor" && <div className="flex flex-wrap items-center gap-2">
              <Input aria-label="Search creditors" className="max-w-sm" placeholder="Search creditors" value={creditorSearch} onChange={e => setCreditorSearch(e.target.value)} />
              <Button variant="outline" onClick={openNewCreditor}>Add creditor</Button>
              <Button variant="outline" onClick={() => void openDirectory()}>Manage creditors</Button>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Creditor order filters">
                <Button size="sm" variant={creditorFilter === "all" ? "default" : "outline"} aria-pressed={creditorFilter === "all"} onClick={() => setCreditorFilter("all")}>All creditors</Button>
                <Button size="sm" variant={creditorFilter === "waiting" ? "default" : "outline"} aria-pressed={creditorFilter === "waiting"} onClick={() => setCreditorFilter("waiting")}>Waiting orders ({waiting.length})</Button>
                <Button size="sm" variant={creditorFilter === "overdue" ? "default" : "outline"} aria-pressed={creditorFilter === "overdue"} onClick={() => setCreditorFilter("overdue")}>Overdue ({late})</Button>
              </div>
              {directoryError && <p role="status" className="text-sm text-muted-foreground">The saved directory could not load. Existing orders remain available.</p>}
            </div>}
            {tab === "creditor" && (directoryRows.length === 0
              ? <Empty text="ഒരു creditor-ന്റെ അടുത്തും പണി pending ഇല്ല." />
              : directoryRows.map((c) => (
                <div key={c.name} className={`rounded-xl border bg-card p-3 ${c.due ? "border-amber-300" : ""}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{c.name}</p>
                    <Badge variant="secondary">{c.rows.length} waiting</Badge>
                    <Badge variant="outline">{c.received.length} received</Badge>
                    {c.ready > 0 && <Badge className="bg-emerald-700 text-white hover:bg-emerald-700">{c.ready} ready, bring it</Badge>}
                    {c.late > 0 && <Badge variant="destructive">{c.late} late</Badge>}
                    {c.due > 0 && <Badge variant="outline" className="border-amber-400 text-amber-800 dark:text-amber-300">Call today</Badge>}
                    {(() => { const n = groupCreditorQuotations(c.rows).filter((g) => g.waiting.some((o) => !o.details_sent_at)).length; return n > 0 ? <Badge className="bg-amber-500 text-white hover:bg-amber-500">📤 {n} quotation details അയക്കാനുണ്ട്</Badge> : null; })()}
                    <div className="ml-auto flex gap-1">
                      {c.phone && <Button size="sm" variant="outline" asChild><a href={`tel:${c.phone}`}><Phone className="mr-1 h-4 w-4" />Call</a></Button>}
                      <Button disabled={!c.rows.length} size="sm" variant="outline"
                        onClick={() => void copy(creditorWaitingReport(c.name, c.rows, orderWhat), "Quotation-wise waiting list copied.")}>
                        <Copy className="mr-1 h-4 w-4" />Copy waiting report
                      </Button>
                      {c.rows.length > 0 && (c.phone
                        ? <Button size="sm" asChild className="bg-emerald-700 text-white hover:bg-emerald-800"><a href={creditorWhatsAppUrl(c.phone, creditorReminderText(c.name, c.rows, orderWhat, today))} target="_blank" rel="noopener noreferrer"><MessageCircle className="mr-1 h-4 w-4" />WhatsApp reminder</a></Button>
                        : <Button size="sm" variant="outline" onClick={() => void copy(creditorReminderText(c.name, c.rows, orderWhat, today), "Reminder copied. Creditor-ന്റെ phone ഇല്ല, WhatsApp-ൽ paste ചെയ്യുക.")}><MessageCircle className="mr-1 h-4 w-4" />Reminder copy</Button>)}
                    </div>
                  </div>

                  {groupCreditorQuotations([...c.rows, ...c.received]).map(group => (
                    <section key={group.quoteId ?? "stock"} className="mt-3 overflow-hidden rounded-md border" aria-label={group.reference}>
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/40 px-3 py-2">
                        <div className="min-w-0">
                          {group.quoteId
                            ? <Link className="break-words font-semibold text-primary underline" to={"/admin/quotations/" + group.quoteId}>{group.reference}</Link>
                            : <p className="font-semibold">{group.reference}</p>}
                          {group.quoteId && (group.waiting[0] ?? group.received[0])?.quotations?.party_name && (
                            <p className="break-words text-xs text-muted-foreground">{(group.waiting[0] ?? group.received[0]).quotations?.party_name}</p>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {group.waiting.length > 0 && (() => {
                            const unsent = group.waiting.filter((o) => !o.details_sent_at);
                            const sentRow = group.waiting.find((o) => o.details_sent_at);
                            const key = `sent:${group.quoteId}:${c.name}`;
                            return unsent.length
                              ? <Button type="button" size="sm" className="bg-amber-500 text-white hover:bg-amber-600" disabled={busy === key}
                                  aria-label={"Details sent to " + c.name + " for " + group.reference}
                                  onClick={() => void markSent(group.quoteId, c.name, true)}>
                                  <CheckCircle2 className="mr-1 h-4 w-4" />{sentRow ? `പുതിയ ${unsent.length} item അയച്ചു` : "Details അയച്ചു"}
                                </Button>
                              : <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800">
                                  <CheckCircle2 className="h-3.5 w-3.5" />അയച്ചു · {sentRow?.details_sent_at ? new Date(sentRow.details_sent_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : ""}{sentRow?.details_sent_by && staffNames[sentRow.details_sent_by] ? ` · ${staffNames[sentRow.details_sent_by]}` : ""}
                                  <button type="button" className="ml-1 underline" disabled={busy === key} onClick={() => void markSent(group.quoteId, c.name, false)}>Undo</button>
                                </span>;
                          })()}
                          <Badge variant="secondary">{group.waiting.length} waiting</Badge>
                          <Badge variant="outline">{group.received.length} received</Badge>
                          {group.quoteId && [...group.waiting, ...group.received].some(o => o.quotation_item_id) && (
                            <Button type="button" size="sm" variant="outline" disabled={pdfBusy}
                              aria-label={"Order PDF for " + group.reference}
                              onClick={() => void prepareCreditorPdf(c.name, group.quoteId!)}>
                              {pdfBusy ? "Preparing…" : "Order PDF"}
                            </Button>
                          )}
                        </div>
                      </div>
                      {!!group.waiting.length && <div className="divide-y px-3">
                        {group.waiting.map((o) => (
                          <div key={o.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                            <div className="min-w-0 flex-1 basis-36">
                              <p className="break-words">{orderWhat(o)} <span className="text-muted-foreground">× {Number(o.qty)}</span></p>
                              <p className={"text-xs " + (o.expected_on < today ? "font-medium text-destructive" : "text-muted-foreground")}>
                                Given {fmt(o.ordered_on)} · promised {fmt(o.expected_on)}
                              </p>
                              {(() => { const d = creditorDue(o.expected_on, today); return (
                                <p className="text-xs">
                                  <span className={"mr-1 rounded px-1.5 py-0.5 font-medium " + (d.kind === "late" ? "bg-destructive/10 text-destructive" : d.kind === "today" ? "bg-amber-100 text-amber-900" : d.kind === "soon" ? "bg-amber-50 text-amber-800" : "bg-muted text-muted-foreground")}>{d.label}</span>
                                  <span className="text-muted-foreground">Customer delivery: {o.quotations?.expected_delivery_date ? fmt(o.quotations.expected_delivery_date) : "date not set"}</span>
                                </p>); })()}
                              <FollowLine o={o} today={today} />
                            </div>
                            <ProgressBadge p={o.progress} />
                            <div className="flex flex-wrap justify-end gap-1">
                              <Button size="sm" variant="ghost" disabled={busy === o.id} onClick={() => openFollow(o)}>Update</Button>
                              <Button size="sm" variant="outline" disabled={busy === o.id}
                                onClick={() => void update(o, { status: "received" }, "Received. Check Arrived or Done for the next step.")}>Received</Button>
                            </div>
                          </div>
                        ))}
                      </div>}
                      {!!group.received.length && <details className="border-t px-3 py-2 text-sm" open={!group.waiting.length}>
                        <summary className="cursor-pointer font-medium">Received items ({group.received.length})</summary>
                        <ul className="mt-1 divide-y">
                          {group.received.map(o => (
                            <li key={o.id} className="py-2">
                              <p className="break-words">{orderWhat(o)} × {Number(o.qty)}</p>
                              <p className="text-xs text-muted-foreground">
                                Received {fmt(o.received_on)}{o.planned_delivery_on ? " · Delivery planned " + fmt(o.planned_delivery_on) : ""}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </details>}
                    </section>
                  ))}
                </div>
              )))}

            {tab === "arrived" && (arrived.length === 0
              ? <Empty text="Customer-നെ അറിയിക്കാനുള്ളത് ഒന്നുമില്ല." />
              : arrived.map(({ qid, rows, q, stillOut }) => {
                const day = dayFor[qid] ?? q?.expected_delivery_date ?? addDays(today, 1);
                const safeDay = day < today ? today : day;
                const lang = langFor[qid] ?? "ml";
                const msg = arrivedMessage(q?.party_name ?? null, rows.map(orderWhat), safeDay, today, lang);
                const phone = indianPhone(q?.party_phone);
                return (
                  <div key={qid} className="rounded-xl border border-emerald-300 bg-card p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link to={`/admin/quotations/${qid}`} className="font-medium text-primary hover:underline">{q?.party_name ?? "Customer"}{q?.quotation_id ? ` · ${q.quotation_id}` : ""}</Link>
                      <Link className="ml-auto text-xs font-medium text-primary underline" to={"/admin/warehouse?q=" + qid}>Check shipment readiness</Link>
                      {q?.party_place && <span className="text-sm text-muted-foreground">{q.party_place}</span>}
                      {q?.party_phone && <a href={`tel:${q.party_phone}`} className="text-sm text-muted-foreground hover:underline">{q.party_phone}</a>}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {rows.map((o) => (
                        <div key={o.id} className="flex items-center gap-2 rounded-lg border p-1.5 pr-3 text-sm">
                          <Thumb src={orderImage(o)} />
                          <div><p className="font-medium">{orderWhat(o)} × {Number(o.qty)}</p><p className="text-xs text-muted-foreground">Arrived {fmt(o.received_on)} from {o.supplier_name}</p></div>
                        </div>
                      ))}
                    </div>
                    {stillOut.length > 0 && (
                      <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                        ഈ order-ലെ {stillOut.length} സാധനം ഇനിയും creditor-ന്റെ അടുത്താണ് ({stillOut.map((o) => `${orderWhat(o)}, ${o.supplier_name}, ${fmt(o.expected_on)}`).join("; ")}). എല്ലാം ഒന്നിച്ച് delivery ചെയ്യണോ എന്ന് നോക്കുക.
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      <div>
                        <Label htmlFor={`day-${qid}`} className="text-xs">Delivery day</Label>
                        <div className="mt-1 flex gap-1">
                          <Button type="button" size="sm" variant={safeDay === today ? "default" : "outline"} className="h-9" onClick={() => setDayFor((m) => ({ ...m, [qid]: today }))}>Today</Button>
                          <Button type="button" size="sm" variant={safeDay === addDays(today, 1) ? "default" : "outline"} className="h-9" onClick={() => setDayFor((m) => ({ ...m, [qid]: addDays(today, 1) }))}>Tomorrow</Button>
                          <Input id={`day-${qid}`} type="date" min={today} className="h-9 w-40" value={safeDay} onChange={(e) => e.target.value && setDayFor((m) => ({ ...m, [qid]: e.target.value }))} />
                        </div>
                      </div>
                      <div>
                        <p className="text-xs font-medium">Customer writes in</p>
                        <div className="mt-1 flex gap-1">
                          <Button type="button" size="sm" variant={lang === "ml" ? "default" : "outline"} className="h-9" onClick={() => setLangFor((m) => ({ ...m, [qid]: "ml" }))}>മലയാളം</Button>
                          <Button type="button" size="sm" variant={lang === "en" ? "default" : "outline"} className="h-9" onClick={() => setLangFor((m) => ({ ...m, [qid]: "en" }))}>English</Button>
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 rounded-lg border bg-muted/40 p-2 text-sm">
                      <p className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Message to customer (you send it)</p>
                      <p className="whitespace-pre-wrap">{msg}</p>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" disabled={!phone} onClick={() => openWhatsAppApp(phone, msg)}>
                        <MessageCircle className="mr-1 h-4 w-4" />{phone ? "Open in WhatsApp" : "No phone on quotation"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => void copy(msg, "Message copied.")}><Copy className="mr-1 h-4 w-4" />Copy</Button>
                      <Button size="sm" className="ml-auto bg-emerald-700 text-white hover:bg-emerald-800" disabled={busy === rows[0].id}
                        onClick={() => void markTold(rows, safeDay)}>
                        <CheckCircle2 className="mr-1 h-4 w-4" />Customer told
                      </Button>
                    </div>
                  </div>
                );
              }))}

            {tab === "done" && (done.length === 0
              ? <Empty text="കഴിഞ്ഞ 60 ദിവസത്തിൽ ഒന്നുമില്ല." />
              : done.map((o) => (
                <div key={o.id} className="flex items-center gap-3 rounded-xl border bg-card p-3 text-sm">
                  <Thumb src={orderImage(o)} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{orderWhat(o)} <span className="text-muted-foreground">× {Number(o.qty)}</span></p>
                    <p className="truncate text-xs text-muted-foreground">{o.supplier_name}{o.quotations?.party_name ? ` · for ${o.quotations.party_name}` : ""}</p>
                  </div>
                  <Badge variant={o.status === "received" ? "secondary" : "outline"}>
                    {o.status === "received" ? `Received ${fmt(o.received_on)}${o.received_on && o.received_on > o.expected_on ? " (late)" : ""}${o.planned_delivery_on ? ` · delivery ${fmt(o.planned_delivery_on)}` : ""}` : "Cancelled"}
                  </Badge>
                </div>
              )))}
          </div>
        )}
      </div>

      <Dialog open={directoryOpen} onOpenChange={(open) => { if (!directoryBusy) { setDirectoryOpen(open); if (!open) setArchiveCandidate(null); } }}>
        <DialogContent className="max-h-[88vh] overflow-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Manage creditors</DialogTitle>
            <DialogDescription>One list for supplier orders. Removing a creditor blocks new orders but keeps all existing orders and history.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Button type="button" variant="outline" onClick={() => { setDirectoryOpen(false); openNewCreditor(); }}>Add creditor</Button>
            <details className="rounded-md border p-3">
              <summary className="cursor-pointer font-medium">Paste supplier names</summary>
              <Label className="mt-2 block" htmlFor="directory-paste">One name per line (no amounts or contacts)</Label>
              <textarea id="directory-paste" rows={5} className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
                value={pasteNames} onChange={event => setPasteNames(event.target.value)} />
              <Button size="sm" onClick={() => void importDirectory()} disabled={directoryBusy || !pasteNames.trim()}>Import supplier names</Button>
              {importSummary && <p className="mt-2 text-sm" role="status">{importSummary}</p>}
            </details>
            <Input aria-label="Find creditor to manage" placeholder="Find creditor" value={manageSearch} onChange={event => setManageSearch(event.target.value)} />
            <ul className="max-h-64 divide-y overflow-auto rounded-md border">
              {[...new Map([...suppliers, ...archived].map(n => [creditorKey(n), n])).values()]
                .filter(n => creditorKey(n).includes(creditorKey(manageSearch))).sort((a, b) => a.localeCompare(b)).map(name => {
                const isArchived = archived.some(n => creditorKey(n) === creditorKey(name));
                return <li key={name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span>{name}{isArchived && <span className="ml-2 text-xs text-muted-foreground">(Removed)</span>}</span>
                  {isArchived ? <Button size="sm" variant="outline" disabled={directoryBusy} onClick={() => void updateArchive(name, false)}>Restore</Button>
                    : <Button size="sm" variant="ghost" disabled={directoryBusy} onClick={() => setArchiveCandidate(name)}>Remove</Button>}
                </li>;
              })}
            </ul>
            {archiveCandidate && <div role="group" aria-label="Confirm creditor removal" className="space-y-2 rounded-md border p-3 text-sm">
              <p>Remove {archiveCandidate} from new orders? Existing orders will remain available.</p>
              <div className="flex gap-2">
                <Button variant="destructive" size="sm" disabled={directoryBusy} onClick={() => void updateArchive(archiveCandidate, true)}>Remove from new orders</Button>
                <Button variant="outline" size="sm" disabled={directoryBusy} onClick={() => setArchiveCandidate(null)}>Cancel</Button>
              </div>
            </div>}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!creditorExport} onOpenChange={(open) => { if (!open && !jpgBusy) setCreditorExport(null); }}>
        {creditorExport && <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{creditorExport.title}</DialogTitle>
            <DialogDescription>
              Only this creditor's assigned items are included. Price, tax, and totals fields are not included.
              Check the preview for phone numbers or prices printed inside an uploaded photo or sketch.
            </DialogDescription>
          </DialogHeader>
          <a className="text-sm font-medium text-primary underline" href={creditorExport.url} target="_blank" rel="noopener noreferrer">Preview PDF</a>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={slipChecked} onChange={event => setSlipChecked(event.target.checked)} />
            I checked the slip and images: no customer phone number, rate, amount, or total.
          </label>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!slipChecked} onClick={() => downloadBlob(creditorExport.blob, creditorExport.fileName)}>Download PDF</Button>
            <Button disabled={!slipChecked} onClick={() => void shareCreditorPdf()}>Share PDF</Button>
            {!jpgPages ? <Button variant="outline" disabled={!slipChecked || jpgBusy} onClick={() => void prepareCreditorJpg()}>
              {jpgBusy ? "Preparing JPG…" : "Prepare JPG"}
            </Button> : <>
              <Button variant="outline" disabled={!slipChecked} onClick={() => jpgFiles().forEach(file => downloadBlob(file, file.name))}>Download JPG</Button>
              <Button disabled={!slipChecked} onClick={() => void shareCreditorJpg()}>Share JPG</Button>
            </>}
          </div>
        </DialogContent>}
      </Dialog>

      <Dialog open={!!draft} onOpenChange={(open) => { if (!open && busy !== "save") setDraft(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Supplier order</DialogTitle>
            <DialogDescription>{draft?.title}</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-3 text-sm">
              {draft.quotation_item_id ? (
                <CustomOrderCreditorPicker name={draft.supplier} onSelect={creditor =>
                  setDraft(value => value && ({ ...value, supplier: creditor?.vendor_name ?? "", phone: creditor?.work_phone ?? "" }))} />
              ) : <>
              <div>
                <div className="flex items-center justify-between gap-2"><Label htmlFor="so-supplier">Creditor / supplier</Label><Button size="sm" variant="ghost" onClick={openNewCreditor}>Add creditor</Button></div>
                <Input id="so-supplier" list="so-suppliers" autoFocus value={draft.supplier} maxLength={120} placeholder="Supplier / creditor name"
                  onChange={(e) => setDraft({ ...draft, supplier: e.target.value })} />
                <datalist id="so-suppliers">{creditors.map(c => <option key={c.id} value={c.vendor_name} />)}</datalist>
              </div>
              <div>
                <Label htmlFor="so-phone">Creditor phone (optional)</Label>
                <Input id="so-phone" type="tel" inputMode="tel" maxLength={20} placeholder={phoneOf[creditorKey(draft.supplier)] || "98…"} value={draft.phone}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
              </div>
              </>}
              <div>
                <Label htmlFor="so-what">{draft.quotation_item_id ? "Extra detail (optional)" : "What was ordered"}</Label>
                <Input id="so-what" value={draft.item_text} maxLength={300} placeholder={draft.quotation_item_id ? "e.g. walnut finish, 6×7 ft" : "e.g. 3-door wardrobe, white"}
                  onChange={(e) => setDraft({ ...draft, item_text: e.target.value })} />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div><Label htmlFor="so-qty">Qty</Label><Input id="so-qty" readOnly={!!draft.quotation_item_id} type="number" min="1" inputMode="decimal" value={draft.qty} onChange={(e) => setDraft({ ...draft, qty: e.target.value })} /></div>
                <div className="col-span-2"><Label htmlFor="so-on">Ordered on</Label><Input id="so-on" readOnly={!!draft.quotation_item_id} type="date" max={today} value={draft.ordered_on} onChange={(e) => setDraft({ ...draft, ordered_on: e.target.value })} /></div>
              </div>
              <div>
                <Label htmlFor="so-exp">Supplier promised by</Label>
                <Input id="so-exp" type="date" min={draft.ordered_on} value={draft.expected_on} onChange={(e) => setDraft({ ...draft, expected_on: e.target.value })} />
                <div className="mt-1 flex gap-1">
                  {[7, 15, 30].map((d) => <Button key={d} type="button" size="sm" variant="outline" className="h-7 px-2 text-xs"
                    onClick={() => setDraft({ ...draft, expected_on: addDays(draft.ordered_on, d) })}>+{d} days</Button>)}
                </div>
              </div>
              <div><Label htmlFor="so-note">Note (optional)</Label><Input id="so-note" value={draft.note} maxLength={500} placeholder="e.g. advance paid ₹2,000, phone 98…" onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy === "save"}>Cancel</Button>
            <Button onClick={() => void save()} disabled={busy === "save"}>{busy === "save" && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!newCreditor} onOpenChange={open => { if (!open && busy !== "creditor") setNewCreditor(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Add creditor</DialogTitle><DialogDescription>Save the maker in the existing creditor directory. No Worker record is required.</DialogDescription></DialogHeader>
          <form className="space-y-3" onSubmit={event => { event.preventDefault(); void addCreditor(); }}>
            <div><Label htmlFor="new-creditor-name">Creditor name</Label><Input id="new-creditor-name" required minLength={2} maxLength={120} value={newCreditor?.name ?? ""} onChange={event => setNewCreditor(old => old && ({ ...old, name: event.target.value }))} /></div>
            <div><Label htmlFor="new-creditor-phone">Phone (optional)</Label><Input id="new-creditor-phone" type="tel" maxLength={20} value={newCreditor?.phone ?? ""} onChange={event => setNewCreditor(old => old && ({ ...old, phone: event.target.value }))} /></div>
            <DialogFooter><Button type="button" variant="outline" disabled={busy === "creditor"} onClick={() => setNewCreditor(null)}>Cancel</Button><Button type="submit" disabled={busy === "creditor" || (newCreditor?.name.trim().length ?? 0) < 2}>Save creditor</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!follow} onOpenChange={(open) => { if (!open) setFollow(null); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Follow-up · {follow?.order.supplier_name}</DialogTitle>
            <DialogDescription>{follow ? `${orderWhat(follow.order)} × ${Number(follow.order.qty)}` : ""}</DialogDescription>
          </DialogHeader>
          {follow && (
            <div className="space-y-3 text-sm">
              <div>
                <Label>Where is it?</Label>
                <div className="mt-1 grid grid-cols-3 gap-1">
                  {(["given", "in_work", "ready"] as SupplierProgress[]).map((p) => (
                    <Button key={p} type="button" size="sm" variant={follow.progress === p ? "default" : "outline"} onClick={() => setFollow({ ...follow, progress: p })}>{PROGRESS_LABEL[p]}</Button>
                  ))}
                </div>
              </div>
              <div>
                <Label htmlFor="fu-exp">Promised by</Label>
                <Input id="fu-exp" type="date" min={follow.order.ordered_on} value={follow.expected_on} onChange={(e) => setFollow({ ...follow, expected_on: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="fu-note">What they said (optional)</Label>
                <Input id="fu-note" maxLength={300} value={follow.note} placeholder="e.g. polish pending, Friday ready" onChange={(e) => setFollow({ ...follow, note: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="fu-next">Next call</Label>
                <Input id="fu-next" type="date" min={today} value={follow.next} onChange={(e) => setFollow({ ...follow, next: e.target.value })} />
                <div className="mt-1 flex gap-1">
                  {[1, 2, 3, 7].map((d) => <Button key={d} type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setFollow({ ...follow, next: addDays(today, d) })}>+{d} day{d > 1 ? "s" : ""}</Button>)}
                  <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setFollow({ ...follow, next: "" })}>No call</Button>
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setFollow(null)}>Cancel</Button>
            <Button onClick={() => void saveFollowUp()} disabled={!!follow && busy === follow.order.id}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}

function ProgressBadge({ p }: { p: SupplierProgress }) {
  const cls = p === "ready" ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
    : p === "in_work" ? "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200" : "bg-muted text-muted-foreground";
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{PROGRESS_LABEL[p] ?? p}</span>;
}

function FollowLine({ o, today }: { o: Order; today: string }) {
  if (!o.last_followup_on && !o.next_followup_on) return null;
  const due = !!o.next_followup_on && o.next_followup_on <= today;
  return (
    <p className="truncate text-xs text-muted-foreground">
      {o.last_followup_on && <>Called {fmt(o.last_followup_on)}{o.followup_note ? `: ${o.followup_note}` : ""}</>}
      {o.last_followup_on && o.next_followup_on && " · "}
      {o.next_followup_on && <span className={due ? "font-medium text-amber-700 dark:text-amber-300" : ""}>Next call {o.next_followup_on === today ? "today" : fmt(o.next_followup_on)}</span>}
    </p>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground"><CheckCircle2 className="mx-auto mb-2 h-6 w-6" />{text}</div>;
}

export default SupplierOrdersPage;
