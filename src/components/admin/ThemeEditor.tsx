import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { ColorCodeInput } from "@/components/admin/ColorCodeInput";
import { loadHomeLayoutBody, saveHomeLayout } from "@/hooks/useHomeLayout";
import { emptyHomeLayout, parseHomeLayout } from "@/lib/homeLayout";

const BACKUP_KEY = "__home_backup";
const dbx = supabase as any;
import { DEFAULT_THEME, SiteTheme, applySiteTheme, cacheTheme } from "@/lib/siteTheme";

const COLORS: [keyof SiteTheme, string][] = [
  ["background", "Page background"],
  ["foreground", "Text colour"],
  ["card", "Card / box background"],
  ["primary", "Main brand colour (buttons, links)"],
  ["primaryForeground", "Text on brand buttons"],
  ["accent", "Highlight colour"],
  ["secondary", "Soft section background"],
  ["muted", "Muted background"],
  ["border", "Border colour"],
];

const PRESETS: { name: string; theme: SiteTheme }[] = [
  { name: "Original (Brown & Gold)", theme: {} },
  { name: "Teal", theme: { primary: "#0e5c66", accent: "#e0a43a", background: "#f6faf9", secondary: "#e6f0ef", muted: "#ebf2f1", border: "#cfdedd" } },
  { name: "Charcoal & Gold", theme: { primary: "#2b2b2b", accent: "#c9a14a", background: "#faf8f4", secondary: "#efece6", border: "#ddd6ca" } },
  { name: "Forest Green", theme: { primary: "#28543c", accent: "#d9a441", background: "#f7f9f5", secondary: "#e8efe6", border: "#d2dccd" } },
  { name: "Royal Maroon", theme: { primary: "#6b1f2a", accent: "#e2a93b", background: "#fbf7f5", secondary: "#f1e7e4", border: "#e3d1cc" } },
];

