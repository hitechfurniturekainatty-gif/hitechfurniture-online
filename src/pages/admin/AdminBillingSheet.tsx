import { readQuotationBalances } from "@/lib/quotationPayments";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Copy, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatINR } from "@/lib/brand";
import { firstUrl } from "@/lib/firstUrl";
import { workPhotoCatalog } from "@/lib/itemPhotos";

type Q = {
  id: string; quotation_id: string; ob_quote_no: string | null; party_name: string; party_place: string | null; party_phone: string | null;
  party_address: string | null; delivery_place: string | null; expected_delivery_date: string | null; quotation_date: string | null;
  salesperson_name: string | null; subtotal: number | null; discount_amount: number | null; gst_percent: number | null; gst_amount: number | null;
  total: number | null; advance_amount: number | null; notes: string | null; commercial_status: string | null; confirmed_at: string | null;
};
type It = {
  id: string; display_order: number; product_id: string | null; description: string | null; catalog_text: string | null; measurement: string | null;
  quantity: number | null; unit_price: number | null; amount: number | null; item_notes: string | null; fulfillment_route: string | null;
  stock_decision: string | null; item_image_url: string | null; catalog_image_url: string | null; measurement_image_url: string | null;
  cancelled_qty: number | null; ob_removed: boolean | null;
};

const d = (v: string | null) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");

/**
 * Billing sheet: everything the billing desk needs to make the bill without asking the
 * salesman: customer, exact items with model code, size, quantity, rate and amount, discount,
 * GST, advance and balance. Office staff only (it shows rates).
 */
