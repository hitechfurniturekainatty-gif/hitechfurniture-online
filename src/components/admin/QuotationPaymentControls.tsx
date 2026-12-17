import { useId, useRef, useState } from "react";
import { ReceiptIndianRupee } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { formatINR } from "@/lib/brand";
import { indiaDateKey } from "@/lib/deliveryPlanning";
import { paymentsDb, paymentMethods, type QuotationPayment } from "@/lib/quotationPayments";

export function QuotationPaymentControls({ quotationId, code, customer, balance, onBalance }: {
  quotationId: string; code: string; customer: string; balance: number; onBalance: (value: number) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<QuotationPayment[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [day, setDay] = useState(indiaDateKey);
  const [reference, setReference] = useState("");
  const [payer, setPayer] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const request = useRef("");
  const today = indiaDateKey();

  function begin() {
    request.current = crypto.randomUUID();
    setAmount(""); setMethod("cash"); setDay(indiaDateKey()); setReference(""); setPayer("");
    setOpen(true);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const paid = Number(amount);
    if (!Number.isFinite(paid) || paid < 0.01 || paid > balance || !day || day > today) {
      toast.error("Check the amount and received date."); return;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      const { data, error } = await paymentsDb.rpc("record_quotation_payment", {
        p_quotation_id: quotationId, p_amount: paid, p_method: method, p_received_on: day,
        p_reference: reference.trim() || null, p_payer: payer.trim() || null, p_request_key: request.current,
      });
      if (typeof data?.balance === "number" && Number.isFinite(data.balance)) onBalance(data.balance);
      if (error || !data?.ok) { toast.error(data?.error || "Could not confirm the save. Retry without changing the details."); return; }
      toast.success(data.already_recorded ? "Payment already recorded" : "Payment recorded");
      setOpen(false);
    } catch {
      toast.error("Could not confirm the save. Retry without changing the details.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  async function showHistory() {
    setHistoryOpen(true); setHistory(null); setHistoryError(false);
    try {
      const { data, error } = await paymentsDb.rpc("quotation_payment_history", { p_quotation_id: quotationId });
      if (error) setHistoryError(true);
      else setHistory((data ?? []) as QuotationPayment[]);
    } catch { setHistoryError(true); }
  }

  return (
    <div className="no-print flex flex-wrap gap-2 border-t border-[#E6CDB5] px-4 py-3 print:hidden" data-export-ignore="true">
      {balance > 0 && <Button type="button" size="sm" onClick={begin}><ReceiptIndianRupee className="mr-1.5 h-4 w-4" />Record Payment</Button>}
      <Button type="button" size="sm" variant="outline" onClick={() => void showHistory()}>Payment History</Button>
      <Dialog open={open} onOpenChange={next => { if (!inFlight.current) setOpen(next); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record Payment</DialogTitle>
            <DialogDescription>{code} · {customer} · Balance {formatINR(balance)}</DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 min-[375px]:grid-cols-2">
              <div><Label htmlFor={id+"-amount"}>Amount (₹)</Label><Input id={id+"-amount"} type="number" inputMode="decimal" min="0.01" max={balance} step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} disabled={busy} /></div>
              <div><Label htmlFor={id+"-date"}>Received Date</Label><Input id={id+"-date"} type="date" required max={today} value={day} onChange={e => setDay(e.target.value)} disabled={busy} /></div>
            </div>
            <div>
              <Label htmlFor={id+"-method"}>Payment Method</Label>
              <Select value={method} onValueChange={setMethod} disabled={busy}>
                <SelectTrigger id={id+"-method"}><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(paymentMethods).map(([key,label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label htmlFor={id+"-payer"}>Paid by (optional)</Label><Input id={id+"-payer"} placeholder={customer} maxLength={150} value={payer} onChange={e => setPayer(e.target.value)} disabled={busy} /></div>
            <div><Label htmlFor={id+"-reference"}>Reference (optional)</Label><Input id={id+"-reference"} maxLength={100} value={reference} onChange={e => setReference(e.target.value)} disabled={busy} /></div>
            <p className="text-sm text-muted-foreground">This records money already received. It doesn’t charge the customer or change the initial advance.</p>
            <DialogFooter><Button type="submit" disabled={busy || !amount}>{busy ? "Saving…" : "Save Payment"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
          <DialogHeader><DialogTitle>Payment History</DialogTitle><DialogDescription>{code} · {customer} · Balance {formatINR(balance)}</DialogDescription></DialogHeader>
          {historyError ? <p>Could not load payments. Close and try again.</p> : !history ? <p>Loading…</p> : !history.length ? <p>No separate receipts recorded yet. The original advance is shown on the quotation.</p> : (
            <ul className="divide-y">{history.map(p => <li key={p.id} className="py-2 text-sm">
              <div className="flex justify-between gap-2"><strong>{formatINR(p.amount)}</strong><span>{new Date(p.received_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</span></div>
              <div>{paymentMethods[p.payment_method] || p.payment_method || "Payment"}{p.payer_name ? " · "+p.payer_name : ""}{p.reference_no ? " · "+p.reference_no : ""}</div>
            </li>)}</ul>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
