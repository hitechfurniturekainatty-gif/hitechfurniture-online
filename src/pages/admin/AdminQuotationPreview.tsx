import { useEffect, useMemo, useState } from "react";
import { usePipelineRoutes } from "@/lib/pipelineRoutes";
import { mergedQuotationItemNotes } from "@/lib/outputBooksNarration";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { AdminShell } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { A4Sheet } from "@/components/A4Sheet";
import { Logo } from "@/components/Logo";
import quoteHeaderArt from "@/assets/quote-header-art.jpg";
import quoteFooterWave from "@/assets/quote-footer-wave.png";
import sealSign from "@/assets/hitech-seal-signed.png";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { formatINR, formatINRNumber } from "@/lib/brand";
import { COMPANY, BANK_DETAILS } from "@/lib/companyInfo";
import { openWhatsAppApp } from "@/lib/whatsapp";
import {
  Loader2, ArrowLeft, Pencil, MessageCircle, Check, Download, HardHat,
  Image as ImageIcon, Hash, Ruler, FileText, Camera, User, CalendarDays,
} from "lucide-react";
import { isPO, type DocType } from "@/lib/docType";
import { DownloadShareMenu } from "@/components/admin/DownloadShareMenu";
import { shareLiveLink } from "@/lib/shareLink";
import { AttachedNotesButton } from "@/components/admin/AttachedNotesButton";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { shareFilesNative } from "@/lib/nativeShare";
import { ReceiptText, Share2, Star } from "lucide-react";
import { itemPhotoRoles, REFERENCE_LABEL } from "@/lib/itemPhotos";
import { allUrls } from "@/lib/firstUrl";
import { lazyImport } from "@/lib/lazyImport";
import { assignCreditorItems, eligibleCreditorItem, loadItemMakers, type ItemMaker } from "@/lib/workCreditors";
import { CustomOrderCreditorPicker } from "@/components/admin/CustomOrderCreditorPicker";
import { sanitizeCreditorWorkPdf } from "@/lib/creditorOrderPdf";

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
  quantity: number;
  unit_price: number;
  display_order: number;
  fulfillment_route?: string | null;
  stock_decision?: string | null;
  product_id?: string | null; delivered_at?: string | null; cancelled_qty?: number | null;
};

type Quotation = {
  ob_quote_no?: string | null;
  id: string;
  quotation_id: string;
  party_name: string;
  party_place: string;
  party_phone: string | null;
  party_address: string | null;
  quotation_date: string;
  expected_delivery_date: string | null;
  gst_percent: number;
  advance_amount: number;
  discount_amount: number;
  status: string;
  commercial_status?: string | null;
  notes: string | null;
  terms: string | null;
  show_seal_sign?: boolean | null;
  created_by: string | null;
  document_type: DocType;
  submitted_for_pricing_at?: string | null;
  source_task_id?: string | null;
};

type Worker = {
  id: string;
  name: string;
  whatsapp_number: string;
  trade: string | null;
};

const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

import { readQuotationBalances } from "@/lib/quotationPayments";
import { QuotationPaymentControls } from "@/components/admin/QuotationPaymentControls";

