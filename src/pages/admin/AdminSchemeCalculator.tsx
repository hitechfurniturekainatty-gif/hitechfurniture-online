import { SchemePeriodAnalysis } from "@/components/scheme-calculator/SchemePeriodAnalysis";
import { InvoiceRewardReport } from "@/components/scheme-calculator/InvoiceRewardReport";
import { invoiceRewardReceipts, monthKey } from "@/components/scheme-calculator/invoiceRewards";
import { periodReceiptsForMonths, monthRows, type PeriodBenefitRecord } from "@/components/scheme-calculator/periodBenefits";
import { useEffect, useMemo, useState } from "react";
import { AdminShell } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Plus, TrendingUp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { MonthBlock } from "@/components/scheme-calculator/MonthBlock";
import { AggregatedView } from "@/components/scheme-calculator/AggregatedView";
import { PartiesTab } from "@/components/scheme-calculator/PartiesTab";
import { SchemesTab } from "@/components/scheme-calculator/SchemesTab";
import { summarizePeriodBenefit, SchemeBenefitAnalysis } from "@/components/scheme-calculator/BenefitTracker";
import { Stat } from "@/components/scheme-calculator/Stat";
import { SchemeOverview, type NewSchemeInput, type ReceivedInput } from "@/components/scheme-calculator/SchemeOverview";
import { useMrpPrices } from "@/components/scheme-calculator/useMrpPrices";
import { lookupMrp } from "@/components/scheme-calculator/mrpLookup";
import { parseItemName } from "@/components/scheme-calculator/itemNameParser";
import { refEndMonth } from "@/components/scheme-calculator/schemeAttribution";
import { SchemeReconciliation } from "@/components/scheme-calculator/SchemeReconciliation";
import { FY_MONTHS, hasSchemeRule, aggregateRowsByItem, computeAchievementPct, computeFreeReport, currentFy, fmt } from "@/components/scheme-calculator/utils";
import type { BenefitReceipt, Invoice, Party, Period, Row, SchemePeriodRef, SchemeRow, TimelineMode, VendorMonth } from "@/components/scheme-calculator/types";

const emptyItemScheme = () => ({ rules: [{ purchaseItem: "", matchMode: "exact", familyExplicit: false, buyQty: 10, freeQty: 1, freeItem: "" }] });