export default function ThemeEditor({ settingsId }: { settingsId: string }) {
  const [theme, setTheme] = useState<SiteTheme>({});
  const [saving, setSaving] = useState(false);
  const saved = useRef<SiteTheme>({});
  /** The theme as it was when this tab opened — "Undo" goes back to it. */
  const opened = useRef<SiteTheme>({});
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    supabase.from("homepage_settings").select("theme").limit(1).maybeSingle().then(({ data }) => {
      const t = ((data as { theme?: SiteTheme } | null)?.theme ?? {}) as SiteTheme;
      saved.current = t;
      opened.current = t;
      setTheme(t);
      setLoaded(true);
    });
    // leaving the tab without saving → put the live site theme back
    return () => applySiteTheme(saved.current);
  }, []);

  // live: every change applies to the site immediately (admin panel keeps its own look)
  useEffect(() => {
    applySiteTheme(theme);
    setDirty(JSON.stringify(theme) !== JSON.stringify(saved.current));
  }, [theme]);

  const val = <K extends keyof SiteTheme>(k: K) => (theme[k] ?? DEFAULT_THEME[k]) as NonNullable<SiteTheme[K]>;
  const set = (patch: SiteTheme) => setTheme((t) => ({ ...t, ...patch }));

  const save = async (next = theme, quiet = false) => {
    if (!settingsId) {
      toast({ title: "Save Contact settings once first", variant: "destructive" });
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.from("homepage_settings").update({ theme: next } as never).eq("id", settingsId).select("id");
    setSaving(false);
    if (error) toast({ title: "Save failed", description: error.message, variant: "destructive" });
    else if (!data || data.length === 0) toast({ title: "Not saved — admin login needed", description: "Only Admin role can change the website theme. Log out and log in again.", variant: "destructive" });
    else {
      saved.current = next;
      cacheTheme(next);
      applySiteTheme(next);
      setDirty(JSON.stringify(theme) !== JSON.stringify(next));
      if (!quiet) toast({ title: "Theme saved — live on website now" });
    }
  };

  // Auto-save like every other tab: ~1 second after the last colour change.
  useEffect(() => {
    if (!loaded || !dirty || saving || !settingsId) return;
    const t = window.setTimeout(() => void save(theme, true), 1000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, dirty, saving, loaded, settingsId]);

  // Reset ALL: theme + every home section (text, photos, colours, order, hidden) → original.
  // A backup is kept first so "Undo reset all" can bring the edits back.
  const [hasBackup, setHasBackup] = useState(false);
  useEffect(() => {
    dbx.from("homepage_sections").select("id").eq("section_key", BACKUP_KEY).maybeSingle().then(({ data }: { data: unknown }) => setHasBackup(!!data));
  }, []);
  const writeBackup = async (body: string) => {
    const { data: cur } = await dbx.from("homepage_sections").select("id").eq("section_key", BACKUP_KEY).maybeSingle();
    const res = cur?.id
      ? await dbx.from("homepage_sections").update({ body }).eq("id", cur.id).select("id")
      : await dbx.from("homepage_sections").insert({ section_key: BACKUP_KEY, body, is_visible: false, display_order: 9998, title: "Backup before Reset all (system — do not edit)" }).select("id");
    if (res.error) throw res.error;
    if (!res.data?.length) throw new Error("Not saved — admin login needed");
  };
  const resetAll = async () => {
    if (!settingsId) { toast({ title: "Save Contact settings once first", variant: "destructive" }); return; }
    if (!window.confirm("എല്ലാം (theme colours + home page-ലെ എല്ലാ section-ന്റെയും എഴുത്ത്, ഫോട്ടോ, colour, order) original design-ലേക്ക് മാറ്റണോ?\n\nഇപ്പോഴത്തേത് backup ആയി വെക്കും — 'Undo reset all' കൊണ്ട് തിരിച്ചു കൊണ്ടുവരാം.")) return;
    setSaving(true);
    try {
      const layoutBody = await loadHomeLayoutBody(true);
      await writeBackup(JSON.stringify({ theme: saved.current, layout: layoutBody }));
      setHasBackup(true);
      await saveHomeLayout(emptyHomeLayout());
      setSaving(false);
      setTheme({});
      await save({});
      toast({ title: "എല്ലാം original ആക്കി — live on website" });
    } catch (e) {
      setSaving(false);
      toast({ title: "Reset failed", description: e instanceof Error ? e.message : (e as { message?: string })?.message, variant: "destructive" });
    }
  };
  const undoResetAll = async () => {
    if (!window.confirm("Reset all-ന് മുമ്പുള്ള design തിരിച്ചു കൊണ്ടുവരണോ?")) return;
    setSaving(true);
    try {
      const { data, error } = await dbx.from("homepage_sections").select("body").eq("section_key", BACKUP_KEY).maybeSingle();
      if (error || !data?.body) throw error ?? new Error("Backup not found");
      const b = JSON.parse(data.body) as { theme?: SiteTheme; layout?: string | null };
      await saveHomeLayout(parseHomeLayout(b.layout ?? null));
      setSaving(false);
      const t = b.theme ?? {};
      setTheme(t);
      await save(t);
      toast({ title: "പഴയ design തിരിച്ചു വന്നു" });
    } catch (e) {
      setSaving(false);
      toast({ title: "Undo failed", description: e instanceof Error ? e.message : (e as { message?: string })?.message, variant: "destructive" });
    }
  };

  const align = (k: "headingAlign" | "textAlign") => (
    <div className="flex gap-2">
      {(["default", "left", "center"] as const).map((a) => (
        <Button key={a} size="sm" type="button" variant={val(k) === a ? "default" : "outline"} onClick={() => set({ [k]: a })}>
          {a === "default" ? "As designed" : a === "left" ? "Left" : "Center"}
        </Button>
      ))}
    </div>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>Ready-made themes</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <Button key={p.name} variant="outline" size="sm" onClick={() => setTheme({ ...p.theme, radius: theme.radius, borderWidth: theme.borderWidth, headingAlign: theme.headingAlign, textAlign: theme.textAlign })}>
              <span className="mr-2 inline-block h-4 w-4 rounded-full border" style={{ background: p.theme.primary ?? DEFAULT_THEME.primary }} />
              {p.name}
            </Button>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Colours</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {COLORS.map(([k, label]) => (
            <div key={k} className="flex items-center gap-3 rounded-lg border p-2">
              <span className="flex-1 text-sm">{label}</span>
              <ColorCodeInput value={val(k) as string} onChange={(hex) => set({ [k]: hex })} />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Border &amp; corners</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>Corner roundness: {val("radius")} rem</Label>
            <input type="range" min={0} max={2} step={0.125} value={val("radius")} onChange={(e) => set({ radius: Number(e.target.value) })} className="w-full" />
          </div>
          <div>
            <Label>Border thickness: {val("borderWidth")} px</Label>
            <input type="range" min={0} max={4} step={1} value={val("borderWidth")} onChange={(e) => set({ borderWidth: Number(e.target.value) })} className="w-full" />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Alignment</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2"><Label>Headings</Label>{align("headingAlign")}</div>
          <div className="space-y-2"><Label>Paragraph text</Label>{align("textAlign")}</div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Preview</CardTitle></CardHeader>
        <CardContent>
          <div className="p-5" style={{ background: val("background") as string, color: val("foreground") as string, borderRadius: `${val("radius")}rem` }}>
            <h3 className="font-display text-2xl" style={{ textAlign: val("headingAlign") === "default" ? undefined : (val("headingAlign") as "left") }}>Hitech Furniture</h3>
            <div className="mt-3 p-4" style={{ background: val("card") as string, border: `${val("borderWidth")}px solid ${val("border")}`, borderRadius: `${val("radius")}rem` }}>
              <p className="text-sm" style={{ textAlign: val("textAlign") === "default" ? undefined : (val("textAlign") as "left") }}>Sofa, cot, mattress — every budget.</p>
              <div className="mt-3 flex gap-2">
                <span className="px-4 py-2 text-sm" style={{ background: val("primary") as string, color: val("primaryForeground") as string, borderRadius: `${val("radius")}rem` }}>Enquire</span>
                <span className="px-4 py-2 text-sm" style={{ background: val("accent") as string, borderRadius: `${val("radius")}rem` }}>Offer</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="sticky bottom-0 z-20 -mx-2 flex flex-wrap items-center gap-2 border-t bg-background/95 p-3 backdrop-blur">
        <span className="mr-auto text-sm text-muted-foreground">{saving ? "Saving…" : dirty ? "Saving soon…" : "✓ Saved & live — changes save by themselves"}</span>
        <Button variant="outline" size="sm" onClick={() => window.open("/", "_blank")}>View website</Button>
        <Button variant="outline" size="sm" onClick={() => setTheme(opened.current)} disabled={saving || JSON.stringify(theme) === JSON.stringify(opened.current)}>Undo my changes</Button>
        <Button variant="outline" size="sm" onClick={() => { setTheme({}); save({}); }} disabled={saving}>Reset colours to original</Button>
        <Button variant="destructive" size="sm" onClick={resetAll} disabled={saving}>Reset ALL to original</Button>
        {hasBackup && <Button variant="outline" size="sm" onClick={undoResetAll} disabled={saving}>Undo reset all</Button>}
        <Button onClick={() => save()} disabled={saving || !dirty}>{saving ? "Saving…" : "Save now"}</Button>
      </div>
    </div>
  );
}
