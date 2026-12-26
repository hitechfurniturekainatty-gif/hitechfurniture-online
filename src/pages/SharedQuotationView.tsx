import { allUrls } from "@/lib/firstUrl";
import { useEffect, useState } from "react";
import { productImgProps } from "@/lib/productImage";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Image as ImageIcon, CheckCircle2, X, FileText, CalendarDays, User, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { itemPhotoRoles, REFERENCE_LABEL } from "@/lib/itemPhotos";
import { isCustomItem } from "@/lib/orderPhotoGate";
import { Logo } from "@/components/Logo";
import { COMPANY, BANK_DETAILS } from "@/lib/companyInfo";
import { A4Sheet } from "@/components/A4Sheet";
import quoteHeaderArt from "@/assets/quote-header-art.jpg";
import quoteFooterWave from "@/assets/quote-footer-wave.png";
import sealSign from "@/assets/hitech-seal-signed.png";

type Item = {
  id: string;
  description: string | null;
  quantity: number | null;
  measurement: string | null;
  item_image_url: string | null;
  measurement_image_url: string | null;
  catalog_text: string | null;
  catalog_image_url: string | null;
  sketch_url: string | null;
  site_photos: string | null;
  unit_price: number | null;
  total_price: number | null;
  fulfillment_route?: string | null;
  stock_decision?: string | null;
  item_notes?: string | null;
};

type Quotation = {
  id: string;
  quotation_id: string;
  party_name: string | null;
  party_phone: string | null;
  party_place: string | null;
  status: string | null;
  total_amount: number | null;
  advance_amount: number | null;
  notes: string | null;
  updated_at: string | null;
  commercial_status?: string | null;
  customer_approved_at?: string | null;
  quotation_date?: string | null;
  expected_delivery_date?: string | null;
  party_address?: string | null;
  discount_amount?: number | null;
  gst_percent?: number | null;
  terms?: string | null;
  show_seal_sign?: boolean | null;
};

// Quotations still open for the customer's decision.
const APPROVABLE = new Set(["lead", "quote_preparation", "quote_sent", "follow_up"]);

const CustomerApproval = ({ token, q, onApproved }: { token: string; q: Quotation; onApproved: (at: string) => void }) => {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (q.customer_approved_at) {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-emerald-300/70 bg-emerald-50 p-4 text-sm text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100">
        <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">ക്വട്ടേഷൻ അംഗീകരിച്ചു · Quotation approved</p>
          <p className="mt-0.5 text-xs">
            {new Date(q.customer_approved_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} — ഞങ്ങളുടെ ടീം ഉടൻ ബന്ധപ്പെടും. Our team will contact you shortly.
          </p>
        </div>
      </div>
    );
  }
  if (!APPROVABLE.has(q.commercial_status ?? "")) return null;

  const approve = async () => {
    if (busy) return;
    if (!window.confirm("ഈ ക്വട്ടേഷൻ അംഗീകരിക്കട്ടേ? · Approve this quotation?")) return;
    setBusy(true);
    setErr(null);
    const { data, error } = await (supabase as any).rpc("approve_shared_quotation", { p_token: token, p_note: note.trim() || null });
    setBusy(false);
    if (error || !data?.ok) {
      setErr(data?.error === "closed" ? "This quotation is closed. Please contact the showroom." : "Could not record approval. Please try again or call us.");
      return;
    }
    onApproved(data.approved_at ?? new Date().toISOString());
  };

  return (
    <div className="space-y-3 rounded-2xl border border-[#E6CDB5] bg-[#FDF6EE] p-4 dark:border-border dark:bg-card">
      <p className="text-sm font-semibold">ഈ ക്വട്ടേഷൻ ഇഷ്ടപ്പെട്ടോ? · Happy with this quotation?</p>
      <p className="text-xs text-muted-foreground">
        Approve ചെയ്താൽ ഞങ്ങളുടെ ടീം അഡ്വാൻസ്, ഡെലിവറി തീയതി എന്നിവ ഉറപ്പിക്കാൻ ബന്ധപ്പെടും. Approving lets our team contact you to fix the advance and delivery date.
      </p>
      <Textarea
        aria-label="Note or changes (optional)"
        className="bg-white text-base dark:bg-background"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={500}
        rows={2}
        placeholder="മാറ്റങ്ങൾ / കുറിപ്പ് (optional) · Any changes or note"
      />
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      <Button className="h-12 w-full bg-[#5E2D05] text-white hover:bg-[#8A4B1F]" onClick={approve} disabled={busy}>
        {busy ? <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 aria-hidden="true" className="mr-2 h-4 w-4" />}
        Approve quotation · അംഗീകരിക്കുന്നു
      </Button>
    </div>
  );
};