export default function AdminBillingSheet() {
  const { id } = useParams<{ id: string }>();
  const [q, setQ] = useState<Q | null>(null);
  const [items, setItems] = useState<It[]>([]);
  const [codes, setCodes] = useState<Map<string, string>>(new Map());
  const [balance, setBalance] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    (async () => {
      setLoading(true);
      const [qr, ir, lr] = await Promise.all([
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any).from("quotations").select("id,quotation_id,ob_quote_no,party_name,party_place,party_phone,party_address,delivery_place,expected_delivery_date,quotation_date,salesperson_name,subtotal,discount_amount,gst_percent,gst_amount,total,advance_amount,notes,commercial_status,confirmed_at").eq("id", id).maybeSingle(),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any).from("quotation_items").select("id,display_order,product_id,description,catalog_text,measurement,quantity,unit_price,amount,item_notes,fulfillment_route,stock_decision,item_image_url,catalog_image_url,measurement_image_url,cancelled_qty,ob_removed").eq("quotation_id", id).order("display_order"),
        readQuotationBalances([id]),
      ]);
      if (qr.error || !qr.data) { toast.error("Quotation not found"); setLoading(false); return; }
      const list = ((ir.data ?? []) as It[]).filter((i) => !i.ob_removed);
      const pids = [...new Set(list.map((i) => i.product_id).filter(Boolean))] as string[];
      if (pids.length) {
        const pr = await supabase.from("products").select("id, product_code").in("id", pids);
        setCodes(new Map((pr.data ?? []).map((p) => [p.id, p.product_code])));
      }
      if (lr.error || !lr.data?.length) { toast.error("Could not verify payment balance"); setLoading(false); return; }
      setQ(qr.data as Q);
      setItems(list);
      setBalance(lr.data ? Number(lr.data[0].pending_amount) : null);
      setLoading(false);
    })();
  }, [id]);

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div>;
  if (!q) return <div className="p-6"><Link to="/admin/quotations" className="underline">Back to quotations</Link></div>;

  const balanceDue = balance ?? Math.max(Number(q.total ?? 0) - Number(q.advance_amount ?? 0), 0);
  const copyText = () => {
    const lines = [
      `Customer: ${q.party_name}${q.party_phone ? " · " + q.party_phone : ""}`,
      `Place: ${[q.party_place, q.delivery_place || q.party_address].filter(Boolean).join(", ")}`,
      `Quotation: ${q.quotation_id}${q.ob_quote_no ? " (OB " + q.ob_quote_no + ")" : ""} · Salesman: ${q.salesperson_name ?? "-"}`,
      ...items.map((i, n) => `${n + 1}. ${codes.get(i.product_id ?? "") ?? "-"} | ${i.description ?? ""}${i.measurement ? " | Size " + i.measurement : ""} | Qty ${Number(i.quantity ?? 0) - Number(i.cancelled_qty ?? 0)} | Rate ${i.unit_price ?? 0} | ${i.amount ?? 0}`),
      `Discount ${q.discount_amount ?? 0} · GST ${q.gst_percent ?? 0}% ${q.gst_amount ?? 0} · Total ${q.total ?? 0} · Advance ${q.advance_amount ?? 0} · Balance ${balanceDue}`,
    ];
    navigator.clipboard.writeText(lines.join("\n")).then(() => toast.success("Copied for billing"), () => toast.error("Copy failed"));
  };

  return (
    <div className="mx-auto max-w-4xl p-4 print:max-w-none print:p-0 sm:p-6">
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <Button variant="ghost" size="sm" asChild><Link to={`/admin/quotations/${q.id}/preview`}><ArrowLeft className="mr-1 h-4 w-4" />Quotation</Link></Button>
        {q.confirmed_at && <Button variant="outline" size="sm" asChild><Link to={`/admin/quotations/${q.id}/preview#quotation-payment`}>Quotation Payments</Link></Button>}
        <Button variant="outline" size="sm" onClick={copyText}><Copy className="mr-2 h-4 w-4" />Copy text</Button>
        <Button size="sm" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print</Button>
      </div>

      <header className="mb-4 flex flex-wrap justify-between gap-3 border-b-2 border-primary pb-3">
        <div>
          <h1 className="text-xl font-bold">Billing sheet · {q.quotation_id}</h1>
          <p className="text-sm text-muted-foreground">
            {q.ob_quote_no ? `Output Books ${q.ob_quote_no} · ` : ""}Quotation date {d(q.quotation_date)} · Salesman {q.salesperson_name || "not set"}
          </p>
          {!q.confirmed_at && <p className="mt-1 text-sm font-semibold text-destructive">Order not confirmed yet. Confirm before billing.</p>}
        </div>
        <div className="text-sm">
          <p className="font-semibold">{q.party_name}</p>
          {q.party_phone && <p>{q.party_phone}</p>}
          <p className="text-muted-foreground">{[q.party_place, q.delivery_place || q.party_address].filter(Boolean).join(", ")}</p>
          <p>Delivery: <b>{d(q.expected_delivery_date)}</b></p>
        </div>
      </header>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b bg-muted/50 text-left">
            <th className="p-2">#</th><th className="p-2">Photo</th><th className="p-2">Code</th><th className="p-2">Item and size</th>
            <th className="p-2 text-right">Qty</th><th className="p-2 text-right">Rate</th><th className="p-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i, n) => {
            const photo = firstUrl(i.item_image_url) || workPhotoCatalog(i) || firstUrl(i.measurement_image_url);
            const qty = Number(i.quantity ?? 0) - Number(i.cancelled_qty ?? 0);
            return (
              <tr key={i.id} className="break-inside-avoid border-b align-top">
                <td className="p-2">{n + 1}</td>
                <td className="p-2">{photo ? <img src={photo} alt="" className="h-14 w-14 rounded object-contain" /> : <span className="text-xs text-muted-foreground">—</span>}</td>
                <td className="p-2 font-mono text-xs">{codes.get(i.product_id ?? "") ?? "—"}</td>
                <td className="p-2">
                  <p className="font-medium">{i.description}</p>
                  {i.catalog_text && i.catalog_text !== i.description && <p className="text-xs text-muted-foreground">{i.catalog_text}</p>}
                  {i.measurement && <p className="text-xs">Size: <b>{i.measurement}</b></p>}
                  {i.item_notes && <p className="text-xs text-muted-foreground">Note: {i.item_notes}</p>}
                  {(i.fulfillment_route === "custom" || i.stock_decision === "custom") && <p className="text-xs font-semibold">Custom made</p>}
                  {Number(i.cancelled_qty ?? 0) > 0 && <p className="text-xs text-destructive">{i.cancelled_qty} cancelled</p>}
                </td>
                <td className="p-2 text-right">{qty}</td>
                <td className="p-2 text-right">{formatINR(Number(i.unit_price ?? 0))}</td>
                <td className="p-2 text-right font-medium">{formatINR(Number(i.amount ?? 0))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="ml-auto mt-4 w-full max-w-xs space-y-1 text-sm">
        <Row k="Subtotal" v={formatINR(Number(q.subtotal ?? 0))} />
        {Number(q.discount_amount ?? 0) > 0 && <Row k="Discount" v={`− ${formatINR(Number(q.discount_amount))}`} />}
        {Number(q.gst_percent ?? 0) > 0 && <Row k={`GST ${q.gst_percent}%`} v={formatINR(Number(q.gst_amount ?? 0))} />}
        <Row k="Total" v={formatINR(Number(q.total ?? 0))} strong />
        <Row k="Advance received" v={formatINR(Number(q.advance_amount ?? 0))} />
        <Row k="Balance" v={formatINR(balanceDue)} strong />
      </div>
      {q.notes && <p className="mt-4 whitespace-pre-wrap rounded border p-3 text-sm"><b>Notes:</b> {q.notes}</p>}
    </div>
  );
}

const Row = ({ k, v, strong }: { k: string; v: string; strong?: boolean }) => (
  <div className={`flex justify-between ${strong ? "border-t pt-1 text-base font-bold" : ""}`}><span>{k}</span><span>{v}</span></div>
);
