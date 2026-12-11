import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckCircle2, Gift, Plus } from "lucide-react";
import type { Period, SchemePeriodRef, VendorMonth } from "./types";
import type { PeriodBenefitRecord } from "./periodBenefits";
import { allAttributedReceipts, attributedBalances, attributedSummary, refId, refLabel } from "./schemeAttribution";
import { MONTH_NAME, fmt, fyCalendarYear, FY_MONTHS } from "./utils";

export type ReceivedInput = { kind: "goods" | "credit_note"; qty?: number; amount?: number; reference?: string };
export type NewSchemeInput = { period: Period; key: string; name: string; buyItem: string; buyQty: number; freeQty: number; freeItem: string };

type Group = "month" | "quarter" | "half" | "year";
const QUARTERS = [["Q1 · Apr–Jun", [4, 5, 6]], ["Q2 · Jul–Sep", [7, 8, 9]], ["Q3 · Oct–Dec", [10, 11, 12]], ["Q4 · Jan–Mar", [1, 2, 3]]] as const;
const HALVES = [["H1 · Apr–Sep", [4, 5, 6, 7, 8, 9]], ["H2 · Oct–Mar", [10, 11, 12, 1, 2, 3]]] as const;
const KEYS: Record<Period, { key: string; label: string }[]> = {
  monthly: FY_MONTHS.map((m) => ({ key: String(m), label: MONTH_NAME[m] })),
  quarterly: QUARTERS.map((q, i) => ({ key: `Q${i + 1}`, label: q[0] })),
  halfyearly: HALVES.map((h, i) => ({ key: `H${i + 1}`, label: h[0] })),
  yearly: [{ key: "FY", label: "Full year" }],
};
const PERIOD_LABEL: Record<Period, string> = { monthly: "Monthly", quarterly: "Quarterly", halfyearly: "Half-yearly", yearly: "Yearly" };
const pct = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)}%`);

export function SchemeOverview({ fy, months, records, onMarkReceived, onAddScheme }: {
  fy: number; months: VendorMonth[]; records: PeriodBenefitRecord[];
  onMarkReceived: (ref: SchemePeriodRef, rule: { key: string; label: string; freeItem: string; unit?: "pcs" | "₹" }, input: ReceivedInput) => Promise<void>;
  onAddScheme: (input: NewSchemeInput) => Promise<void>;
}) {
  const [group, setGroup] = useState<Group>("quarter");
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const total = useMemo(() => attributedSummary(months, records, fy, FY_MONTHS), [months, records, fy]);
  const rows = useMemo(() => {
    const defs: { label: string; set: number[] }[] =
      group === "year" ? [{ label: `FY ${fy}–${String(fy + 1).slice(-2)}`, set: FY_MONTHS }]
      : group === "half" ? HALVES.map((h) => ({ label: h[0], set: [...h[1]] }))
      : group === "quarter" ? QUARTERS.map((q) => ({ label: q[0], set: [...q[1]] }))
      : FY_MONTHS.map((m) => ({ label: `${MONTH_NAME[m]} ${fyCalendarYear(fy, m)}`, set: [m] }));
    return defs.map((d) => ({ label: d.label, ...attributedSummary(months, records, fy, d.set) })).filter((r) => group === "year" || r.mrp !== 0 || r.cost !== 0);
  }, [months, records, fy, group]);

  const schemes = useMemo(() => attributedBalances(months, records).filter((s) => s.ref.fy === fy && (s.eligible > 0 || (s.target || 0) > 0)), [months, records, fy]);
  const pendingPcs = schemes.filter((s) => s.unit !== "₹").reduce((a, s) => a + s.pending, 0);
  const pendingCash = schemes.filter((s) => s.unit === "₹").reduce((a, s) => a + s.pending, 0);
  const achievedNow = schemes.filter((s) => s.pending > 0);
  const lateReceipts = useMemo(() => allAttributedReceipts(months, records).filter((r) => r.source.fy === fy && r.date && (Number(r.date.slice(5, 7)) >= 4 ? Number(r.date.slice(0, 4)) : Number(r.date.slice(0, 4)) - 1) !== fy), [months, records, fy]);

  const received = async (s: (typeof schemes)[number], input: ReceivedInput) => {
    setBusy(s.key + refId(s.ref));
    try { await onMarkReceived(s.ref, s, input); } finally { setBusy(null); }
  };

  return <section className="space-y-5">
    {achievedNow.length > 0 && <div role="status" className="flex items-start gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-900"><Gift className="mt-0.5 h-5 w-5 shrink-0" /><div className="text-sm"><b>Scheme achieved · കിട്ടാനുണ്ട്</b>
      <ul className="mt-1 list-disc pl-5">{achievedNow.map((s) => <li key={s.key + refId(s.ref)}>{s.label} · {s.unit === "₹" ? `₹${fmt(s.pending)}` : `${s.pending} pcs`} ({refLabel(s.ref).replace(/^FY [^·]+· /, "")})</li>)}</ul></div></div>}

    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi label="Total benefit on MRP" value={pct(total.percent)} sub={`₹${fmt(total.benefit)}`} strong />
      <Kpi label="Paid to vendor" value={`₹${fmt(total.cost)}`} />
      <Kpi label="Purchase MRP" value={`₹${fmt(total.mrp)}`} />
      <Kpi label="Still to collect" value={pendingPcs || pendingCash ? `${pendingPcs ? `${pendingPcs} pcs` : ""}${pendingPcs && pendingCash ? " + " : ""}${pendingCash ? `₹${fmt(pendingCash)}` : ""}` : "Nothing"} tone={pendingPcs || pendingCash ? "warn" : undefined} />
    </div>

    <div className="rounded-2xl border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="font-semibold">Schemes · കമ്പനി തന്ന സ്കീമുകൾ</h3><p className="text-xs text-muted-foreground">വാങ്ങിയത് എത്ര, ലക്ഷ്യം എത്ര, കിട്ടിയത്, ബാക്കി.</p></div>
        <Button size="sm" variant="outline" onClick={() => setAdding((v) => !v)}><Plus className="h-3.5 w-3.5" /> Add scheme</Button>
      </div>
      {adding && <AddScheme fy={fy} onCancel={() => setAdding(false)} onSave={async (v) => { await onAddScheme(v); setAdding(false); }} />}
      {!schemes.length && !adding && <p className="rounded-xl border-2 border-dashed p-6 text-center text-sm text-muted-foreground">ഈ വർഷത്തേക്ക് scheme ഒന്നും ഇല്ല. "Add scheme" അമർത്തി കമ്പനിയുടെ scheme (ഉദാ: 8 വാങ്ങിയാൽ 1 free) ചേർക്കുക.</p>}
      <div className="grid gap-3 md:grid-cols-2">{schemes.map((s) => <SchemeCard key={s.key + refId(s.ref)} s={s} busy={busy === s.key + refId(s.ref)} onReceived={(i) => received(s, i)} />)}</div>
    </div>

    <div className="rounded-2xl border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Benefit % on MRP</h3>
        <div className="inline-flex rounded-lg border p-0.5 text-xs">{([["month", "Month"], ["quarter", "Quarter"], ["half", "Half year"], ["year", "Year"]] as const).map(([g, l]) => <button key={g} onClick={() => setGroup(g)} className={`rounded-md px-3 py-1 ${group === g ? "bg-primary text-primary-foreground" : ""}`}>{l}</button>)}</div></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th className="p-2">Period</th><th className="p-2 text-right">MRP</th><th className="p-2 text-right">Paid</th><th className="p-2 text-right">Benefit ₹</th><th className="p-2 text-right">Benefit %</th><th className="w-32 p-2"></th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.label} className="border-t"><td className="p-2 font-medium">{r.label}</td><td className="p-2 text-right tabular-nums">{fmt(r.mrp)}</td><td className="p-2 text-right tabular-nums">{fmt(r.cost)}</td><td className="p-2 text-right tabular-nums">{fmt(r.benefit)}</td><td className="p-2 text-right font-semibold tabular-nums">{pct(r.percent)}</td>
          <td className="p-2"><div className="h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, (r.percent || 0) * 2))}%` }} /></div></td></tr>)}
          {!rows.length && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">ഈ വർഷം bills ഇല്ല.</td></tr>}</tbody></table></div>
      {total.unallocated > 0 && <p className="mt-2 text-xs text-muted-foreground">₹{fmt(total.unallocated)} benefit ഒരു കാലയളവിലേക്കും വിഭജിക്കാൻ ആ കാലയളവിൽ purchase MRP ഇല്ല.</p>}
    </div>

    <details className="rounded-2xl border bg-card p-4"><summary className="cursor-pointer text-sm font-semibold">ഈ വർഷത്തേക്ക് പിന്നീട് കിട്ടിയ benefits · {lateReceipts.length} items · ₹{fmt(lateReceipts.reduce((a, r) => a + r.net, 0))}</summary>
      <p className="mt-2 text-xs text-muted-foreground">ഒരു വർഷത്തെ scheme അടുത്ത വർഷം കിട്ടിയത് ഇവിടെ; കണക്കിൽ ഇത് ആദ്യത്തെ വർഷത്തിലേക്കാണ് ചേർക്കുന്നത്.</p>
      <ul className="mt-2 space-y-1 text-sm">{lateReceipts.map((r) => <li key={r.id} className="flex justify-between gap-3 border-t py-1.5"><span>{r.scheme_label || r.item || r.kind.replace("_", " ")} · {refLabel(r.source).replace(/^FY [^·]+· /, "")} <span className="text-xs text-muted-foreground">(received {r.date})</span></span><b className="tabular-nums">₹{fmt(r.net)}</b></li>)}{!lateReceipts.length && <li className="text-muted-foreground">ഇല്ല</li>}</ul></details>
  </section>;
}