const SharedQuotationView = ({ hideAmounts = false }: { hideAmounts?: boolean } = {}) => {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<{ quotation: Quotation; items: Item[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    void (async () => {
      setLoading(true);
      const rpcName = hideAmounts ? "get_shared_delivery_note" : "get_shared_quotation";
      const { data: payload, error: rpcErr } = await supabase.rpc(rpcName as any, {
        p_token: token,
      });
      if (rpcErr || !payload) {
        setError(rpcErr?.message ?? "This link is invalid or has been revoked.");
      } else if ((payload as any)?.expired) {
        setExpired(true);
      } else {
        setData(payload as any);
      }
      setLoading(false);
    })();
  }, [token, hideAmounts]);

  if (loading) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (expired) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center p-6 text-center">
        <div>
          <p className="text-lg font-semibold">Link expired</p>
          <p className="mt-2 text-sm text-muted-foreground">
            This delivery note link is only valid for 24 hours after dispatch. Please request a fresh link from the office.
          </p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center p-6 text-center">
        <div>
          <p className="text-lg font-semibold">Quotation not available</p>
          <p className="mt-2 text-sm text-muted-foreground">{error ?? "Not found."}</p>
        </div>
      </div>
    );
  }

  const { quotation: q, items } = data;
  const shortCode = q.quotation_id.split(" / ")[0];
  const money = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtDate = (d: string | null | undefined) =>
    d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

  const hasAnyPrice = !hideAmounts && items.some((i) => Number(i.unit_price) > 0);
  const subtotal = items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unit_price) || 0), 0);
  const discount = Math.min(Math.max(0, Number(q.discount_amount) || 0), subtotal);
  const taxable = Math.max(0, subtotal - discount);
  const gstAmount = Math.round(taxable * ((q.gst_percent ?? 0) / 100) * 100) / 100;
  const grandTotal = hasAnyPrice ? taxable + gstAmount : Number(q.total_amount) || 0;
  const advance = Math.max(0, Number(q.advance_amount) || 0);
  const balance = Math.max(0, grandTotal - advance);
  const showTotals = !hideAmounts && grandTotal > 0;
  const colSpan = hasAnyPrice ? 7 : 5;

  const Thumb = ({ src, label, size = "h-16 w-16" }: { src: string; label: string; size?: string }) => (
    <button
      type="button"
      aria-label={`Enlarge ${label}`}
      onClick={() => setZoom(src)}
      className={`${size} shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-50 print:pointer-events-none`}
    >
      <img {...productImgProps(src,{widths:[160,320],sizes:"96px",fallbackWidth:320})} alt={label} loading="lazy" className="h-full w-full object-contain" />
    </button>
  );

  return (
    <div className="min-h-[100dvh] bg-slate-200/80 print:bg-white">
      <style>{`@media print { @page { size: A4; margin: 0; } html,body { background:#fff !important; } }`}</style>
      <div className="mx-auto max-w-[850px] px-2 py-4 sm:px-6 sm:py-8 print:p-0">
        <A4Sheet>
          <article className="flex min-h-[1123px] flex-col">
            {/* Header */}
            <header className="relative overflow-hidden">
              <img src={quoteHeaderArt} alt="" aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-[150px] w-[275px]" />
              <div className="relative min-h-[140px] px-8 pb-3 pt-6">
                <Logo className="h-[68px] w-auto" />
                <div className="mt-2 text-[11.5px] font-semibold leading-snug text-[#3B2A1C]">
                  <p>Edapetty Shopping Centre,</p>
                  <p>Edapetty, Kalpetta, Wayanad - 673122</p>
                  <p>Ph: {COMPANY.phone}</p>
                  {!hideAmounts && <p>GSTIN: {COMPANY.gstin}</p>}
                </div>
              </div>
            </header>

            {/* Title band, number and date */}
            <div className="flex items-center justify-between gap-4 px-8">
              <div
                className="w-[280px] bg-[#5E2D05] py-2 pl-5 text-xl font-bold uppercase tracking-[0.3em] text-white"
                style={{ clipPath: "polygon(0 0, 97% 0, 90% 100%, 0 100%)" }}
              >
                {hideAmounts ? "Delivery Note" : "Quotation"}
              </div>
              <div className="text-right">
                <div className="inline-flex items-center gap-3 rounded-xl bg-[#FBEFE4] px-3 py-2 text-left">
                  <FileText aria-hidden="true" className="h-5 w-5 shrink-0 text-[#5E2D05]" />
                  <div className="leading-tight">
                    <p className="text-[10px] text-[#3B2A1C]">Quotation No.</p>
                    <p className="whitespace-nowrap text-base font-bold text-[#1F140B]">{shortCode}</p>
                  </div>
                  <span className="h-7 w-px bg-[#9C7B5E]/60" />
                  <CalendarDays aria-hidden="true" className="h-5 w-5 shrink-0 text-[#5E2D05]" />
                  <div className="leading-tight">
                    <p className="text-[10px] text-[#3B2A1C]">Date</p>
                    <p className="whitespace-nowrap text-base font-bold text-[#1F140B]">{fmtDate(q.quotation_date)}</p>
                  </div>
                </div>
                {q.expected_delivery_date && (
                  <p className="mt-1 text-[11px] text-[#3B2A1C]">
                    Delivery Date: <span className="font-bold">{fmtDate(q.expected_delivery_date)}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Customer */}
            <section aria-label="Customer" className="mx-8 mt-4 flex items-start gap-3 border-b border-[#D9B99B] pb-4">
              <User aria-hidden="true" className="mt-1 h-7 w-7 shrink-0 text-[#5E2D05]" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="text-[11px] text-[#3B2A1C]">Quotation For</p>
                <h1 className="break-words text-lg font-bold text-[#1F140B]">{q.party_name ?? "—"}</h1>
                {q.party_place && <p className="text-sm text-[#3B2A1C]">{q.party_place}</p>}
                {q.party_address && <p className="mt-0.5 whitespace-pre-line text-sm text-[#3B2A1C]">{q.party_address}</p>}
                {q.party_phone && <p className="mt-0.5 text-sm text-[#3B2A1C]">Phone: {q.party_phone}</p>}
              </div>
            </section>

            {/* Items */}
            <section aria-label="Items" className="px-8 pt-5">
              <div className="overflow-hidden rounded-lg border border-[#E6CDB5]">
                <table className="w-full text-[13px]">
                  <thead className="bg-[#5E2D05] text-white">
                    <tr>
                      <th className="w-10 px-2.5 py-2 text-left">No</th>
                      <th className="px-2.5 py-2 text-left">Description</th>
                      <th className="w-[76px] px-2.5 py-2 text-left">Image</th>
                      <th className="w-28 px-2.5 py-2 text-left">Size</th>
                      <th className="w-12 px-2.5 py-2 text-right">Qty</th>
                      {hasAnyPrice && <th className="w-24 px-2.5 py-2 text-right">Rate</th>}
                      {hasAnyPrice && <th className="w-28 px-2.5 py-2 text-right">Amount</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, idx) => {
                      const photos = itemPhotoRoles(it);
                      const reference = hideAmounts && isCustomItem(it) ? null : photos.reference;
                      const sitePics = (it.site_photos ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
                      const amt = (Number(it.quantity) || 0) * (Number(it.unit_price) || 0);
                      return (
                        <tr key={it.id} className="break-inside-avoid border-t border-[#E6CDB5] align-top odd:bg-white even:bg-[#FDF6EE]">
                          <td className="px-2.5 py-2.5 tabular-nums text-slate-500">{idx + 1}</td>
                          <td className="px-2.5 py-2.5">
                            <p className="font-semibold text-slate-900">{it.description}</p>
                            {it.item_notes?.trim() && <p className="mt-1 whitespace-pre-line text-[11.5px] leading-snug text-slate-600">{it.item_notes}</p>}
                            {it.catalog_text && <p className="mt-0.5 text-[11.5px] text-slate-500">Ref: {it.catalog_text}</p>}
                            {(it.measurement_image_url || it.sketch_url || reference || sitePics.length > 0 || allUrls(it.item_image_url).length > 1 || allUrls(it.catalog_image_url).length > 1) && (
                              <div className="mt-2 flex flex-wrap items-end gap-1.5">
                                {allUrls(it.measurement_image_url).map((u, k) => <Thumb key={`m-${k}`} src={u} label={`measurement ${k + 1}`} size="h-11 w-11" />)}
                                {allUrls(it.item_image_url).filter((u) => u !== photos.main).map((u, k) => <Thumb key={`i-${k}`} src={u} label={`photo ${k + 2}`} size="h-11 w-11" />)}
                                {!photos.reference && allUrls(it.catalog_image_url).filter((u) => u !== photos.main).map((u, k) => <Thumb key={`c-${k}`} src={u} label={`catalog photo ${k + 2}`} size="h-11 w-11" />)}
                                {it.sketch_url && <Thumb src={it.sketch_url} label="sketch" size="h-11 w-11" />}
                                {sitePics.map((u, k) => <Thumb key={k} src={u} label={`site photo ${k + 1}`} size="h-11 w-11" />)}
                                {reference && (
                                  <span className="flex flex-wrap items-center gap-1">
                                    {allUrls(it.catalog_image_url).map((u, k) => <Thumb key={`r-${k}`} src={u} label={`reference ${k + 1}`} size="h-11 w-11" />)}
                                    <span className="max-w-[7rem] text-[10px] italic leading-tight text-amber-700">{REFERENCE_LABEL}</span>
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5">
                            {photos.main ? (
                              <Thumb src={photos.main} label={it.description ?? "item"} />
                            ) : (
                              <div className="flex h-16 w-16 items-center justify-center rounded border border-dashed border-slate-200 bg-slate-50">
                                <ImageIcon aria-hidden="true" className="h-5 w-5 text-slate-300" />
                              </div>
                            )}
                          </td>
                          <td className="whitespace-pre-line px-2.5 py-2.5 text-[12px] text-slate-700">{it.measurement || "—"}</td>
                          <td className="px-2.5 py-2.5 text-right font-medium tabular-nums">{it.quantity ?? 1}</td>
                          {hasAnyPrice && <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">{it.unit_price != null ? money(Number(it.unit_price)) : "—"}</td>}
                          {hasAnyPrice && <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums">{money(amt)}</td>}
                        </tr>
                      );
                    })}
                    {items.length === 0 && (
                      <tr><td colSpan={colSpan} className="px-3 py-8 text-center text-slate-500">No items yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Totals */}
            {showTotals && (
              <section aria-label="Totals" className="mt-4 px-8">
                <div className="ml-auto w-[330px] overflow-hidden rounded-lg border border-[#E6CDB5] bg-[#FDF6EE] text-[13px]">
                  {hasAnyPrice && (
                    <div className="flex justify-between px-4 py-1.5">
                      <span className="text-slate-600">Subtotal</span>
                      <span className="font-mono tabular-nums">{money(subtotal)}</span>
                    </div>
                  )}
                  {hasAnyPrice && discount > 0 && (
                    <div className="flex justify-between border-t border-slate-100 px-4 py-1.5">
                      <span className="text-slate-600">Discount</span>
                      <span className="font-mono tabular-nums text-emerald-700">− {money(discount)}</span>
                    </div>
                  )}
                  {hasAnyPrice && gstAmount > 0 && (
                    <div className="flex justify-between border-t border-slate-100 px-4 py-1.5">
                      <span className="text-slate-600">GST {q.gst_percent}%</span>
                      <span className="font-mono tabular-nums">{money(gstAmount)}</span>
                    </div>
                  )}
                  <div className="flex items-stretch border-t border-[#E6CDB5] bg-[#FBEFE4] text-[15px] font-bold">
                    <span className="flex-1 px-4 py-2.5 text-[#5E2D05]">Total Amount</span>
                    <span className="flex items-center bg-[#5E2D05] px-4 font-mono tabular-nums text-white">₹{money(grandTotal)}</span>
                  </div>
                  {advance > 0 && (
                    <>
                      <div className="flex justify-between border-t border-slate-100 px-4 py-1.5">
                        <span className="text-slate-600">Advance received</span>
                        <span className="font-mono tabular-nums">{money(advance)}</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-100 bg-amber-50 px-4 py-1.5 font-semibold">
                        <span>Balance</span>
                        <span className="font-mono tabular-nums">₹{money(balance)}</span>
                      </div>
                    </>
                  )}
                </div>
              </section>
            )}

            {q.notes && (
              <section className="mx-8 mt-4">
                <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Notes</h3>
                <p className="whitespace-pre-line text-[12.5px] text-slate-700">{q.notes}</p>
              </section>
            )}

            {!hideAmounts && (
              <section className="mx-8 mt-4 rounded-lg bg-[#FBEFE4] px-4 py-3 text-[11.5px]">
                <h3 className="mb-1 text-[12.5px] font-bold text-[#5E2D05]">Bank Details</h3>
                <p className="text-[#3B2A1C]">{BANK_DETAILS.bankName} — {BANK_DETAILS.branch}</p>
                <p className="text-[#3B2A1C]">A/C: {BANK_DETAILS.accountName}</p>
                <p className="font-mono text-[#3B2A1C]">{BANK_DETAILS.accountNumber} · IFSC {BANK_DETAILS.ifsc}</p>
              </section>
            )}

            {!hideAmounts && q.terms && q.terms.trim() !== "" && (
              <section className="mx-8 mt-4 overflow-hidden rounded-lg bg-[#FBEFE4]">
                <h3 className="border-b border-[#E6CDB5] px-4 py-1.5 text-[12.5px] font-bold text-[#5E2D05]">Terms &amp; Conditions</h3>
                <ol className="space-y-0.5 px-4 py-2 text-[11px] leading-snug text-[#3B2A1C]">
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

            <div className="mt-auto">
              <div className="mt-5 flex items-end justify-between px-8">
                {!hideAmounts && q.show_seal_sign ? (
                  <div className="text-center">
                    <img src={sealSign} alt="Hitech seal and signature" className="h-20 w-auto" />
                    <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[#5E2D05]">Authorised Signatory</p>
                  </div>
                ) : <span />}
                <div className="text-right">
                  <p className="font-serif text-3xl italic text-[#5E2D05]">Thank You</p>
                  <span className="ml-auto block h-[2px] w-28 bg-[#F2A12B]" />
                  <p className="mt-1 text-[10px] font-bold tracking-[0.25em] text-[#1F140B]">{hideAmounts ? "FOR YOUR ORDER" : "FOR YOUR ENQUIRY"}</p>
                </div>
              </div>
              <img src={quoteFooterWave} alt="" aria-hidden="true" className="mt-3 block w-full" />
            </div>
          </article>
        </A4Sheet>

        <div className="mx-auto mt-4 max-w-[794px] space-y-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>Tap a photo to see it bigger · ഫോട്ടോ തൊട്ടാൽ വലുതായി കാണാം</span>
            <Button variant="outline" size="sm" className="h-10 bg-white" onClick={() => window.print()}>
              <Printer aria-hidden="true" className="mr-1.5 h-4 w-4" />Print / Save PDF
            </Button>
          </div>

          {!hideAmounts && token && (
            <CustomerApproval
              token={token}
              q={q}
              onApproved={(at) => setData((d) => (d ? { ...d, quotation: { ...d.quotation, customer_approved_at: at } } : d))}
            />
          )}

          <p className="pb-6 text-center text-[11px] text-slate-500">
            Live document · Updated {q.updated_at ? new Date(q.updated_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—"}
          </p>
        </div>
      </div>

      {zoom && (
        <div role="dialog" aria-modal="true" aria-label="Image preview" className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-2" onClick={() => setZoom(null)}>
          <img src={zoom} alt="Enlarged" className="max-h-full max-w-full object-contain" style={{ touchAction: "pinch-zoom" }} onClick={(e) => e.stopPropagation()} />
          <button type="button" aria-label="Close preview" className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-black" onClick={() => setZoom(null)}>
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
};

export default SharedQuotationView;