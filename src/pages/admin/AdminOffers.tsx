import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, Megaphone, Pencil, Plus, Power, RefreshCw, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/admin/AdminShell";
import { ImageUploader, type UploadedImage } from "@/components/admin/ImageUploader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { indiaDateKey } from "@/lib/deliveryPlanning";
import { catalogSearchLink, offerState, safeOfferLink, type OfferState, type SiteOffer } from "@/lib/offers";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- site_offers is newer than the generated types
const db = supabase as any;

const STATE_UI: Record<OfferState, { label: string; cls: string }> = {
  live: { label: "Live · വെബ്സൈറ്റിൽ ഉണ്ട്", cls: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  scheduled: { label: "Scheduled · തുടങ്ങിയിട്ടില്ല", cls: "bg-amber-100 text-amber-800 border-amber-300" },
  ended: { label: "Ended · കഴിഞ്ഞു", cls: "bg-slate-100 text-slate-600 border-slate-300" },
  off: { label: "Off · ഓഫ്", cls: "bg-slate-100 text-slate-600 border-slate-300" },
};

type Draft = {
  id?: string; title: string; subtitle: string; badge: string; image: UploadedImage[];
  linkMode: "search" | "custom" | "none"; searchWord: string; customLink: string; link_label: string;
  starts_on: string; ends_on: string; is_active: boolean; show_on_home: boolean; show_on_catalog: boolean;
};

const EMPTY: Draft = {
  title: "", subtitle: "", badge: "", image: [], linkMode: "search", searchWord: "", customLink: "",
  link_label: "See offer", starts_on: "", ends_on: "", is_active: false, show_on_home: true, show_on_catalog: true,
};

function toDraft(o: SiteOffer): Draft {
  const link = o.link_url ?? "";
  const m = link.match(/^\/catalog\?q=(.*)$/);
  return {
    id: o.id, title: o.title, subtitle: o.subtitle ?? "", badge: o.badge ?? "",
    image: o.image_url ? [{ url: o.image_url, path: "" }] : [],
    linkMode: !link ? "none" : m ? "search" : "custom",
    searchWord: m ? decodeURIComponent(m[1]) : "", customLink: m ? "" : link,
    link_label: o.link_label ?? "See offer", starts_on: o.starts_on ?? "", ends_on: o.ends_on ?? "",
    is_active: o.is_active, show_on_home: o.show_on_home, show_on_catalog: o.show_on_catalog,
  };
}

/**
 * Offers & Ads: staff put a short offer card on the website home page and/or catalog.
 * A new offer starts switched off; it shows on the website only when switched on and inside its dates.
 */
export default function AdminOffers() {
  const [offers, setOffers] = useState<SiteOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<SiteOffer | null>(null);
  const today = indiaDateKey();

  const load = async () => {
    setLoading(true);
    const { data, error } = await db.from("site_offers").select("*")
      .order("display_order", { ascending: true }).order("created_at", { ascending: false });
    if (error) toast.error("Could not load offers. Please try again.");
    setOffers((data ?? []) as SiteOffer[]);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const liveCount = useMemo(() => offers.filter((o) => offerState(o, today) === "live").length, [offers, today]);

  const linkFor = (d: Draft): string | null => {
    if (d.linkMode === "none") return null;
    if (d.linkMode === "search") return catalogSearchLink(d.searchWord) || null;
    return d.customLink.trim() || null;
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.title.trim()) { toast.error("Offer title വേണം"); return; }
    const link = linkFor(draft);
    if (link && !safeOfferLink(link)) { toast.error("Link '/' കൊണ്ടോ 'https://' കൊണ്ടോ തുടങ്ങണം"); return; }
    if (draft.starts_on && draft.ends_on && draft.ends_on < draft.starts_on) { toast.error("End date start date-ന് ശേഷം ആയിരിക്കണം"); return; }
    setSaving(true);
    const row = {
      title: draft.title.trim(), subtitle: draft.subtitle.trim() || null, badge: draft.badge.trim() || null,
      image_url: draft.image[0]?.url ?? null, link_url: link, link_label: link ? (draft.link_label.trim() || "See offer") : null,
      starts_on: draft.starts_on || null, ends_on: draft.ends_on || null, is_active: draft.is_active,
      show_on_home: draft.show_on_home, show_on_catalog: draft.show_on_catalog,
    };
    const res = draft.id
      ? await db.from("site_offers").update(row).eq("id", draft.id)
      : await db.from("site_offers").insert({ ...row, display_order: (offers.at(-1)?.display_order ?? 0) + 1 });
    setSaving(false);
    if (res.error) { toast.error("Save ആയില്ല. വീണ്ടും നോക്കൂ."); return; }
    toast.success(draft.is_active ? "Saved. Dates ശരിയാണെങ്കിൽ വെബ്സൈറ്റിൽ കാണും." : "Saved (Off). ഓൺ ചെയ്യുമ്പോൾ മാത്രം വെബ്സൈറ്റിൽ വരും.");
    setDraft(null);
    load();
  };

  const toggle = async (o: SiteOffer) => {
    const { error } = await db.from("site_offers").update({ is_active: !o.is_active }).eq("id", o.id);
    if (error) toast.error("Change ആയില്ല"); else { toast.success(o.is_active ? "Offer off ആക്കി" : "Offer on ആക്കി"); load(); }
  };

  const move = async (i: number, dir: -1 | 1) => {
    const a = offers[i], b = offers[i + dir];
    if (!a || !b) return;
    const ao = a.display_order === b.display_order ? i : a.display_order;
    const bo = a.display_order === b.display_order ? i + dir : b.display_order;
    const r1 = await db.from("site_offers").update({ display_order: bo }).eq("id", a.id);
    const r2 = await db.from("site_offers").update({ display_order: ao }).eq("id", b.id);
    if (r1.error || r2.error) toast.error("Order മാറ്റാൻ പറ്റിയില്ല");
    load();
  };

  const remove = async () => {
    if (!toDelete) return;
    const { error } = await db.from("site_offers").delete().eq("id", toDelete.id);
    setToDelete(null);
    if (error) toast.error("Delete ആയില്ല"); else { toast.success("Offer delete ചെയ്തു"); load(); }
  };

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  return (
    <AdminShell>
      <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-semibold"><Megaphone className="h-6 w-6" />Offers & Ads</h1>
            <p className="text-sm text-muted-foreground">വെബ്സൈറ്റിലെ Home page-ലും Catalog-ലും കാണിക്കുന്ന offer card. പുതിയ offer Off ആയിട്ടാണ് തുടങ്ങുക; ഓൺ ചെയ്താലും dates-നുള്ളിൽ മാത്രം കാണിക്കും.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
            <Button size="sm" onClick={() => setDraft({ ...EMPTY })}><Plus className="mr-2 h-4 w-4" />New offer</Button>
          </div>
        </div>

        <div className="rounded-xl border bg-card p-3 text-sm">
          ഇപ്പോൾ വെബ്സൈറ്റിൽ: <b>{liveCount}</b> offer · ആകെ {offers.length}
        </div>

        {loading ? (
          <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : offers.length === 0 ? (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            ഇതുവരെ offer ഇല്ല. "New offer" അമർത്തി ആദ്യത്തേത് ഉണ്ടാക്കാം.
          </div>
        ) : (
          <ul className="space-y-3">
            {offers.map((o, i) => {
              const st = offerState(o, today);
              return (
                <li key={o.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
                  {o.image_url ? <img src={o.image_url} alt="" className="h-16 w-20 rounded-md object-cover" /> : <div className="flex h-16 w-20 items-center justify-center rounded-md bg-muted"><Megaphone className="h-5 w-5 text-muted-foreground" /></div>}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{o.title}</span>
                      {o.badge && <Badge variant="secondary">{o.badge}</Badge>}
                      <Badge variant="outline" className={STATE_UI[st].cls}>{STATE_UI[st].label}</Badge>
                    </div>
                    {o.subtitle && <p className="truncate text-sm text-muted-foreground">{o.subtitle}</p>}
                    <p className="text-xs text-muted-foreground">
                      {o.starts_on || "ഇന്ന് മുതൽ"} → {o.ends_on || "എന്നും"} · {[o.show_on_home && "Home", o.show_on_catalog && "Catalog"].filter(Boolean).join(" + ") || "എവിടെയും ഇല്ല"}
                      {o.link_url && <> · {o.link_url}</>}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" aria-label="Move down" disabled={i === offers.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button>
                    <Button variant={o.is_active ? "outline" : "default"} size="sm" onClick={() => toggle(o)}><Power className="mr-1 h-4 w-4" />{o.is_active ? "Turn off" : "Turn on"}</Button>
                    <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setDraft(toDraft(o))}><Pencil className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => setToDelete(o)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Dialog open={!!draft} onOpenChange={(v) => !v && setDraft(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader><DialogTitle>{draft?.id ? "Edit offer" : "New offer"}</DialogTitle></DialogHeader>
          {draft && (
            <div className="space-y-3">
              <div><Label>Title *</Label><Input value={draft.title} onChange={(e) => set("title", e.target.value)} placeholder="Year-end sofa sale" /></div>
              <div><Label>Short line</Label><Input value={draft.subtitle} onChange={(e) => set("subtitle", e.target.value)} placeholder="Selected sofa sets at special prices" /></div>
              <div><Label>Badge</Label><Input value={draft.badge} onChange={(e) => set("badge", e.target.value)} placeholder="Upto 20% off" /></div>
              <div><Label>Photo</Label><ImageUploader value={draft.image} onChange={(v) => set("image", v.slice(-1))} /></div>
              <div className="space-y-2">
                <Label>Button കൊണ്ടുപോകുന്നത്</Label>
                <div className="flex flex-wrap gap-2 text-sm">
                  {(["search", "custom", "none"] as const).map((m) => (
                    <Button key={m} type="button" size="sm" variant={draft.linkMode === m ? "default" : "outline"} onClick={() => set("linkMode", m)}>
                      {m === "search" ? "Catalog search" : m === "custom" ? "Own link" : "No button"}
                    </Button>
                  ))}
                </div>
                {draft.linkMode === "search" && <Input value={draft.searchWord} onChange={(e) => set("searchWord", e.target.value)} placeholder="sofa (catalog-ൽ ഈ വാക്ക് search ചെയ്യും)" />}
                {draft.linkMode === "custom" && <Input value={draft.customLink} onChange={(e) => set("customLink", e.target.value)} placeholder="/catalog/sofa or https://..." />}
                {draft.linkMode !== "none" && <Input value={draft.link_label} onChange={(e) => set("link_label", e.target.value)} placeholder="Button text" />}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Start date</Label><Input type="date" value={draft.starts_on} onChange={(e) => set("starts_on", e.target.value)} /></div>
                <div><Label>End date</Label><Input type="date" value={draft.ends_on} onChange={(e) => set("ends_on", e.target.value)} /></div>
              </div>
              <label className="flex items-center justify-between rounded-lg border p-2 text-sm">Home page-ൽ കാണിക്കുക<Switch checked={draft.show_on_home} onCheckedChange={(v) => set("show_on_home", v)} /></label>
              <label className="flex items-center justify-between rounded-lg border p-2 text-sm">Catalog-ൽ കാണിക്കുക<Switch checked={draft.show_on_catalog} onCheckedChange={(v) => set("show_on_catalog", v)} /></label>
              <label className="flex items-center justify-between rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
                On (വെബ്സൈറ്റിൽ കാണിക്കാം)<Switch checked={draft.is_active} onCheckedChange={(v) => set("is_active", v)} />
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(v) => !v && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>ഈ offer delete ചെയ്യണോ?</AlertDialogTitle>
            <AlertDialogDescription>"{toDelete?.title}" പൂർണ്ണമായി പോകും. വെറുതെ മറയ്ക്കാൻ "Turn off" മതി.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-destructive text-destructive-foreground">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminShell>
  );
}