function Kpi({ label, value, sub, strong, tone }: { label: string; value: string; sub?: string; strong?: boolean; tone?: "warn" }) {
  return <div className={`rounded-2xl border p-4 ${strong ? "border-primary/40 bg-primary/5" : "bg-card"}`}><div className="text-xs text-muted-foreground">{label}</div><div className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "warn" ? "text-amber-600" : ""}`}>{value}</div>{sub && <div className="text-xs text-muted-foreground">{sub}</div>}</div>;
}

function SchemeCard({ s, busy, onReceived }: { s: ReturnType<typeof attributedBalances>[number]; busy: boolean; onReceived: (i: ReceivedInput) => Promise<void> }) {
  const cash = s.unit === "₹";
  const target = s.target || 0;
  const bought = s.purchased || 0;
  const progress = target > 0 ? Math.min(100, (bought / target) * 100) : s.eligible > 0 ? 100 : 0;
  const [open, setOpen] = useState(false);
  const [credit, setCredit] = useState(false);
  const [qty, setQty] = useState(String(s.pending));
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const status = s.pending > 0 ? { t: "Achieved · കിട്ടാനുണ്ട്", c: "bg-emerald-100 text-emerald-800" } : s.eligible > 0 ? { t: "Received ✓", c: "bg-slate-100 text-slate-700" } : { t: "In progress", c: "bg-amber-100 text-amber-800" };
  return <div className="rounded-xl border p-3">
    <div className="flex items-start justify-between gap-2"><div><div className="text-[11px] text-muted-foreground">{PERIOD_LABEL[s.ref.type]} · {refLabel(s.ref).replace(/^FY [^·]+· /, "")}</div><div className="text-sm font-semibold">{s.label}</div></div><span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${status.c}`}>{status.t}</span></div>
    <div className="mt-2 h-2 rounded-full bg-muted"><div className={`h-2 rounded-full ${s.eligible > 0 ? "bg-emerald-500" : "bg-primary"}`} style={{ width: `${progress}%` }} /></div>
    <div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{cash ? `Bought ₹${fmt(bought)}` : `Bought ${bought}`}{target ? ` of ${cash ? "₹" : ""}${fmt(target)}` : ""}</span><span>Earned {cash ? `₹${fmt(s.eligible)}` : s.eligible} · Received {cash ? `₹${fmt(s.received)}` : s.received} · <b className="text-foreground">Pending {cash ? `₹${fmt(s.pending)}` : s.pending}</b></span></div>
    {s.pending > 0 && <div className="mt-2">
      {!open ? <Button size="sm" variant="outline" onClick={() => setOpen(true)}><CheckCircle2 className="h-3.5 w-3.5" /> Mark received</Button> :
        <div className="space-y-2 rounded-lg bg-muted/40 p-2">
          {!cash && <div className="flex gap-2 text-xs"><button className={`rounded-md border px-2 py-1 ${!credit ? "bg-primary text-primary-foreground" : ""}`} onClick={() => setCredit(false)}>Free pieces കിട്ടി</button><button className={`rounded-md border px-2 py-1 ${credit ? "bg-primary text-primary-foreground" : ""}`} onClick={() => setCredit(true)}>Credit note കിട്ടി</button></div>}
          <div className="grid grid-cols-2 gap-2">
            {!cash && <div><Label className="text-[11px]">Pieces</Label><Input type="number" min={1} max={s.pending} value={qty} onChange={(e) => setQty(e.target.value)} className="h-8" /></div>}
            {(credit || cash) && <div><Label className="text-[11px]">Credit note amount ₹</Label><Input type="number" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} className="h-8" /></div>}
            <div><Label className="text-[11px]">Reference / bill no</Label><Input value={ref} onChange={(e) => setRef(e.target.value)} className="h-8" /></div>
          </div>
          <div className="flex gap-2"><Button size="sm" disabled={busy} onClick={async () => { await onReceived({ kind: credit || cash ? "credit_note" : "goods", qty: Number(qty) || 0, amount: Number(amount) || 0, reference: ref.trim() }); setOpen(false); }}>Save</Button><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
        </div>}
    </div>}
  </div>;
}