const AdminSchemeCalculator = () => {
  const [tab, setTab] = useState<"calc" | "setup">("calc");
  const [parties, setParties] = useState<Party[]>([]);
  const [savedSchemes, setSavedSchemes] = useState<SchemeRow[]>([]);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [vendorQuery, setVendorQuery] = useState("");
  const [fy, setFy] = useState(currentFy());
  // All financial years from FY 2020-21 to next year stay selectable; a year typed via "+" outside this range is added too.
  const fyOptions = useMemo(() => {
    const first = 2020, last = currentFy() + 1;
    const years: number[] = [];
    for (let y = first; y <= last; y++) years.push(y);
    if (!years.includes(fy)) years.push(fy);
    return years.sort((a, b) => a - b);
  }, [fy]);
  const [mode, setMode] = useState<TimelineMode>("monthly");
  const [periodRecords, setPeriodRecords] = useState<PeriodBenefitRecord[]>([]);
  const [periodLoading, setPeriodLoading] = useState(false);
  const [periodError, setPeriodError] = useState(false);
  const [historyMonths, setHistoryMonths] = useState<VendorMonth[]>([]);
  const [months, setMonths] = useState<VendorMonth[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    (async () => {
      const [{ data: ps }, { data: ss }] = await Promise.all([
        supabase.from("scheme_parties").select("*").order("name").limit(500),
        supabase.from("scheme_rules").select("*").order("created_at", { ascending: false }).limit(200),
      ]);
      setParties((ps as any) || []);
      setSavedSchemes((ss as any) || []);
    })();
  }, []);

  useEffect(() => {
    if (!vendorId) { setMonths([]); return; }
    let cancelled = false;
    setMonths([]);
    setHistoryMonths([]);
    setLoading(true);
    (async () => {
      const data: VendorMonth[] = [];
      let error: any = null;
      for (let from=0; ; from+=500) {
        const page = await supabase.from("scheme_vendor_months" as any).select("*").eq("party_id", vendorId).order("fy_year").order("month").range(from,from+499);
        if(page.error){error=page.error;break;}
        data.push(...(page.data as unknown as VendorMonth[] || []));
        if(!page.data || page.data.length<500)break;
      }
      if (cancelled) return;
      if (error) { toast({ title: "Load failed", description: error.message, variant: "destructive" }); setLoading(false); return; }
      setHistoryMonths(data);
      const saved = data.filter(m=>m.fy_year===fy);
      setMonths(FY_MONTHS.map((month) => {
        const existing = saved.find((r) => r.month === month);
        if (existing) {
          const invoices: Invoice[] = Array.isArray((existing as any).invoices) && (existing as any).invoices.length
            ? (existing as any).invoices
            : existing.purchase_rows?.length ? [{ id: crypto.randomUUID(), label: "Invoice 1", rows: existing.purchase_rows }] : [];
          return { ...existing, invoices, benefit_receipts: Array.isArray((existing as any).benefit_receipts) ? (existing as any).benefit_receipts : [] };
        }
        return { party_id: vendorId, fy_year: fy, month, scheme_kind: "bogo", scheme_config: emptyItemScheme(), purchases_text: "", purchase_rows: [], invoices: [], benefit_receipts: [] };
      }));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [vendorId, fy]);

  useEffect(() => {
    let cancelled = false;
    setPeriodRecords([]); setPeriodError(false);
    if (!vendorId) {setPeriodLoading(false);return;}
    setPeriodLoading(true);
    (async () => {
      const data: PeriodBenefitRecord[] = [];
      let error: any = null;
      for(let from=0;;from+=500){
        const page=await supabase.from("scheme_period_rules").select("*").eq("party_id",vendorId).order("fy_year").order("period_type").order("period_key").range(from,from+499);
        if(page.error){error=page.error;break;}
        data.push(...(page.data as unknown as PeriodBenefitRecord[]||[]));
        if(!page.data||page.data.length<500)break;
      }
      if (cancelled) return;
      setPeriodLoading(false);
      if (error) {setPeriodError(true); return;}
      setPeriodRecords((data || []) as unknown as PeriodBenefitRecord[]);
    })();
    return () => {cancelled=true;};
  },[vendorId,fy]);
  const updatePeriodRecord = (record: PeriodBenefitRecord) => setPeriodRecords(prev => [...prev.filter(r => r.fy_year !== (record.fy_year||fy) || r.period_type !== record.period_type || r.period_key !== record.period_key),{...record,fy_year:record.fy_year||fy}]);

  const allSchemeMonths = [...historyMonths.filter(m=>m.fy_year!==fy),...months];
  const linkedReceipts = invoiceRewardReceipts(allSchemeMonths);
  const vendor = parties.find((p) => p.id === vendorId) || null;
  const filteredParties = useMemo(() => {
    const q = vendorQuery.trim().toLowerCase();
    if (!q) return parties.slice(0, 30);
    return parties.filter((p) => [p.name, p.phone, p.place].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))).slice(0, 50);
  }, [parties, vendorQuery]);

  const updateMonth = (month: number, patch: Partial<VendorMonth>) => setMonths((arr) => arr.map((m) => m.month === month ? { ...m, ...patch } : m));
  const persistMonth = async (m: VendorMonth) => {
    const flatRows: Row[] = monthRows(m);
    const payload = { party_id: m.party_id, fy_year: m.fy_year, month: m.month, scheme_kind: m.scheme_kind, scheme_config: m.scheme_config, purchases_text: m.purchases_text, purchase_rows: flatRows as any, invoices: m.invoices as any, benefit_receipts: (m.benefit_receipts || []) as any };
    const { data, error } = await supabase.from("scheme_vendor_months" as any).upsert(payload, { onConflict: "party_id,fy_year,month" }).select().single();
    if (error) { toast({ title: "Save failed", description: error.message, variant: "destructive" }); throw error; }
    if ((data as any)?.id && (data as any).id !== m.id) updateMonth(m.month, { id: (data as any).id });
    toast({ title: "Scheme month saved" });
  };

  const { prices: mrpPrices } = useMrpPrices(!!vendorId);
  const savePeriodRecord = async (rec: PeriodBenefitRecord, ref: { fy: number; type: string; key: string }) => {
    const { data, error } = await (supabase as any).from("scheme_period_rules").upsert({
      party_id: vendorId, fy_year: ref.fy, period_type: ref.type, period_key: ref.key,
      scheme_kind: rec.scheme_kind || "bogo", scheme_config: rec.scheme_config || emptyItemScheme(), benefit_receipts: rec.benefit_receipts || [], updated_at: new Date().toISOString(),
    }, { onConflict: "party_id,fy_year,period_type,period_key" }).select().single();
    if (error) { toast({ title: "Save failed", description: error.message, variant: "destructive" }); throw error; }
    updatePeriodRecord(data as PeriodBenefitRecord);
  };
  const markReceived = async (ref: SchemePeriodRef, rule: { key: string; label: string; freeItem: string; unit?: "pcs" | "₹" }, input: ReceivedInput) => {
    const today = new Date().toISOString().slice(0, 10);
    const cash = rule.unit === "₹";
    if ((input.kind === "credit_note" || cash) && !(Number(input.amount) > 0)) { toast({ title: "Credit note amount ആവശ്യമാണ്", variant: "destructive" }); return; }
    if (!cash && !(Number(input.qty) >= 1)) { toast({ title: "Pieces എണ്ണം നൽകുക", variant: "destructive" }); return; }
    const unitValue = lookupMrp(mrpPrices, parseItemName(rule.freeItem), `${refEndMonth(ref)}-28`)?.mrp;
    const base = { id: crypto.randomUUID(), date: today, reference: input.reference || `Received ${today}`, scheme_rule_key: rule.key, scheme_period: ref, scheme_label: rule.label, item: rule.freeItem, free_item: rule.freeItem };
    const receipt: BenefitReceipt = input.kind === "goods" && !cash
      ? { ...base, kind: "free_item", qty: Number(input.qty), ...(unitValue ? { unit_value: unitValue } : {}) }
      : { ...base, kind: "credit_note", amount: Number(input.amount), ...(cash ? {} : { replaces_free_qty: Number(input.qty) || 0 }) };
    if (ref.type === "monthly") {
      const m = months.find((x) => x.month === Number(ref.key) && x.fy_year === ref.fy);
      if (!m) return;
      const next = { ...m, benefit_receipts: [...(m.benefit_receipts || []), receipt] };
      updateMonth(m.month, { benefit_receipts: next.benefit_receipts });
      await persistMonth(next);
      return;
    }
    const rec = periodRecords.find((r) => (r.fy_year ?? fy) === ref.fy && r.period_type === ref.type && r.period_key === ref.key);
    if (!rec) return;
    await savePeriodRecord({ ...rec, benefit_receipts: [...(rec.benefit_receipts || []), receipt] }, ref);
    toast({ title: "Received ✓ saved" });
  };
  const addScheme = async (v: NewSchemeInput) => {
    const rule = { purchaseItem: v.buyItem, matchMode: "family", familyExplicit: true, buyQty: v.buyQty, freeQty: v.freeQty, freeItem: v.freeItem };
    if (v.period === "monthly") {
      const m = months.find((x) => x.month === Number(v.key));
      if (!m) return;
      if (m.scheme_kind !== "bogo" && Object.keys(m.scheme_config || {}).length) { toast({ title: "ഈ മാസത്തിൽ വേറൊരു തരം scheme ഉണ്ട്", description: "പഴയ scheme മാറ്റിയ ശേഷം ചേർക്കുക.", variant: "destructive" }); return; }
      const rules = (Array.isArray(m.scheme_config?.rules) ? m.scheme_config.rules : []).filter(hasSchemeRule);
      const next = { ...m, scheme_kind: "bogo" as const, scheme_config: { ...(m.scheme_config || {}), rules: [...rules, rule] } };
      updateMonth(m.month, { scheme_kind: next.scheme_kind, scheme_config: next.scheme_config });
      await persistMonth(next);
      return;
    }
    const rec = periodRecords.find((r) => (r.fy_year ?? fy) === fy && r.period_type === v.period && r.period_key === v.key);
    if (rec && rec.scheme_kind && rec.scheme_kind !== "bogo" && Object.keys(rec.scheme_config || {}).length) { toast({ title: "ഈ കാലയളവിൽ വേറൊരു തരം scheme ഉണ്ട്", variant: "destructive" }); return; }
    const rules = (Array.isArray(rec?.scheme_config?.rules) ? rec!.scheme_config.rules : []).filter(hasSchemeRule);
    await savePeriodRecord({ ...(rec || { period_type: v.period, period_key: v.key }), scheme_kind: "bogo", scheme_config: { ...(rec?.scheme_config || {}), rules: [...rules, rule] } } as PeriodBenefitRecord, { fy, type: v.period, key: v.key });
    toast({ title: "Scheme ചേർത്തു" });
  };

  const ytd = useMemo(() => {
    let totalAmount = 0, totalQty = 0, freeUnits = 0, weightedPct = 0, schemeQty = 0;
    months.forEach((m) => {
      const flat = monthRows(m);
      totalAmount += flat.reduce((s, r) => s + (Number(r.amountWithTax) || 0), 0);
      totalQty += flat.reduce((s, r) => s + (Number(r.qty) || 0), 0);
      if (!flat.length) return;
      const agg = aggregateRowsByItem(flat);
      const report: any = computeFreeReport({ kind: m.scheme_kind, config: m.scheme_config }, agg);
      const hasConfiguredItemRule = m.scheme_kind !== "bogo" || (Array.isArray(m.scheme_config?.rules) && m.scheme_config.rules.some(hasSchemeRule));
      if (!hasConfiguredItemRule) return;
      freeUnits += (report.rep || []).reduce((s: number, r: any) => s + (Number(r.free) || 0), 0);
      const matchedQty = (report.rep || []).reduce((s: number, r: any) => s + (r.purchaseItem ? Number(r.qty) || 0 : 0), 0);
      const weight = matchedQty || flat.reduce((s, r) => s + (Number(r.qty) || 0), 0);
      weightedPct += computeAchievementPct({ kind: m.scheme_kind, config: m.scheme_config }, agg) * weight;
      schemeQty += weight;
    });
    return { totalAmount, totalQty, freeUnits, completionPct: schemeQty ? Math.round(weightedPct / schemeQty) : 0 };
  }, [months]);

  return <AdminShell><div className="scheme-workspace space-y-6 pb-6">
    <div><h1 className="font-display text-2xl">Vendor Scheme Dashboard</h1><p className="mt-1 text-sm text-muted-foreground">വാങ്ങിയ bills → company scheme → achieved → received → pending, എല്ലാം ഒരിടത്ത്.</p></div>
    <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
      <TabsList><TabsTrigger value="calc">Dashboard</TabsTrigger><TabsTrigger value="setup">Setup · Vendors &amp; templates</TabsTrigger></TabsList>
      <TabsContent value="calc" className="space-y-5 pt-4">
        <div className="rounded-2xl border bg-card p-4 shadow-sm"><div className="flex flex-wrap items-end gap-3">
          <div className="relative min-w-[260px] flex-1"><Label className="text-xs">Vendor</Label><Input value={vendor ? `${vendor.name}${vendor.place ? ` — ${vendor.place}` : ""}` : vendorQuery} onChange={(e) => { setVendorQuery(e.target.value); setVendorId(null); }} placeholder="Search vendor…" />{vendorQuery && !vendor && <div className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-lg border bg-popover shadow-lg">{filteredParties.map((p) => <button key={p.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => { setVendorId(p.id); setVendorQuery(""); }}>{p.name}{p.place ? ` — ${p.place}` : ""}</button>)}</div>}</div>
          <div><Label className="text-xs">Financial Year</Label><div className="flex gap-2"><Select value={String(fy)} onValueChange={(v) => setFy(Number(v))}><SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger><SelectContent>{fyOptions.map((y) => <SelectItem key={y} value={String(y)}>FY {y}–{String(y+1).slice(-2)}</SelectItem>)}</SelectContent></Select><Button variant="outline" size="icon" onClick={() => { const raw=window.prompt("FY starting year"); const y=Number(raw); if(y>=2000&&y<=2100)setFy(y); }}><Plus className="h-4 w-4" /></Button></div></div>
          <div><Label className="text-xs">Timeline</Label><Select value={mode} onValueChange={(v) => setMode(v as TimelineMode)}><SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="monthly">Monthly</SelectItem><SelectItem value="quarterly">Quarterly</SelectItem><SelectItem value="halfyearly">Half-Yearly</SelectItem><SelectItem value="yearly">Yearly</SelectItem></SelectContent></Select></div>
        </div></div>
        {!vendor ? <div className="rounded-xl border-2 border-dashed bg-muted/30 p-12 text-center"><TrendingUp className="mx-auto mb-3 h-10 w-10 text-muted-foreground" /><p className="text-sm text-muted-foreground">Pick a vendor to open the scheme dashboard.</p></div> : loading ? <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin" /></div> : <>
          {periodLoading&&<p className="text-sm text-muted-foreground">Loading schemes…</p>}
          {periodError&&<p role="alert" className="text-sm text-destructive">Could not load all schemes. Reload before using totals.</p>}
          {!periodLoading&&!periodError&&<SchemeOverview fy={fy} months={allSchemeMonths} records={periodRecords} onMarkReceived={markReceived} onAddScheme={addScheme} />}
          <details className="rounded-2xl border bg-card p-4"><summary className="cursor-pointer font-semibold">Detailed check / വിശദമായ പരിശോധന</summary><div className="mt-4"><SchemeReconciliation months={allSchemeMonths} records={periodRecords} fy={fy} /></div></details>
          {mode === "monthly" ? <div className="space-y-4">{months.map((m) => <MonthBlock schemePeriods={periodRecords} schemeMonths={allSchemeMonths} invoiceReceipts={linkedReceipts.filter(r=>r.benefit_month===monthKey(m))} additionalReceipts={periodReceiptsForMonths(periodRecords,fy,[m.month])} key={m.month} vm={m} fy={fy} savedSchemes={savedSchemes} onChange={(patch) => updateMonth(m.month, patch)} onSave={(next) => persistMonth(next || m)} />)}</div> : <AggregatedView schemeMonths={allSchemeMonths} schemePeriods={periodRecords} onPeriodRecordChange={updatePeriodRecord} periodRecords={periodRecords.filter(p=>p.fy_year===fy)} mode={mode} fy={fy} months={months} savedSchemes={savedSchemes} onChangeMonth={updateMonth} onSaveMonth={persistMonth} />}
          {!periodLoading&&!periodError&&<details className="rounded-2xl border bg-card p-4"><summary className="cursor-pointer font-semibold">Reports / റിപ്പോർട്ടുകൾ</summary><div className="mt-4 space-y-4"><SchemePeriodAnalysis months={allSchemeMonths} records={periodRecords} fy={fy} mode={mode}/><InvoiceRewardReport months={allSchemeMonths} records={periodRecords}/><details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm">Received-period totals / ലഭിച്ച കാലയളവ്</summary><SchemeBenefitAnalysis months={months} fy={fy} mode={mode} periodRecords={periodRecords.filter(p=>p.fy_year===fy)}/></details></div></details>}
        </>}
      </TabsContent>
      <TabsContent value="setup" className="space-y-6 pt-4"><PartiesTab parties={parties} setParties={setParties} /><SchemesTab schemes={savedSchemes} setSchemes={setSavedSchemes} onApply={() => setTab("calc")} /></TabsContent>
    </Tabs>

  </div></AdminShell>;
};

export default AdminSchemeCalculator;