const AdminQuotationPreview = () => {
  const pipeRoutes = usePipelineRoutes();
  // Aggressive compression for WhatsApp share — photos display tiny in the PDF,
  // so 700px / q=0.6 stays sharp while cutting file size ~60%.
  const COMPRESSED_PDF_OPTIONS = { image: { maxSide: 700, jpegQuality: 0.6 } } as const;
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, isOfficeStaff, isMeasurementStaff, isWarehouse, isDelivery } = useAuth();
  const canShare = isOfficeStaff;
  // Pricing is restricted to admin + office staff. Warehouse, delivery, workers,
  // and measurement staff never see unit prices or line totals — they only see
  // an Advance / Balance summary so they can confirm collection at delivery.
  const canSeePrices = isOfficeStaff;
  // Measurement-only staff who already submitted the draft for pricing
  // can view this quotation but cannot edit it any more.
  const isFieldOnly = isMeasurementStaff && !isOfficeStaff;

  const [q, setQ] = useState<Quotation | null>(null);
  const [items, setItems] = useState<QItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  useEffect(() => {
    if (!loading && window.location.hash === "#quotation-payment") document.getElementById("quotation-payment")?.scrollIntoView();
  }, [loading, id]);
  const [paymentBalance, setPaymentBalance] = useState<number | null>(null);
  const [balanceUnavailable, setBalanceUnavailable] = useState(false);
  const confirmedPaymentOrder = !!q && ["finalized", "delivered", "completed"].includes(q.status ?? "") && !["closed", "lost", "cancelled"].includes(q.commercial_status ?? "");
  useEffect(() => {
    if (!id || !(isOfficeStaff || isDelivery || isWarehouse)) return;
    let active = true;
    setPaymentBalance(null); setBalanceUnavailable(false);
    void readQuotationBalances([id]).then(({ data, error }: {data: {pending_amount: number}[] | null; error: unknown}) => {
      if (!active) return;
      setBalanceUnavailable(!!error);
      if (data?.length) setPaymentBalance(Number(data[0].pending_amount));
    });
    return () => { active = false; };
  }, [id, isOfficeStaff, isDelivery, isWarehouse]);

  // The PDF/JPG tools are a large download (~8 s on a slow line). Fetch them
  // in the background once the page is idle so Share / Export starts at once.
  useEffect(() => {
    const w = window as unknown as {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const run = () => { void import("@/lib/quotationPdf").catch(() => undefined); };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run, { timeout: 4000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(run, 2500);
    return () => window.clearTimeout(t);
  }, []);
  const [createdByName, setCreatedByName] = useState<string | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [selectedWorker, setSelectedWorker] = useState("");
  const [jobNotes, setJobNotes] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [jobDueDate, setJobDueDate] = useState("");
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [generatingJob, setGeneratingJob] = useState(false);
  // Who already has each item, so staff can give 5 of 10 items to one maker
  // and the rest to others without double-assigning.
  const [itemMakers, setItemMakers] = useState<Record<string, ItemMaker[]>>({});
  const [lastAssigned, setLastAssigned] = useState<string | null>(null);
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  // "saved" = pick a registered worker (existing flow).
  // "direct" = skip worker selection and trigger native share sheet so the
  // admin can send the worker-safe file to ANY contact / WhatsApp group.
  const [assignMode, setAssignMode] = useState<"saved" | "direct">("saved");

  useEffect(() => {
    if (!id) return;
    (async () => {
      setLoading(true);
      const [{ data: quote }, { data: lines }] = await Promise.all([
        supabase.from("quotations").select("*").eq("id", id).maybeSingle(),
        supabase.from("quotation_items").select("*").eq("quotation_id", id).order("display_order", { ascending: true }),
      ]);
      if (!quote) {
        toast({ title: "Quotation not found", variant: "destructive" });
        navigate("/admin/quotations");
        return;
      }
      setQ(quote as Quotation);
      setItems((lines ?? []) as QItem[]);
      const cb = (quote as Quotation).created_by;
      if (cb) {
        const { data: prof } = await supabase
          .from("profiles")
          .select("display_name, email")
          .eq("user_id", cb)
          .maybeSingle();
        setCreatedByName(prof?.display_name || prof?.email || "Staff");
      } else {
        setCreatedByName(null);
      }
      setLoading(false);
    })();
  }, [id, navigate]);

  const subtotal = useMemo(
    () => items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0),
    [items]
  );
  const discount = Math.min(Math.max(0, Number(q?.discount_amount) || 0), subtotal);
  const taxable = Math.max(0, subtotal - discount);
  const gstAmount = Math.round(taxable * ((q?.gst_percent ?? 0) / 100) * 100) / 100;
  const grandTotal = taxable + gstAmount;
  const advance = Math.max(0, Number(q?.advance_amount) || 0);
  const balance = paymentBalance ?? Math.max(0, grandTotal - advance);

  const showDiscount = discount > 0;
  const showGst = (q?.gst_percent ?? 0) > 0 && gstAmount > 0;
  const showAdvance = advance > 0;
  const showPaymentStatus = !!q && ["finalized", "delivered", "completed"].includes(q.status ?? "");
  const hasAnyPrice = items.some((i) => Number(i.unit_price) > 0);

  const handleEdit = () => navigate(`/admin/quotations/${id}`);
  const handleDone = () => navigate("/admin/quotations");

  const po = isPO(q?.document_type);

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

  const markSent = async () => {
    // No-op under the simplified 4-status workflow. Sharing a PDF/JPG no
    // longer advances the status — only Advance Received or an admin's manual
    // change does. Kept as a stub so existing call sites compile.
    return;
  };

  // Share one or more JPG pages (page-by-page sequence). Tries the native
  // Web Share sheet first (WhatsApp picks all files in one bubble); on
  // unsupported devices we fall back to downloading every page and opening
  // the WhatsApp chat so the admin can attach them via the paperclip.
  const shareJpgPagesViaWhatsApp = async (
    blobs: Blob[],
    baseName: string,
    phone: string | null,
    message: string,
  ) => {
    const cleanPhone = (phone ?? "").replace(/[^0-9]/g, "");
    const isMulti = blobs.length > 1;
    const files = blobs.map((b, i) =>
      new File(
        [b],
        isMulti ? `${baseName}_Page${i + 1}.jpg` : `${baseName}.jpg`,
        { type: "image/jpeg" },
      ),
    );
    const navAny = navigator as any;

    if (navAny.canShare && navAny.canShare({ files })) {
      try {
        await navAny.share({ files, title: baseName, text: message });
        return;
      } catch (e) {
        console.warn("Share cancelled, falling back", e);
      }
    }

    files.forEach((f, idx) => {
      setTimeout(() => downloadBlob(f, f.name), idx * 250);
    });
    toast({
      title: isMulti ? `${files.length} images downloaded` : "Image downloaded",
      description: cleanPhone
        ? "Opening WhatsApp app now. Tap the paperclip and attach the downloaded images in order."
        : "Saved to this device.",
      duration: 8000,
    });
    if (cleanPhone) {
      setTimeout(() => openWhatsAppApp(cleanPhone, message), 400 + files.length * 250);
    }
  };

  const buildAndShare = async (mode: "share" | "download") => {
    if (!q) return;
    if (mode === "share" && !q.party_phone) {
      toast({ title: "No party phone on file", variant: "destructive" });
      return;
    }
    setSharing(true);
    try {
      // Lazy-load heavy PDF + rasteriser libs only when sharing
      const { generateQuotationPdf } = await lazyImport(() => import("@/lib/quotationPdf"));
      const data = {
        quotation_id: q.quotation_id,
        party_name: q.party_name,
        party_place: q.party_place,
        party_phone: q.party_phone,
        party_address: q.party_address,
        quotation_date: new Date(q.quotation_date).toLocaleDateString("en-IN"),
        expected_delivery_date: q.expected_delivery_date
          ? new Date(q.expected_delivery_date).toLocaleDateString("en-IN")
          : null,
        gst_percent: q.gst_percent,
        subtotal,
        discount_amount: discount,
        gst_amount: gstAmount,
        total: grandTotal,
        advance_amount: advance,
        balance_due: balance,
        notes: q.notes,
        terms: q.terms,
        show_seal_sign: !!q.show_seal_sign,
        is_po: isPO(q.document_type),
        items: items.map((it) => ({
          description: it.description,
          item_notes: mergedQuotationItemNotes(q.ob_quote_no, it),
          item_image_url: it.item_image_url,
          measurement: it.measurement,
          measurement_image_url: it.measurement_image_url,
          catalog_text: q.ob_quote_no ? null : it.catalog_text,
          catalog_image_url: it.catalog_image_url,
          fulfillment_route: it.fulfillment_route ?? null,
          stock_decision: it.stock_decision ?? null,
          sketch_url: it.sketch_url,
          site_photos: it.site_photos,
          quantity: it.quantity,
          unit_price: it.unit_price,
          amount: (it.quantity || 0) * (it.unit_price || 0),
        })),
      };
      const pdfBlob = await generateQuotationPdf(data, COMPRESSED_PDF_OPTIONS);
      const { pdfBlobToJpgPages } = await lazyImport(() => import("@/lib/pdfToJpg"));
      // Page-by-page output: high-resolution (3×) sequence so each page
      // stays sharp on its own and items are never split across two images.
      const blobs = await pdfBlobToJpgPages(pdfBlob);
      const baseName = q.quotation_id;
      const isMulti = blobs.length > 1;

      if (mode === "download") {
        blobs.forEach((b, i) => {
          const fn = isMulti ? `${baseName}_Page${i + 1}.jpg` : `${baseName}.jpg`;
          setTimeout(() => downloadBlob(b, fn), i * 250);
        });
        toast({ title: isMulti ? `${blobs.length} images downloaded` : "Image downloaded" });
        return;
      }

      const balanceLine = advance > 0 || showPaymentStatus
        ? `Total: ${formatINR(grandTotal)}\nAdvance Received: ${formatINR(advance)}\nBalance Due: ${formatINR(balance)}`
        : `Total: ${formatINR(grandTotal)}`;
      const msg = po
        ? `Hi ${q.party_name},\n\nPurchase Order ${q.quotation_id} attached.\nItems: ${items.length}\n\n— Hitech Furniture & Interiors`
        : `Dear ${q.party_name},\n\nPlease find attached our quotation ${q.quotation_id} from Hitech Furniture & Interiors.\n\n${balanceLine}\n\nThank you.`;

      await shareJpgPagesViaWhatsApp(blobs, baseName, q.party_phone, msg);
      await markSent();
    } catch (e: any) {
      console.error("Image share failed:", e);
      toast({ title: "Image generation failed", description: e?.message ?? "Try again.", variant: "destructive" });
    } finally {
      setSharing(false);
    }
  };

  // Build the raw multi-page PDF (no JPG rasterization). Used by the unified
  // Download/Share menu so admins can pick the format that matches who they
  // are sending it to (PDF for customers, JPG for workers/WhatsApp).
  const downloadPdf = async () => {
    if (!q) return;
    setSharing(true);
    try {
      const { generateQuotationPdf } = await lazyImport(() => import("@/lib/quotationPdf"));
      const data = {
        quotation_id: q.quotation_id,
        party_name: q.party_name,
        party_place: q.party_place,
        party_phone: q.party_phone,
        party_address: q.party_address,
        quotation_date: new Date(q.quotation_date).toLocaleDateString("en-IN"),
        expected_delivery_date: q.expected_delivery_date
          ? new Date(q.expected_delivery_date).toLocaleDateString("en-IN")
          : null,
        gst_percent: q.gst_percent,
        subtotal,
        discount_amount: discount,
        gst_amount: gstAmount,
        total: grandTotal,
        advance_amount: advance,
        balance_due: balance,
        notes: q.notes,
        terms: q.terms,
        show_seal_sign: !!q.show_seal_sign,
        is_po: isPO(q.document_type),
        items: items.map((it) => ({
          description: it.description,
          item_notes: mergedQuotationItemNotes(q.ob_quote_no, it),
          item_image_url: it.item_image_url,
          measurement: it.measurement,
          measurement_image_url: it.measurement_image_url,
          catalog_text: q.ob_quote_no ? null : it.catalog_text,
          catalog_image_url: it.catalog_image_url,
          fulfillment_route: it.fulfillment_route ?? null,
          stock_decision: it.stock_decision ?? null,
          sketch_url: it.sketch_url,
          site_photos: it.site_photos,
          quantity: it.quantity,
          unit_price: it.unit_price,
          amount: (it.quantity || 0) * (it.unit_price || 0),
        })),
      };
      const pdfBlob = await generateQuotationPdf(data);
      downloadBlob(pdfBlob, `${q.quotation_id}.pdf`);
      toast({ title: "PDF downloaded" });
    } catch (e: any) {
      console.error("PDF generation failed:", e);
      toast({
        title: "PDF generation failed",
        description: e?.message ?? "Try again.",
        variant: "destructive",
      });
    } finally {
      setSharing(false);
    }
  };

  const toggleItemSelection = (itemId: string, checked: boolean) => {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(itemId);
      else next.delete(itemId);
      return next;
    });
  };

  const creditorTaken = (itemId: string, makers = itemMakers) => (makers[itemId] ?? []).some(m => m.kind === "creditor");
  const assignableItems = (mode: "saved" | "direct", makers = itemMakers) =>
    items.filter(item => mode === "saved" || (eligibleCreditorItem(item) && !creditorTaken(item.id, makers)));
  const notGivenItems = (mode: "saved" | "direct", makers = itemMakers) =>
    assignableItems(mode, makers).filter(item => eligibleCreditorItem(item) && !(makers[item.id]?.length));

  const chooseAssignMode = (mode: "saved" | "direct", makers = itemMakers) => {
    setAssignMode(mode);
    const available = notGivenItems(mode, makers);
    // Items of one order are often split across makers, so tick nothing by default
    // unless only one item is left; staff tick the ones for this maker.
    setSelectedItemIds(new Set(available.length === 1 ? [available[0].id] : []));
  };

  const refreshItemMakers = async () => {
    try {
      const makers = await loadItemMakers(items.map(item => item.id));
      setItemMakers(makers);
      return makers;
    } catch {
      return itemMakers;
    }
  };

  const openAssignDialog = async (mode: "saved" | "direct" = "saved") => {
    if (!q) return;
    if (!items.length) {
      toast({ title: "No items to assign", description: "Add at least one saved item first.", variant: "destructive" });
      return;
    }
    setSelectedWorker("");
    setJobNotes("");
    setSupplierName("");
    setSupplierPhone("");
    // Creditor date: 2 days before the customer's date; with no customer date (or one already past), a week from today.
    // Same rule the database uses, so the PDF always shows the date that is saved. Staff can change it.
    const todayIst = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const plusDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const fromCustomer = q.expected_delivery_date ? plusDays(String(q.expected_delivery_date).slice(0, 10), -2) : null;
    setJobDueDate(fromCustomer && fromCustomer >= todayIst ? fromCustomer : plusDays(todayIst, 7));
    setLastAssigned(null);
    setItemMakers({});
    setSelectedItemIds(new Set());
    setAssignMode(mode);
    setAssignOpen(true);
    void refreshItemMakers().then(makers => chooseAssignMode(mode, makers));
    const { data, error } = await supabase.from("workers").select("id, name, whatsapp_number, trade")
      .eq("is_active", true).is("deleted_at", null).order("name");
    if (error) {
      setWorkers([]);
      if (mode === "saved") toast({ title: "Workers load failed", description: error.message, variant: "destructive" });
    } else {
      setWorkers((data ?? []) as Worker[]);
    }
  };

  const openCreditorDialog = () => openAssignDialog("direct");
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("assign") !== "1" || !q || loading || !items.length) return;
    const next = new URLSearchParams(searchParams); next.delete("assign"); setSearchParams(next, { replace: true });
    void openAssignDialog("direct");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, q, loading, items.length]);

  // After one maker is saved, stay open for the next maker while items are left.
  const afterAssigned = async (summary: string) => {
    const makers = await refreshItemMakers();
    const left = notGivenItems(assignMode, makers);
    if (left.length === 0) {
      setAssignOpen(false);
      setSelectedItemIds(new Set());
      setLastAssigned(null);
      return;
    }
    setLastAssigned(`${summary}. ${left.length} item(s) not given yet: tick them for the next maker, or close.`);
    setSelectedWorker("");
    setSupplierName("");
    setSupplierPhone("");
    setJobNotes("");
    setSelectedItemIds(new Set(left.length === 1 ? [left[0].id] : []));
  };

  const generateAndAssignJob = async (format: "jpg" | "pdf" | "assign" = "jpg") => {
    if (!q) return;
    const isDirect = assignMode === "direct";
    if (format === "assign" && !isDirect) return;
    let worker: Worker | undefined;
    if (!isDirect) {
      if (!selectedWorker) {
        toast({ title: "Select a worker", variant: "destructive" });
        return;
      }
      worker = workers.find((entry) => entry.id === selectedWorker);
      if (!worker) {
        toast({ title: "Worker not found", variant: "destructive" });
        return;
      }
      if (format === "jpg" && !worker.whatsapp_number?.trim()) {
        toast({ title: "Worker WhatsApp missing", description: `Add a WhatsApp number for ${worker.name} first.`, variant: "destructive" });
        return;
      }
    }

    const typedSupplier = supplierName.trim().replace(/\s+/g, " ");
    if (isDirect && typedSupplier.length < 2) {
      toast({ title: "Supplier / worker പേര് എഴുതുക", description: "ആർക്കാണ് ഈ പണി കൊടുക്കുന്നത് എന്ന് എഴുതിയാൽ മാത്രമേ follow-up ചെയ്യാൻ പറ്റൂ.", variant: "destructive" });
      return;
    }

    const chosenItems = items.filter((item) => selectedItemIds.has(item.id));
    if (chosenItems.length === 0) {
      toast({ title: "Select at least one item", description: "Choose which quotation items to assign.", variant: "destructive" });
      return;
    }

    setGeneratingJob(true);
    try {
      if (isDirect) {
        const ids = chosenItems.filter(eligibleCreditorItem).map(item => item.id);
        if (ids.length !== chosenItems.length) {
          toast({ title: "Select only undelivered custom items", variant: "destructive" });
          return;
        }
        try {
          await assignCreditorItems(q.id, ids, typedSupplier, supplierPhone, jobDueDate, jobNotes);
        } catch (error) {
          toast({ title: "Could not assign creditor work", description: (error as Error).message, variant: "destructive" });
          return;
        }
      }

      if (format === "assign") {
        toast({ title: "Creditor assignment saved", description: `${chosenItems.length} item(s) given to ${typedSupplier}. Track them in Incoming items.` });
        await afterAssigned(`${chosenItems.length} item(s) given to ${typedSupplier}`);
        return;
      }

      if (worker) {
        const { error } = await supabase.from("job_work_orders").insert({
          quotation_id: q.id,
          worker_id: worker.id,
          item_ids: chosenItems.map((item) => item.id),
          notes: jobNotes.trim() || null,
          status: "assigned",
          created_by: user?.id ?? null,
          ...(jobDueDate ? { due_at: new Date(`${jobDueDate}T18:00:00+05:30`).toISOString() } : {}),
        });
        if (error) {
          toast({ title: "Failed to create job", description: error.message, variant: "destructive" });
          return;
        }
      }

      const { generateJobWorkPdf } = await lazyImport(() => import("@/lib/quotationPdf"));
      // Worker-safe PDF: generateJobWorkPdf strips prices, GST and customer
      // contact details by design, so the same blob is safe whether we deliver
      // it as PDF or rasterised JPG.
      const jobDetails = {
        quotation_id: q.quotation_id,
        worker_name: (isDirect ? typedSupplier : worker?.name) ?? "Job Work",
        date: new Date().toLocaleDateString("en-IN"),
        notes: jobNotes.trim() || null,
        required_by: isDirect ? jobDueDate || null : null,
        items: chosenItems.map((item) => ({
          description: item.description,
          item_notes: isDirect ? item.item_notes : null,
          item_image_url: item.item_image_url,
          measurement: item.measurement,
          measurement_image_url: item.measurement_image_url,
          catalog_text: item.catalog_text,
          catalog_image_url: item.catalog_image_url,
          fulfillment_route: item.fulfillment_route ?? null,
          stock_decision: item.stock_decision ?? null,
          sketch_url: item.sketch_url,
          site_photos: item.site_photos,
          quantity: isDirect ? Math.max(0, item.quantity - (item.cancelled_qty ?? 0) - (item.fulfillment_route === "custom" ? Number((item as { ready_stock_qty?: number | null }).ready_stock_qty ?? 0) : 0)) : item.quantity,
        })),
      };
      const pdfBlob = await generateJobWorkPdf(isDirect ? sanitizeCreditorWorkPdf(jobDetails) : jobDetails,
        format === "jpg" ? COMPRESSED_PDF_OPTIONS : undefined);

      const jobRecipient = isDirect ? typedSupplier : worker?.name;
      const baseFilename = jobRecipient
        ? `JobWork-${q.quotation_id}-${jobRecipient.replace(/\s+/g, "_")}`
        : `JobWork-${q.quotation_id}`;
      const greeting = jobRecipient ? `Hi ${jobRecipient},` : "Hi,";
      const msg = `${greeting}\n\nNew job work assigned. Reference: ${q.quotation_id}\nItems: ${chosenItems.length}\n\n— Hitech Furniture & Interiors`;

      if (isDirect) {
        // Direct WhatsApp / native share sheet — let the admin pick any
        // contact or WhatsApp group from their phone.
        if (format === "pdf") {
          await shareFilesNative([pdfBlob], baseFilename, msg, "pdf");
        } else {
          const { pdfBlobToJpgPages } = await lazyImport(() => import("@/lib/pdfToJpg"));
          const blobs = await pdfBlobToJpgPages(pdfBlob);
          await shareFilesNative(blobs, baseFilename, msg, "jpg");
        }
        toast({
          title: "Ready to share",
          description: "Pick the contact or WhatsApp group from your phone's share sheet.",
        });
      } else if (format === "pdf") {
        downloadBlob(pdfBlob, `${baseFilename}.pdf`);
        toast({
          title: "Job PDF downloaded",
          description: `${chosenItems.length} item(s) assigned to ${worker!.name}. Attach the PDF on WhatsApp manually.`,
        });
      } else {
        const { pdfBlobToJpgPages } = await lazyImport(() => import("@/lib/pdfToJpg"));
        const blobs = await pdfBlobToJpgPages(pdfBlob);
        await shareJpgPagesViaWhatsApp(blobs, baseFilename, worker!.whatsapp_number, msg);
        toast({
          title: "Job work sent",
          description: `${chosenItems.length} item(s) assigned to ${worker!.name}${blobs.length > 1 ? ` (${blobs.length} pages)` : ""}`,
        });
      }
      await afterAssigned(`${chosenItems.length} item(s) given to ${jobRecipient ?? "the maker"}`);
    } catch (e: any) {
      console.error("Job image generation failed:", e);
      toast({ title: "Image generation failed", description: e?.message ?? "Try again.", variant: "destructive" });
    } finally {
      setGeneratingJob(false);
    }
  };

  if (loading || !q) {
    return (
      <AdminShell>
        <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      {/* Top action row (back) */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <Button variant="outline" size="sm" onClick={handleDone} className="h-9">
          <ArrowLeft className="mr-1 h-4 w-4" />
          <span className="hidden sm:inline">{po ? "Purchase Orders" : "Quotations"}</span>
        </Button>
        <span className="text-xs text-muted-foreground">{po ? "PO Preview" : "Digital Preview"}</span>
      </div>

      {isFieldOnly && q.submitted_for_pricing_at && (
        <div className="mb-3 flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
          <Check className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="text-sm">
            <p className="font-medium text-foreground">Submitted for pricing — view only</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              You've submitted measurements and items. Office staff will add prices and finalize. You can view this quotation but no longer edit it.
            </p>
          </div>
        </div>
      )}

      {/* Document — shown as one A4 page (shrinks to fit a phone) */}
      <div className="-mx-4 bg-slate-200/70 px-2 py-4 sm:mx-0 sm:rounded-lg sm:px-6 sm:py-6 print:m-0 print:bg-transparent print:p-0">
      <A4Sheet>
      <article className="w-full bg-white text-slate-900">
        {/* Header — logo + company block on the left, hero art on the right (sm+) */}
        <header className="relative overflow-hidden rounded-t-lg">
          <img
            src={quoteHeaderArt}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 h-[104px] w-[190px] sm:h-[180px] a4:h-[180px] sm:w-[330px] a4:w-[330px]"
          />
          <div className="relative min-h-[118px] px-5 pb-3 pt-4 sm:min-h-[150px] a4:min-h-[150px] sm:px-8 a4:px-8 sm:pt-6 a4:pt-6">
            <Logo className="h-14 w-auto sm:h-[72px] a4:h-[72px]" />
            <div className="mt-2 text-[11px] font-semibold leading-snug text-[#3B2A1C] sm:text-xs a4:text-xs">
              <p>Edapetty Shopping Centre,</p>
              <p>Edapetty, Kalpetta, Wayanad - 673122</p>
              <p>Ph: {COMPANY.phone}</p>
              <p>GSTIN: {COMPANY.gstin}</p>
            </div>
          </div>
        </header>

        {/* Title band + number / date */}
        <div className="flex flex-col gap-3 px-5 sm:flex-row a4:flex-row sm:items-center a4:items-center sm:justify-between a4:justify-between sm:px-8 a4:px-8">
          <div
            className="w-full max-w-[260px] bg-[#5E2D05] py-2 pl-5 text-lg font-bold uppercase tracking-[0.3em] text-white sm:text-xl a4:text-xl"
            style={{ clipPath: "polygon(0 0, 97% 0, 90% 100%, 0 100%)" }}
          >
            {po ? "Purchase Order" : "Quotation"}
          </div>
          <div className="sm:text-right a4:text-right">
            <div className="inline-flex items-center gap-3 rounded-xl bg-[#FBEFE4] px-3 py-2">
              <FileText className="h-5 w-5 shrink-0 text-[#5E2D05]" />
              <div className="leading-tight">
                <p className="text-[10px] text-[#3B2A1C]">{po ? "PO No." : "Quotation No."}</p>
                <p className="whitespace-nowrap text-sm font-bold text-[#1F140B] sm:text-base a4:text-base">{q.quotation_id.split(" / ")[0]}</p>
              </div>
              <span className="h-7 w-px bg-[#9C7B5E]/60" />
              <CalendarDays className="h-5 w-5 shrink-0 text-[#5E2D05]" />
              <div className="leading-tight">
                <p className="text-[10px] text-[#3B2A1C]">Date</p>
                <p className="whitespace-nowrap text-sm font-bold text-[#1F140B] sm:text-base a4:text-base">{fmtDate(q.quotation_date)}</p>
              </div>
            </div>
            {q.expected_delivery_date && (
              <p className="mt-1 text-[11px] text-[#3B2A1C]">
                Delivery Date: <span className="font-bold">{fmtDate(q.expected_delivery_date)}</span>
              </p>
            )}
          </div>
        </div>

        {/* Party — full width so long names never squeeze anything */}
        <section className="mx-5 mt-4 flex items-start gap-3 border-b border-[#D9B99B] pb-4 sm:mx-8 a4:mx-8">
          <User className="mt-1 h-7 w-7 shrink-0 text-[#5E2D05]" strokeWidth={1.5} />
          <div className="min-w-0">
            <p className="text-[11px] text-[#3B2A1C]">{po ? "Worker / Supplier" : "Quotation For"}</p>
            <p className="break-words text-lg font-bold text-[#1F140B]">{q.party_name}</p>
            <p className="break-words text-sm text-[#3B2A1C]">{q.party_place}</p>
            {q.party_address && <p className="mt-0.5 whitespace-pre-line text-sm text-[#3B2A1C]">{q.party_address}</p>}
            {q.party_phone && <p className="mt-0.5 text-sm text-[#3B2A1C]">Phone: {q.party_phone}</p>}
          </div>
        </section>

        {/* Items — table on sm+, stacked cards on mobile */}
        <section className="p-5 sm:p-8 a4:p-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-[#5E2D05]">Items</h2>

          {/* Mobile: stacked cards */}
          <div className="space-y-3 sm:hidden a4:hidden">
            {items.map((it, idx) => {
              const amt = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0);
              const photos = itemPhotoRoles(it);
              const hero = photos.main;
              const sitePics = allUrls(it.site_photos);
              const measurePics = allUrls(it.measurement_image_url);
              const sketchPics = allUrls(it.sketch_url);
              return (
                <article key={it.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex items-start justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
                    <p className="text-base font-semibold leading-tight text-slate-900">
                      <span className="text-slate-500">#{idx + 1}</span> {it.description}
                    </p>
                    {mergedQuotationItemNotes(q.ob_quote_no, it) && (
                      <p className="mt-1 whitespace-pre-line text-sm font-normal leading-snug text-slate-600">{mergedQuotationItemNotes(q.ob_quote_no, it)}</p>
                    )}
                    <span className="shrink-0 rounded-md bg-primary/10 px-2 py-0.5 text-sm font-bold text-primary">
                      <Hash className="-mt-0.5 mr-0.5 inline h-3 w-3" />{it.quantity}
                    </span>
                  </div>
                  <div className="space-y-3 p-3">
                    {hero ? (
                      <button type="button" onClick={() => setZoomImage(hero)} className="block w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
                        <img src={hero} alt={it.description} loading="lazy" className="h-auto w-full object-contain" />
                      </button>
                    ) : (
                      <div className="flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50">
                        <ImageIcon className="h-8 w-8 text-slate-400" />
                      </div>
                    )}

                    {photos.extras.length > 0 && (
                      <div className="grid grid-cols-3 gap-2">
                        {photos.extras.map((u, k) => (
                          <button key={k} type="button" onClick={() => setZoomImage(u)} className="aspect-square overflow-hidden rounded border border-slate-200 bg-white">
                            <img src={u} alt={`${it.description} photo ${k + 2}`} loading="lazy" className="h-full w-full object-cover" />
                          </button>
                        ))}
                      </div>
                    )}

                    {(it.measurement || it.measurement_image_url) && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-950">
                        <p className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide">
                          <Ruler className="h-3 w-3" /> Measurement
                        </p>
                        {it.measurement && (
                          <p className="whitespace-pre-line text-base font-medium leading-snug">{it.measurement}</p>
                        )}
                        {measurePics.map((u, k) => (
                          <button key={k} type="button" onClick={() => setZoomImage(u)} className="mt-2 block w-full overflow-hidden rounded border border-amber-200 bg-white">
                            <img src={u} alt={`Measurement ${k + 1}`} loading="lazy" className="h-auto w-full object-contain" />
                          </button>
                        ))}
                      </div>
                    )}

                    {((!q.ob_quote_no && it.catalog_text) || photos.reference) && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                        <p className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                          <FileText className="h-3 w-3" /> Catalog reference
                        </p>
                        {!q.ob_quote_no && it.catalog_text && <p className="whitespace-pre-line text-sm text-slate-700">{it.catalog_text}</p>}
                        {photos.references.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {photos.references.map((u, k) => (
                              <button key={k} type="button" onClick={() => setZoomImage(u)} className="h-16 w-16 shrink-0 overflow-hidden rounded border border-slate-200 bg-white">
                                <img src={u} alt={`Reference ${k + 1}`} loading="lazy" className="h-full w-full object-contain" />
                              </button>
                            ))}
                            <span className="text-xs italic text-amber-700">{REFERENCE_LABEL}</span>
                          </div>
                        )}
                      </div>
                    )}

                    {sketchPics.length > 0 && (
                      <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2">
                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Sketch</p>
                        {sketchPics.map((u, k) => (
                          <button key={k} type="button" onClick={() => setZoomImage(u)} className="block w-full overflow-hidden rounded border border-slate-200 bg-white">
                            <img src={u} alt={`Sketch ${k + 1}`} loading="lazy" className="h-auto w-full object-contain" />
                          </button>
                        ))}
                      </div>
                    )}

                    {sitePics.length > 0 && (
                      <div className="rounded-lg border border-slate-200 bg-white p-2">
                        <p className="mb-2 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                          <Camera className="h-3 w-3" /> Site photos ({sitePics.length})
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          {sitePics.map((u, k) => (
                            <button key={k} type="button" onClick={() => setZoomImage(u)} className="aspect-square overflow-hidden rounded border border-slate-200 bg-white">
                              <img src={u} alt={`Site ${k + 1}`} loading="lazy" className="h-full w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {hasAnyPrice && canSeePrices && (
                      <div className="flex items-center justify-between rounded-md bg-slate-50 px-2 py-1.5 text-sm">
                        <span className="text-slate-600">Price</span>
                        <span className="font-mono tabular-nums">
                          {formatINRNumber(it.unit_price)} <span className="ml-2 font-semibold text-slate-900">= {formatINRNumber(amt)}</span>
                        </span>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop: table */}
          <div className="hidden overflow-hidden rounded-lg border border-[#E6CDB5] sm:block a4:block">
            <table className="w-full text-sm">
              <thead className="bg-[#5E2D05] text-white">
                <tr>
                  <th className="w-10 px-3 py-2 text-left">Sl No</th>
                  <th className="px-3 py-2 text-left">Description</th>
                  <th className="px-3 py-2 text-left">Image</th>
                  <th className="px-3 py-2 text-left">Measurement</th>
                  <th className="w-20 px-3 py-2 text-right">Qty</th>
                  {hasAnyPrice && canSeePrices && <th className="w-28 px-3 py-2 text-right">Price (INR)</th>}
                  {hasAnyPrice && canSeePrices && <th className="w-32 px-3 py-2 text-right">Amount (INR)</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((it, idx) => {
                  const amt = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0);
                  const photos = itemPhotoRoles(it);
                  const measurePics = allUrls(it.measurement_image_url);
                  const sketchPics = allUrls(it.sketch_url);
                  const sitePics = allUrls(it.site_photos);
                  const thumb = (u: string, alt: string, k: number) => (
                    <button key={`${alt}-${k}`} type="button" onClick={() => setZoomImage(u)} className="h-12 w-12 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-50">
                      <img src={u} alt={alt} loading="lazy" className="h-full w-full object-contain" />
                    </button>
                  );
                  return (
                    <tr key={it.id} className="border-t border-[#E6CDB5] align-top odd:bg-white even:bg-[#FDF6EE]">
                      <td className="px-3 py-3 text-left text-slate-500 tabular-nums">{idx + 1}</td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-slate-900">{it.description}</p>
                        {mergedQuotationItemNotes(q.ob_quote_no, it) && <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-600">{mergedQuotationItemNotes(q.ob_quote_no, it)}</p>}
                        {!q.ob_quote_no && it.catalog_text && <p className="mt-0.5 text-xs text-slate-500">Ref: {it.catalog_text}</p>}
                        {measurePics.length > 0 && (
                          <div className="mt-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Measurement</p>
                            <div className="mt-0.5 flex flex-wrap gap-1.5">{measurePics.map((u, k) => thumb(u, `Measurement ${k + 1}`, k))}</div>
                          </div>
                        )}
                        {photos.references.length > 0 && (
                          <div className="mt-2">
                            <div className="flex flex-wrap items-end gap-1.5">{photos.references.map((u, k) => thumb(u, `Reference ${k + 1}`, k))}</div>
                            <span className="text-[10px] italic leading-tight text-amber-700">{REFERENCE_LABEL}</span>
                          </div>
                        )}
                        {sketchPics.length > 0 && (
                          <div className="mt-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Sketch</p>
                            <div className="mt-0.5 flex flex-wrap gap-1.5">{sketchPics.map((u, k) => thumb(u, `Sketch ${k + 1}`, k))}</div>
                          </div>
                        )}
                        {sitePics.length > 0 && (
                          <div className="mt-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Site photos ({sitePics.length})</p>
                            <div className="mt-0.5 flex flex-wrap gap-1.5">{sitePics.map((u, k) => thumb(u, `Site ${k + 1}`, k))}</div>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {photos.main ? (
                          <button type="button" onClick={() => setZoomImage(photos.main!)} className="block h-16 w-16 overflow-hidden rounded border border-slate-200 bg-slate-50">
                            <img src={photos.main} alt="" loading="lazy" className="h-full w-full object-contain" />
                          </button>
                        ) : (
                          <div className="h-16 w-16 rounded border border-dashed border-slate-200 bg-slate-50" />
                        )}
                        {photos.extras.length > 0 && (
                          <div className="mt-1.5 flex max-w-[8.5rem] flex-wrap gap-1.5">
                            {photos.extras.map((u, k) => (
                              <button key={k} type="button" onClick={() => setZoomImage(u)} className="h-16 w-16 overflow-hidden rounded border border-slate-200 bg-slate-50">
                                <img src={u} alt={`Photo ${k + 2}`} loading="lazy" className="h-full w-full object-contain" />
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-slate-700">{it.measurement || "—"}</td>
                      <td className="px-3 py-3 text-right font-medium tabular-nums">{it.quantity}</td>
                      {hasAnyPrice && canSeePrices && <td className="px-3 py-3 text-right font-mono tabular-nums">{formatINRNumber(it.unit_price)}</td>}
                      {hasAnyPrice && canSeePrices && <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold">{formatINRNumber(amt)}</td>}
                    </tr>
                  );
                })}
                {items.length === 0 && (
                  <tr><td colSpan={hasAnyPrice && canSeePrices ? 7 : 5} className="px-3 py-8 text-center text-slate-500">No items added.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Totals — full breakdown for admin/office only.
            Warehouse + delivery get just Advance / Balance so they can confirm
            collection without seeing item-level pricing or margins. */}
        {hasAnyPrice && !po && canSeePrices && (
          <section id="quotation-payment" className="scroll-mt-24 px-5 pb-2 sm:px-8 a4:px-8">
            <div className="ml-auto w-full max-w-sm overflow-hidden rounded-lg border border-[#E6CDB5] bg-[#FDF6EE] text-sm">
              <div className="flex justify-between px-4 py-2">
                <span className="text-slate-600">Subtotal (INR)</span>
                <span className="font-mono tabular-nums">{formatINRNumber(subtotal)}</span>
              </div>
              {showDiscount && (
                <div className="flex justify-between border-t border-slate-100 px-4 py-2">
                  <span className="text-slate-600">Discount (INR)</span>
                  <span className="font-mono tabular-nums text-emerald-700">− {formatINRNumber(discount)}</span>
                </div>
              )}
              {showGst && (
                <div className="flex justify-between border-t border-slate-100 px-4 py-2">
                  <span className="text-slate-600">GST {q.gst_percent}% (INR)</span>
                  <span className="font-mono tabular-nums">{formatINRNumber(gstAmount)}</span>
                </div>
              )}
              <div className="flex items-stretch border-t border-[#E6CDB5] bg-[#FBEFE4] text-base font-bold">
                <span className="flex-1 px-4 py-3 text-[#5E2D05]">Total Amount (INR)</span>
                <span className="flex items-center bg-[#5E2D05] px-4 font-mono tabular-nums text-white">{formatINR(grandTotal)}</span>
              </div>
              {(showAdvance || showPaymentStatus) && (
                <>
                  <div className="flex justify-between border-t border-slate-100 px-4 py-2">
                    <span className="text-slate-600">Advance Received (INR)</span>
                    <span className="font-mono tabular-nums">{formatINRNumber(advance)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 bg-amber-50 px-4 py-2 font-semibold">
                    <span>Balance Due</span>
                    <span className="font-mono tabular-nums">{balanceUnavailable ? "Unavailable" : formatINR(balance)}</span>
                  </div>
                </>
              )}
              {isOfficeStaff && showPaymentStatus && paymentBalance !== null && (
                <QuotationPaymentControls key={q.id} quotationId={q.id} code={q.quotation_id} customer={q.party_name} balance={confirmedPaymentOrder ? balance : 0} onBalance={setPaymentBalance} />
              )}
            </div>
          </section>
        )}
        {!canSeePrices && !po && (
          <section className="border-t-2 border-slate-300 bg-slate-50/70 p-5 sm:p-8 a4:p-8">
            <div className="ml-auto w-full max-w-sm overflow-hidden rounded-md border border-slate-200 bg-white text-sm shadow-sm">
              <div className="flex justify-between border-b border-slate-100 px-4 py-2">
                <span className="text-slate-600">Advance Received</span>
                <span className="font-mono tabular-nums">{formatINRNumber(advance)}</span>
              </div>
              <div className="flex items-center justify-between bg-amber-50 px-4 py-3 text-base font-semibold">
                <span>Balance to Collect</span>
                <span className="font-mono tabular-nums">{formatINR(balance)}</span>
              </div>
            </div>
          </section>
        )}

        {/* Notes */}
        {q.notes && (
          <section className="border-t border-slate-200 p-5 sm:p-8 a4:p-8">
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Notes</h3>
            <p className="whitespace-pre-line text-sm text-slate-700">{q.notes}</p>
          </section>
        )}

        {/* Bank details */}
        {!po && (
          <section className="mx-5 mt-4 rounded-lg bg-[#FBEFE4] p-4 text-xs sm:mx-8 a4:mx-8">
            <h3 className="mb-1 text-[13px] font-bold text-[#5E2D05]">Bank Details</h3>
            <p className="text-[#3B2A1C]">{BANK_DETAILS.bankName} — {BANK_DETAILS.branch}</p>
            <p className="text-[#3B2A1C]">A/C: {BANK_DETAILS.accountName}</p>
            <p className="font-mono text-[#3B2A1C]">{BANK_DETAILS.accountNumber} · IFSC {BANK_DETAILS.ifsc}</p>
          </section>
        )}

        {/* Terms */}
        {!po && q.terms && q.terms.trim() !== "" && (
          <section className="mx-5 mt-4 overflow-hidden rounded-lg bg-[#FBEFE4] sm:mx-8 a4:mx-8">
            <h3 className="border-b border-[#E6CDB5] px-4 py-2 text-[13px] font-bold text-[#5E2D05]">Terms &amp; Conditions</h3>
            <ol className="space-y-1 px-4 py-3 text-[11.5px] leading-snug text-[#3B2A1C]">
              {q.terms.split(/\r?\n/).filter((l) => l.trim() !== "").map((line, idx) => {
                const m = line.match(/^\s*(\d+)[.)]\s*(.*)$/);
                return (
                  <li key={idx} className="flex gap-2">
                    <span className="w-5 shrink-0 font-bold text-[#5E2D05]">{m ? `${m[1]}.` : "•"}</span>
                    <span>{m ? m[2] : line}</span>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {!po && q.show_seal_sign && (
          <div className="mt-4 flex justify-end px-5 sm:px-8 a4:px-8">
            <div className="text-center">
              <img src={sealSign} alt="Hitech seal and signature" className="h-24 w-auto" />
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[#5E2D05]">Authorised Signatory</p>
            </div>
          </div>
        )}

        {/* Thank you */}
        {!po && (
          <div className="mt-5 px-5 text-right sm:px-8 a4:px-8">
            <p className="font-serif text-3xl italic text-[#5E2D05]">Thank You</p>
            <span className="ml-auto block h-[2px] w-28 bg-[#F2A12B]" />
            <p className="mt-1 text-[10px] font-bold tracking-[0.25em] text-[#1F140B]">FOR YOUR ENQUIRY</p>
          </div>
        )}

        <footer className="px-4 pt-4 text-center text-[11px] text-slate-500">
          {createdByName && (
            <p>Created By: <span className="font-medium text-slate-700">{createdByName}</span></p>
          )}
        </footer>
        <img src={quoteFooterWave} alt="" aria-hidden="true" className="mt-2 block w-full rounded-b-lg" />
      </article>
      </A4Sheet>
      </div>

      {/* Sticky action bar */}
      <div className="sticky bottom-0 left-0 right-0 z-20 mt-4 -mx-4 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
        <div className="mx-auto flex max-w-4xl flex-wrap gap-2">
          {!(isFieldOnly && q.submitted_for_pricing_at) && (
            <Button variant="outline" onClick={handleEdit} className="h-11 flex-1 sm:flex-initial">
              <Pencil className="mr-2 h-4 w-4" />Edit
            </Button>
          )}
          {canShare && pipeRoutes.isOn("order_creditor") && (
            <Button
              variant="secondary"
              onClick={openCreditorDialog}
              disabled={sharing || generatingJob || items.length === 0}
              className="h-11 flex-1 sm:flex-initial"
              title="Give custom / to-make items to a creditor"
            >
              {generatingJob ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <HardHat className="mr-2 h-4 w-4" />}
              Assign to Creditor
            </Button>
          )}
          {canShare && (
            <Button
              onClick={() => buildAndShare("share")}
              disabled={sharing}
              className="h-11 flex-1 sm:flex-initial"
            >
              {sharing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <MessageCircle className="mr-2 h-4 w-4" />}
              Share via WhatsApp
            </Button>
          )}
          {canShare && (
            <DownloadShareMenu
              busy={sharing}
              onPdf={downloadPdf}
              onJpg={() => buildAndShare("download")}
              onShareLink={async () => {
                if (!q) return;
                await shareLiveLink({
                  kind: "quotation",
                  rowId: q.id,
                  message: `Quotation ${q.quotation_id} — live document (always latest):`,
                  phone: q.party_phone,
                  openWhatsApp: !!q.party_phone,
                });
              }}
              triggerClassName="h-11 flex-1 sm:flex-initial"
              pdfTooltip="PDF — full quotation for customer"
              jpgTooltip="JPG — high-res images for WhatsApp"
            />
          )}
          {canShare && q && (
            <Button variant="outline" asChild className="h-11 flex-1 sm:flex-initial">
              <Link to={`/admin/quotations/${q.id}/billing`}><ReceiptText className="mr-2 h-4 w-4" />Billing sheet</Link>
            </Button>
          )}
          {canShare && q && (q as any).share_token && (
            <Button variant="outline" className="h-11 flex-1 sm:flex-initial" title="Copy the customer feedback link (after delivery). Nothing is sent."
              onClick={async () => {
                const url = `${window.location.origin}/s/f/${(q as any).share_token}`;
                try { await navigator.clipboard.writeText(url); toast({ title: "Feedback link copied" }); }
                catch { window.prompt("Feedback link", url); }
              }}>
              <Star className="mr-2 h-4 w-4" />Feedback link
            </Button>
          )}
          {canShare && q && (
            <AttachedNotesButton quotationId={q.id} className="h-11 flex-1 sm:flex-initial" />
          )}
          <Button variant="secondary" onClick={handleDone} className="h-11 flex-1 sm:flex-initial">
            <Check className="mr-2 h-4 w-4" />Done
          </Button>
        </div>
      </div>

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-full flex-col gap-0 rounded-none p-0 sm:h-auto sm:max-h-[90vh] sm:max-w-2xl sm:rounded-lg">
          <DialogHeader className="shrink-0 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
            <DialogTitle className="font-display text-xl sm:text-2xl">Assign job to a creditor</DialogTitle>
          </DialogHeader>

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
            {/* Workers and creditors are one list now: only the creditor list is offered. */}
            <div className="hidden space-y-2">
              <Label>Send to</Label>
              <RadioGroup
                value={assignMode}
                onValueChange={(v) => chooseAssignMode(v as "saved" | "direct")}
                className="grid grid-cols-1 gap-2 sm:grid-cols-2"
              >
                <label className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 ${assignMode === "saved" ? "border-primary bg-primary/5" : "border-border"}`}>
                  <RadioGroupItem value="saved" id="mode-saved" className="mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">Saved Worker</p>
                    <p className="text-xs text-muted-foreground">Pick from your registered workers list.</p>
                  </div>
                </label>
                <label className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 ${assignMode === "direct" ? "border-primary bg-primary/5" : "border-border"}`}>
                  <RadioGroupItem value="direct" id="mode-direct" className="mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">Creditor · Custom Items</p>
                    <p className="text-xs text-muted-foreground">Select or add a creditor, then track custom items in Supplier Orders.</p>
                  </div>
                </label>
              </RadioGroup>
            </div>

            {assignMode === "saved" && (
            <div className="space-y-1.5">
              <Label>Worker</Label>
              <Select value={selectedWorker} onValueChange={setSelectedWorker}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a worker" />
                </SelectTrigger>
                <SelectContent>
                  {workers.map((worker) => (
                    <SelectItem key={worker.id} value={worker.id}>
                      {worker.name}{worker.trade ? ` · ${worker.trade}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {workers.length === 0 && (
                <p className="text-xs text-destructive">
                  No active workers found. Add a worker (with WhatsApp number) under Admin → Workers first.
                </p>
              )}
              {selectedWorker && (() => {
                const w = workers.find((x) => x.id === selectedWorker);
                if (!w) return null;
                const wa = (w.whatsapp_number ?? "").replace(/[^0-9]/g, "");
                return (
                  <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
                    <p className="font-semibold">{w.name}</p>
                    {w.trade && <p className="text-xs text-muted-foreground">{w.trade}</p>}
                    {wa ? (
                      <p className="mt-1 font-mono text-xs">WhatsApp: +{wa}</p>
                    ) : (
                      <p className="mt-1 text-xs text-destructive">
                        ⚠ No WhatsApp number on file. Add one before assigning.
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
            )}

            {assignMode === "direct" && (
              <div className="space-y-3">
                <CustomOrderCreditorPicker name={supplierName} onSelect={creditor => {
                  setSupplierName(creditor?.vendor_name ?? "");
                  setSupplierPhone(creditor?.work_phone ?? "");
                }} />
                <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-xs text-muted-foreground">
                  The custom items are recorded in <Link className="font-medium text-primary underline" to={"/admin/supplier-orders?q=" + q.id + "&tab=waiting"}>Supplier Orders</Link>.
                  After saving, open By creditor in Supplier Orders to review and share the order slip.
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="job-due">Ready date · എന്ന് ഷോപ്പിൽ എത്തണം</Label>
              <Input id="job-due" type="date" value={jobDueDate} onChange={(event) => setJobDueDate(event.target.value)} className="sm:w-56" />
              <p className="text-xs text-muted-foreground">ഈ തീയതി കഴിഞ്ഞിട്ടും എത്തിയില്ലെങ്കിൽ Production Board-ൽ Overdue ആയി കാണിക്കും.</p>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label>Items for this maker · ഈ ആൾക്ക് കൊടുക്കേണ്ടവ ടിക്ക് ചെയ്യുക</Label>
                <span className="text-xs text-muted-foreground">{selectedItemIds.size} selected</span>
              </div>
              {lastAssigned && <p className="rounded-md border border-emerald-300 bg-emerald-50 p-2 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">✓ {lastAssigned}</p>}
              {assignMode === "direct" && !items.some(eligibleCreditorItem) && <p className="text-sm text-muted-foreground">No undelivered custom items in this order.</p>}
              {notGivenItems(assignMode).length > 1 && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" className="h-9"
                    onClick={() => setSelectedItemIds(new Set(notGivenItems(assignMode).map(item => item.id)))}>
                    Select all not given yet ({notGivenItems(assignMode).length})
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setSelectedItemIds(new Set())}>Clear</Button>
                </div>
              )}
              <div className="max-h-72 space-y-2 overflow-auto rounded-md border border-border p-3">
                {items.map((item, index) => {
                  if (assignMode === "direct" && !eligibleCreditorItem(item)) return null;
                  const makers = itemMakers[item.id] ?? [];
                  const locked = assignMode === "direct" && creditorTaken(item.id);
                  return (
                    <label key={item.id} className={`flex items-start gap-3 rounded-md border p-3 ${locked ? "cursor-not-allowed border-border/40 bg-muted/40 opacity-70" : selectedItemIds.has(item.id) ? "border-primary bg-primary/5" : "border-border/60"}`}>
                      <Checkbox
                        checked={selectedItemIds.has(item.id)}
                        disabled={locked}
                        onCheckedChange={(checked) => toggleItemSelection(item.id, !!checked)}
                        aria-label={`Select item ${index + 1}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">Item #{index + 1}</p>
                        <p className="text-sm text-muted-foreground">{item.description}</p>
                        <p className="text-xs text-muted-foreground">Qty {Math.max(0, item.quantity - (item.cancelled_qty ?? 0))}{item.fulfillment_route === "custom" && Number((item as { ready_stock_qty?: number | null }).ready_stock_qty ?? 0) > 0 ? ` · ${Number((item as { ready_stock_qty?: number | null }).ready_stock_qty)} from shop, make ${Math.max(0, item.quantity - (item.cancelled_qty ?? 0) - Number((item as { ready_stock_qty?: number | null }).ready_stock_qty))}` : ""}{item.catalog_text ? ` · ${item.catalog_text}` : ""}</p>
                        {makers.length > 0 && (
                          <p className={`mt-1 text-xs font-medium ${locked ? "text-muted-foreground" : "text-amber-700 dark:text-amber-300"}`}>
                            Given to {makers.map(m => m.name).join(", ")} for this quotation{locked ? " · change it in Incoming items" : ""}
                          </p>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Notes for the creditor (no prices or customer phone)</Label>
              <Textarea
                rows={4}
                value={jobNotes}
                onChange={(event) => setJobNotes(event.target.value)}
                placeholder="Material, finish, deadline, special instructions..."
              />
            </div>
          </div>

          <DialogFooter className="shrink-0 flex-col-reverse gap-2 border-t border-border bg-background px-4 py-3 sm:flex-row sm:px-6 sm:py-4">
            <Button variant="outline" onClick={() => setAssignOpen(false)} disabled={generatingJob} className="w-full sm:w-auto">{lastAssigned ? "Done" : "Cancel"}</Button>
            {assignMode === "direct" && (
              <Button variant="outline" onClick={() => void generateAndAssignJob("assign")}
                disabled={generatingJob || !supplierName || selectedItemIds.size === 0} className="w-full sm:w-auto">
                Save only
              </Button>
            )}
            {assignMode === "direct" && <DownloadShareMenu
              busy={generatingJob}
              disabled={!supplierName || selectedItemIds.size === 0}
              onPdf={() => generateAndAssignJob("pdf")}
              onJpg={() => generateAndAssignJob("jpg")}
              triggerVariant="default"
              label="Save & send PDF"
              pdfTooltip="PDF for the creditor: no prices, no customer phone, no customer delivery date"
              jpgTooltip="JPG pages for WhatsApp: same creditor-safe copy"
            />}
            {assignMode === "saved" && <DownloadShareMenu
              busy={generatingJob}
              disabled={workers.length === 0 || !selectedWorker}
              onPdf={() => generateAndAssignJob("pdf")}
              onJpg={() => generateAndAssignJob("jpg")}
              triggerVariant="default"
              label="Assign & send"
              pdfTooltip="PDF — worker-safe (no prices / no customer phone)"
              jpgTooltip="JPG — send via WhatsApp to worker now"
            />}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {zoomImage && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-2"
          onClick={() => setZoomImage(null)}
        >
          <img
            src={zoomImage}
            alt="Zoom"
            className="max-h-full max-w-full object-contain"
            style={{ touchAction: "pinch-zoom" }}
            onClick={(e) => e.stopPropagation()}
          />
          <Button
            variant="secondary"
            size="sm"
            className="absolute right-3 top-3"
            onClick={() => setZoomImage(null)}
          >
            Close
          </Button>
        </div>
      )}
    </AdminShell>
  );
};

export default AdminQuotationPreview;
