import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { indianPhone, reviewRequestMessage, type MessageLang } from "@/lib/supplierOrders";

type Row = {
  id: string; quotation_id: string; rating: number; comment: string | null; google_clicked_at: string | null;
  handled_at: string | null; handled_note: string | null; created_at: string; updated_at: string;
  quotations: { quotation_id: string | null; party_name: string | null; party_phone: string | null; party_place: string | null; salesperson_name: string | null } | null;
};

type AskRow = { id: string; quotation_id: string | null; party_name: string | null; party_phone: string | null; party_place: string | null; share_token: string | null; delivered_at: string | null; salesperson_name: string | null };

/** Customer feedback from /s/f/:token. Low ratings stay on top until someone marks them handled. */
const AdminFeedback = () => {
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"open" | "low" | "all">("open");
  const [notes, setNotes] = useState<Record<string, string>>({});
  // Delivered in the last 30 days and no rating yet: staff send the review request themselves.
  const [ask, setAsk] = useState<AskRow[]>([]);
  const [langFor, setLangFor] = useState<Record<string, MessageLang>>({});

  const load = async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).from("customer_feedback")
      .select("id,quotation_id,rating,comment,google_clicked_at,handled_at,handled_note,created_at,updated_at,quotations(quotation_id,party_name,party_phone,party_place,salesperson_name)")
      .order("updated_at", { ascending: false }).limit(500);
    if (error) toast.error(error.message); else setRows(data ?? []);
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const d = await (supabase as any).from("quotations")
      .select("id,quotation_id,party_name,party_phone,party_place,share_token,delivered_at,salesperson_name")
      .is("deleted_at", null).not("delivered_at", "is", null).gte("delivered_at", since)
      .order("delivered_at", { ascending: false }).limit(100);
    const rated = new Set(((data ?? []) as Row[]).map((r) => r.quotation_id));
    setAsk(((d.data ?? []) as AskRow[]).filter((q) => q.share_token && !rated.has(q.id)));
    setLoading(false);
  };
  useEffect(() => { void load(); }, []);

  const stats = useMemo(() => {
    const n = rows.length;
    const avg = n ? rows.reduce((s, r) => s + r.rating, 0) / n : 0;
    return { n, avg, low: rows.filter(r => r.rating <= 3).length, open: rows.filter(r => r.rating <= 3 && !r.handled_at).length, google: rows.filter(r => r.google_clicked_at).length };
  }, [rows]);

  const visible = rows.filter(r => filter === "all" || (filter === "low" ? r.rating <= 3 : r.rating <= 3 && !r.handled_at));

  const markHandled = async (r: Row) => {
    const note = (notes[r.id] ?? "").trim();
    if (!note) return toast.error("എന്ത് ചെയ്തു എന്ന് എഴുതുക");
    const { error } = await (supabase as any).from("customer_feedback")
      .update({ handled_at: new Date().toISOString(), handled_by: user?.id ?? null, handled_note: note }).eq("id", r.id);
    if (error) return toast.error(error.message);
    toast.success("Marked handled"); void load();
  };

  return <AdminShell>
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl">Customer Feedback</h1>
        <p className="text-sm text-muted-foreground">Delivery കഴിഞ്ഞ് കസ്റ്റമർ ഇട്ട rating. 3 star-ഓ അതിൽ കുറവോ ആണെങ്കിൽ വിളിച്ച് പ്രശ്നം തീർത്ത് "Handled" ആക്കുക.</p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border bg-card p-3"><p className="text-xs">Responses</p><p className="text-2xl font-bold">{stats.n}</p></div>
        <div className="rounded-xl border bg-card p-3"><p className="text-xs">Average</p><p className="text-2xl font-bold">{stats.n ? stats.avg.toFixed(1) : "—"} ★</p></div>
        <div className="rounded-xl border bg-card p-3"><p className="text-xs">Low, not handled</p><p className="text-2xl font-bold text-red-600">{stats.open}</p></div>
        <div className="rounded-xl border bg-card p-3"><p className="text-xs">Opened Google review</p><p className="text-2xl font-bold">{stats.google}</p></div>
      </div>
      <details className="rounded-xl border bg-card p-3" open={ask.length > 0}>
        <summary className="cursor-pointer font-semibold">Ask for a review · review ചോദിക്കാനുള്ളവ ({ask.length})</summary>
        <p className="mt-1 text-xs text-muted-foreground">കഴിഞ്ഞ 30 ദിവസം delivery കഴിഞ്ഞ്, ഇതുവരെ rating ഇടാത്തവർ. WhatsApp അമർത്തിയാൽ message തയ്യാറായി തുറക്കും; നിങ്ങൾ തന്നെ send ചെയ്യുക. ഒന്നും automatic ആയി പോകില്ല.</p>
        {!ask.length ? <p className="mt-2 text-sm text-muted-foreground">ഇപ്പോൾ ആരുമില്ല.</p> : <div className="mt-2 space-y-2">{ask.map((q) => {
          const lang = langFor[q.id] ?? "ml";
          const link = `${window.location.origin}/s/f/${q.share_token}`;
          const text = reviewRequestMessage(q.party_name, link, lang);
          const phone = indianPhone(q.party_phone);
          return <div key={q.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{q.party_name || "Customer"} · {q.party_place || "—"}</p>
              <p className="text-xs text-muted-foreground">{[q.quotation_id, q.delivered_at && `Delivered ${new Date(q.delivered_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`, q.salesperson_name].filter(Boolean).join(" · ")}</p>
            </div>
            <div className="flex overflow-hidden rounded-md border text-xs">
              {(["ml", "en"] as const).map((l) => <button key={l} type="button" onClick={() => setLangFor((m) => ({ ...m, [q.id]: l }))} className={`px-2 py-1 ${lang === l ? "bg-primary text-primary-foreground" : ""}`}>{l === "ml" ? "മലയാളം" : "English"}</button>)}
            </div>
            {phone && <Button asChild size="sm"><a href={`https://wa.me/${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">WhatsApp</a></Button>}
            <Button size="sm" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(text); toast.success("Message copied"); } catch { window.prompt("Message", text); } }}>Copy</Button>
          </div>;
        })}</div>}
      </details>
      <div className="flex flex-wrap gap-2">
        {([["open", "Low · to call"], ["low", "All low"], ["all", "All"]] as const).map(([k, l]) =>
          <Button key={k} size="sm" variant={filter === k ? "default" : "outline"} onClick={() => setFilter(k)}>{l}</Button>)}
      </div>
      {loading ? <p>Loading…</p> : !visible.length ? <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">{filter === "open" ? "വിളിക്കാനുള്ള low feedback ഒന്നുമില്ല." : "ഇതുവരെ feedback ഇല്ല."}</p> :
        <div className="grid gap-3 lg:grid-cols-2">{visible.map(r => <div key={r.id} className={`space-y-2 rounded-xl border-2 bg-card p-4 ${r.rating <= 3 && !r.handled_at ? "border-red-300" : ""}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex">{[1, 2, 3, 4, 5].map(n => <Star key={n} className={`h-4 w-4 ${n <= r.rating ? "fill-amber-400 text-amber-400" : "text-gray-300"}`} />)}</span>
            {r.handled_at && <Badge variant="secondary">Handled</Badge>}
            {r.google_clicked_at && <Badge variant="outline">Opened Google</Badge>}
            <span className="text-xs text-muted-foreground">{new Date(r.updated_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
          </div>
          <p className="font-semibold">{r.quotations?.party_name || "Customer"} · {r.quotations?.party_place || "—"}</p>
          <p className="text-xs text-muted-foreground">{[r.quotations?.quotation_id, r.quotations?.party_phone, r.quotations?.salesperson_name && `Salesman: ${r.quotations.salesperson_name}`].filter(Boolean).join(" · ")}</p>
          {r.comment && <p className="whitespace-pre-wrap rounded-lg bg-muted/40 p-2 text-sm">{r.comment}</p>}
          {r.handled_note && <p className="text-xs"><b>Action:</b> {r.handled_note}</p>}
          <div className="flex flex-wrap gap-2">
            {r.quotations?.party_phone && <Button asChild size="sm" variant="outline"><a href={`tel:${r.quotations.party_phone}`}>Call</a></Button>}
            <Button asChild size="sm" variant="outline"><Link to={`/admin/quotations/${r.quotation_id}/preview`}>Open order</Link></Button>
          </div>
          {r.rating <= 3 && !r.handled_at && <div className="flex gap-2">
            <Input aria-label="What was done" placeholder="വിളിച്ചു, എന്ത് ചെയ്തു?" value={notes[r.id] ?? ""} onChange={e => setNotes(n => ({ ...n, [r.id]: e.target.value }))} />
            <Button size="sm" onClick={() => markHandled(r)}>Handled</Button>
          </div>}
        </div>)}</div>}
    </div>
  </AdminShell>;
};

export default AdminFeedback;