function AddScheme({ fy, onSave, onCancel }: { fy: number; onSave: (v: NewSchemeInput) => Promise<void>; onCancel: () => void }) {
  const [period, setPeriod] = useState<Period>("quarterly");
  const [key, setKey] = useState("Q1");
  const [name, setName] = useState("");
  const [buyItem, setBuyItem] = useState("");
  const [buyQty, setBuyQty] = useState("10");
  const [freeQty, setFreeQty] = useState("1");
  const [freeItem, setFreeItem] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (!buyItem.trim()) return setErr("ഏത് item വാങ്ങിയാലാണ് scheme എന്ന് എഴുതുക (ഉദാ: Pampero ST).");
    if (!(Number(buyQty) >= 1) || !(Number(freeQty) >= 1)) return setErr("വാങ്ങേണ്ട എണ്ണവും free എണ്ണവും 1 അല്ലെങ്കിൽ കൂടുതൽ ആയിരിക്കണം.");
    setErr(""); setSaving(true);
    try { await onSave({ period, key, name: name.trim(), buyItem: buyItem.trim(), buyQty: Number(buyQty), freeQty: Number(freeQty), freeItem: freeItem.trim() || buyItem.trim() }); } finally { setSaving(false); }
  };
  return <div className="mb-4 space-y-3 rounded-xl border bg-muted/30 p-3">
    <div className="text-sm font-medium">New scheme · FY {fy}–{String(fy + 1).slice(-2)}</div>
    <div className="grid gap-2 sm:grid-cols-3">
      <div><Label className="text-xs">Period</Label><select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={period} onChange={(e) => { const p = e.target.value as Period; setPeriod(p); setKey(KEYS[p][0].key); }}>{(Object.keys(KEYS) as Period[]).map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}</select></div>
      <div><Label className="text-xs">Which {period === "monthly" ? "month" : "part"}</Label><select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={key} onChange={(e) => setKey(e.target.value)}>{KEYS[period].map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></div>
      <div><Label className="text-xs">Scheme name (optional)</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="April scheme" className="h-9" /></div>
      <div className="sm:col-span-3"><Label className="text-xs">Buy item / വാങ്ങേണ്ട item (bill-ലെ പേരിൽ ഉള്ള വാക്ക്)</Label><Input value={buyItem} onChange={(e) => setBuyItem(e.target.value)} placeholder="Pampero ST" className="h-9" /></div>
      <div><Label className="text-xs">Buy qty</Label><Input type="number" min={1} value={buyQty} onChange={(e) => setBuyQty(e.target.value)} className="h-9" /></div>
      <div><Label className="text-xs">Free qty</Label><Input type="number" min={1} value={freeQty} onChange={(e) => setFreeQty(e.target.value)} className="h-9" /></div>
      <div><Label className="text-xs">Free item (ശൂന്യമെങ്കിൽ same item)</Label><Input value={freeItem} onChange={(e) => setFreeItem(e.target.value)} placeholder="Pampero ST 75x60x6" className="h-9" /></div>
    </div>
    {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    <div className="flex gap-2"><Button size="sm" disabled={saving} onClick={submit}>Save scheme</Button><Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button></div>
  </div>;
}
