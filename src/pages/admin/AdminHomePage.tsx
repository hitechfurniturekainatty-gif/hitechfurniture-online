import { useCallback, useEffect, useRef, useState } from "react";
import { SocialLinksAdminCard } from "@/components/admin/SocialLinksAdminCard";
import { OptimizeHomeImagesButton } from "@/components/admin/OptimizeHomeImagesButton";
import { HomeLayoutEditor } from "@/components/admin/HomeLayoutEditor";
import { supabase } from "@/integrations/supabase/client";
import { AdminShell } from "@/components/admin/AdminShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import ThemeEditor from "@/components/admin/ThemeEditor";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SingleImagePicker } from "@/components/admin/SingleImagePicker";
import { MultiImagePicker } from "@/components/admin/MultiImagePicker";
import { toast } from "@/hooks/use-toast";
import { Loader2, Plus, Trash2, ArrowUp, ArrowDown, Save, Eye, EyeOff, Info } from "lucide-react";
import {
  fetchHomepageData,
  HeroSlide,
  HomepageSection,
  HomepageSettings,
  STYLE_PRESETS,
  SECTION_PRESETS,
} from "@/lib/homepage";

const DEFAULT_SETTINGS: Omit<HomepageSettings, "id"> = {
  brand_tagline: "",
  contact_phone: "",
  contact_phone_secondary: "",
  contact_email: "",
  address_lines: [],
  google_maps_url: "",
  google_maps_embed_url: "",
  whatsapp_number: "",
  whatsapp_default_message: "",
  instagram_url: "",
  facebook_url: "",
  managing_partner: "",
  footer_about: "",
  hero_arch_image_url: null,
  hero_glass_door_image_url: null,
  hero_interior_image_url: null,
  show_hero_window: true,
  show_hero_text: true,
  show_google_review: true,
  hero_brand_text: "",
  hero_headline_line1: "",
  hero_headline_line2: "",
  hero_scroll_hint: "",
  hero_caption_eyebrow: "",
  hero_caption_title: "",
  hide_public_prices: false,
  show_public_catalog: true,
};

const AdminHomePage = () => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<(HomepageSettings & { isNew?: boolean }) | null>(null);
  const [slides, setSlides] = useState<HeroSlide[]>([]);
  const [sections, setSections] = useState<HomepageSection[]>([]);

  const load = async () => {
    setLoading(true);
    const [settingsRes, slidesRes, sectionsRes] = await Promise.all([
      supabase.from("homepage_settings").select("*").limit(1).maybeSingle(),
      supabase.from("homepage_hero_slides").select("*").order("display_order", { ascending: true }),
      supabase.from("homepage_sections").select("*").order("display_order", { ascending: true }),
    ]);
    const nextSlides = (slidesRes.data ?? []) as HeroSlide[];
    // The public-catalog visibility rules live in a hidden system row — keep it out of the editor.
    const nextSections = ((sectionsRes.data ?? []) as HomepageSection[]).filter((x) => !x.section_key.startsWith("__"));
    if (settingsRes.data) {
      setSettings(settingsRes.data as HomepageSettings);
      savedSettingsRef.current = settingsRes.data as HomepageSettings;
    } else {
      setSettings({ id: "", ...DEFAULT_SETTINGS, isNew: true });
      savedSettingsRef.current = null;
    }
    setSlides(nextSlides);
    savedSlidesRef.current = Object.fromEntries(nextSlides.map((x) => [x.id, x]));
    setSections(nextSections);
    savedSectionsRef.current = Object.fromEntries(nextSections.map((x) => [x.id, x]));
    setLoading(false);
  };

  // ---------- auto-save (every text box, switch and dropdown) ----------
  // Photos were already saved the moment they were picked; text used to wait
  // for a "Save" click, so typed changes never reached the website. Now every
  // change is saved ~1 second after the last key press, and only the fields
  // that really changed are written (so nothing else is overwritten).
  const savedSettingsRef = useRef<HomepageSettings | null>(null);
  const savedSlidesRef = useRef<Record<string, HeroSlide>>({});
  const savedSectionsRef = useRef<Record<string, HomepageSection>>({});
  const latest = useRef({ settings, slides, sections });
  latest.current = { settings, slides, sections };
  const busyRef = useRef(false);
  const againRef = useRef(false);
  const [autoState, setAutoState] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  const [autoSavedAt, setAutoSavedAt] = useState<Date | null>(null);

  const changedFields = <T extends object>(cur: T, prev: T | undefined, keys: (keyof T)[]): Partial<T> => {
    const out: Partial<T> = {};
    for (const k of keys) {
      if (JSON.stringify(cur[k] ?? null) !== JSON.stringify(prev?.[k] ?? null)) out[k] = cur[k];
    }
    return out;
  };
  const SETTINGS_SKIP = new Set(["id", "isNew", "theme", "created_at", "updated_at", "singleton"]);
  const SLIDE_KEYS: (keyof HeroSlide)[] = ["image_url", "headline", "subheadline", "cta_label", "cta_link", "is_visible"];
  const SECTION_KEYS: (keyof HomepageSection)[] = ["eyebrow", "title", "body", "cta_label", "cta_link", "image_url", "image_urls", "style_preset", "text_align", "is_visible"];

  const pendingWork = () => {
    const { settings: st, slides: sl, sections: se } = latest.current;
    const jobs: { label: string; run: () => Promise<void>; commit: () => void }[] = [];
    if (st && !st.isNew && st.id && savedSettingsRef.current) {
      const keys = (Object.keys(st) as (keyof HomepageSettings)[]).filter((k) => !SETTINGS_SKIP.has(k as string));
      const patch = changedFields(st as HomepageSettings, savedSettingsRef.current, keys);
      if (Object.keys(patch).length) {
        const snap = { ...st } as HomepageSettings;
        jobs.push({
          label: "settings",
          run: async () => {
            const { data, error } = await supabase.from("homepage_settings").update(patch as never).eq("id", st.id).select("id");
            if (error) throw error;
            if (!data?.length) throw new Error("Not saved — please log in again as admin.");
          },
          commit: () => { savedSettingsRef.current = { ...(savedSettingsRef.current ?? snap), ...patch } as HomepageSettings; },
        });
      }
    }
    for (const x of sl) {
      const patch = changedFields(x, savedSlidesRef.current[x.id], SLIDE_KEYS);
      if (!Object.keys(patch).length) continue;
      jobs.push({
        label: "slide",
        run: async () => {
          const { data, error } = await supabase.from("homepage_hero_slides").update(patch).eq("id", x.id).select("id");
          if (error) throw error;
          if (!data?.length) throw new Error("Not saved — please log in again as admin.");
        },
        commit: () => { savedSlidesRef.current[x.id] = { ...(savedSlidesRef.current[x.id] ?? x), ...patch }; },
      });
    }
    for (const x of se) {
      const patch = changedFields(x, savedSectionsRef.current[x.id], SECTION_KEYS);
      if (!Object.keys(patch).length) continue;
      jobs.push({
        label: "section",
        run: async () => {
          const { data, error } = await supabase.from("homepage_sections").update(patch).eq("id", x.id).select("id");
          if (error) throw error;
          if (!data?.length) throw new Error("Not saved — please log in again as admin.");
        },
        commit: () => { savedSectionsRef.current[x.id] = { ...(savedSectionsRef.current[x.id] ?? x), ...patch }; },
      });
    }
    return jobs;
  };

  const flushSaves = useCallback(async (): Promise<boolean> => {
    if (busyRef.current) { againRef.current = true; return true; }
    const jobs = pendingWork();
    if (!jobs.length) { setAutoState((s) => (s === "pending" ? "saved" : s)); return true; }
    busyRef.current = true;
    setAutoState("saving");
    let ok = true;
    for (const j of jobs) {
      try { await j.run(); j.commit(); } catch (e) {
        ok = false;
        toast({ title: "Save failed", description: e instanceof Error ? e.message : (e as { message?: string })?.message, variant: "destructive" });
      }
    }
    busyRef.current = false;
    setAutoState(ok ? "saved" : "error");
    if (ok) setAutoSavedAt(new Date());
    if (againRef.current) { againRef.current = false; void flushSaves(); }
    return ok;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!pendingWork().length) return;
    setAutoState("pending");
    const t = window.setTimeout(() => void flushSaves(), 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, slides, sections, loading]);

  // Save anything still waiting when leaving the page.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (pendingWork().length) { void flushSaves(); e.preventDefault(); } };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); void flushSaves(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    load();
  }, []);

  // ---------- settings ----------
  const saveSettings = async () => {
    if (!settings) return;
    if (!settings.isNew) {
      setSaving(true);
      const ok = await flushSaves();
      setSaving(false);
      if (ok) toast({ title: "Saved — live on the website" });
      return;
    }
    setSaving(true);
    // theme is saved only by the Theme tab — never overwrite it from here
    // (stale `theme: {}` here was wiping saved colours).
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, isNew, theme: _theme, ...rest } = settings as typeof settings & { theme?: unknown };
    const payload = {
      ...rest,
      address_lines: rest.address_lines ?? [],
    };
    const { error } = isNew
      ? await supabase.from("homepage_settings").insert(payload)
      : await supabase.from("homepage_settings").update(payload).eq("id", id);
    setSaving(false);
    if (error) {
      toast({ title: "Save failed", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Home page settings saved" });
      load();
    }
  };

  // ---------- hero slides ----------
  const addSlide = async () => {
    const max = slides.reduce((m, s) => Math.max(m, s.display_order), 0);
    const { data, error } = await supabase
      .from("homepage_hero_slides")
      .insert({ image_url: "", display_order: max + 10, is_visible: true })
      .select()
      .single();
    if (error) return toast({ title: "Add failed", description: error.message, variant: "destructive" });
    setSlides((s) => [...s, data as HeroSlide]);
  };

  const updateSlideField = (id: string, patch: Partial<HeroSlide>) => {
    setSlides((arr) => arr.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  // "Save" buttons stay for peace of mind: they save right away instead of waiting a second.
  const persistSlide = async (_slide: HeroSlide) => {
    if (await flushSaves()) toast({ title: "Slide saved — live on the website" });
  };

  const deleteSlide = async (id: string) => {
    if (!confirm("Delete this slide?")) return;
    const { error } = await supabase.from("homepage_hero_slides").delete().eq("id", id);
    if (error) return toast({ title: "Delete failed", description: error.message, variant: "destructive" });
    setSlides((s) => s.filter((x) => x.id !== id));
  };

  const moveSlide = async (id: string, dir: -1 | 1) => {
    const sorted = [...slides].sort((a, b) => a.display_order - b.display_order);
    const idx = sorted.findIndex((s) => s.id === id);
    const swap = sorted[idx + dir];
    if (!swap) return;
    await flushSaves();
    const a = sorted[idx];
    const aOrder = a.display_order;
    const bOrder = swap.display_order;
    await Promise.all([
      supabase.from("homepage_hero_slides").update({ display_order: bOrder }).eq("id", a.id),
      supabase.from("homepage_hero_slides").update({ display_order: aOrder }).eq("id", swap.id),
    ]);
    load();
  };

  // ---------- sections ----------
  const addSection = async () => {
    const key = prompt("Section key (e.g. about_us, find_us). Use lowercase + underscores.")?.trim().toLowerCase();
    if (!key) return;
    if (!/^[a-z0-9_]+$/.test(key)) {
      return toast({ title: "Invalid key", description: "Use lowercase letters, digits and underscores.", variant: "destructive" });
    }
    const max = sections.reduce((m, s) => Math.max(m, s.display_order), 0);
    const { data, error } = await supabase
      .from("homepage_sections")
      .insert({
        section_key: key,
        display_order: max + 10,
        is_visible: true,
        style_preset: "default",
        text_align: "left",
      })
      .select()
      .single();
    if (error) return toast({ title: "Add failed", description: error.message, variant: "destructive" });
    setSections((arr) => [...arr, data as HomepageSection]);
  };

  const updateSectionField = (id: string, patch: Partial<HomepageSection>) => {
    setSections((arr) => arr.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const persistSection = async (_section: HomepageSection) => {
    if (await flushSaves()) toast({ title: "Section saved — live on the website" });
  };

  const deleteSection = async (id: string) => {
    if (!confirm("Delete this section?")) return;
    const { error } = await supabase.from("homepage_sections").delete().eq("id", id);
    if (error) return toast({ title: "Delete failed", description: error.message, variant: "destructive" });
    setSections((arr) => arr.filter((s) => s.id !== id));
  };

  const moveSection = async (id: string, dir: -1 | 1) => {
    const sorted = [...sections].sort((a, b) => a.display_order - b.display_order);
    const idx = sorted.findIndex((s) => s.id === id);
    const swap = sorted[idx + dir];
    if (!swap) return;
    await flushSaves();
    const a = sorted[idx];
    const aOrder = a.display_order;
    const bOrder = swap.display_order;
    await Promise.all([
      supabase.from("homepage_sections").update({ display_order: bOrder }).eq("id", a.id),
      supabase.from("homepage_sections").update({ display_order: aOrder }).eq("id", swap.id),
    ]);
    load();
  };

  if (loading || !settings) {
    return (
      <AdminShell>
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
        </div>
      </AdminShell>
    );
  }

  const sortedSlides = [...slides].sort((a, b) => a.display_order - b.display_order);
  const sortedSections = [...sections].sort((a, b) => a.display_order - b.display_order);

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-foreground md:text-3xl">Home Page</h1>
          <p className="text-sm text-muted-foreground">
            Edit the live banner, sections, contact details and social links shown to visitors.
          </p>
        </div>
        <OptimizeHomeImagesButton />
      </div>

      {/* Prominent admin-only master controls for the public catalog.
          Auto-saves on toggle so admins never wonder if the change took effect. */}
      <PublicCatalogMasterControls
        settings={settings}
        onChanged={(patch) => setSettings({ ...settings, ...patch })}
      />

      <Tabs defaultValue="layout">
        <TabsList className="mb-4 w-full justify-start overflow-x-auto [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:w-auto">
          <TabsTrigger value="layout" className="whitespace-nowrap">Page Layout</TabsTrigger>
          <TabsTrigger value="theme" className="whitespace-nowrap">Theme &amp; Colours</TabsTrigger>
          <TabsTrigger value="hero" className="whitespace-nowrap">Hero Slider</TabsTrigger>
          <TabsTrigger value="hero_images" className="whitespace-nowrap">Main Images</TabsTrigger>
          <TabsTrigger value="sections" className="whitespace-nowrap">Sections</TabsTrigger>
          <TabsTrigger value="contact" className="whitespace-nowrap">Contact &amp; Find Us</TabsTrigger>
          <TabsTrigger value="social" className="whitespace-nowrap">Social</TabsTrigger>
        </TabsList>
        <p className={`-mt-2 mb-3 text-xs font-medium ${autoState === "error" ? "text-destructive" : autoState === "saving" || autoState === "pending" ? "text-amber-600" : "text-emerald-600"}`}>
          {autoState === "saving" ? "Saving…" : autoState === "pending" ? "Saving soon…" : autoState === "error" ? "Some changes could not be saved — see the red message, then try again." : autoSavedAt ? `✓ Saved & live on the website (${autoSavedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})` : "Every tab saves by itself about 1 second after you stop typing, and shows on the website at once."}
        </p>

        {/* HERO */}
        <TabsContent value="layout" className="space-y-4">
          <HomeLayoutEditor />
        </TabsContent>

        <TabsContent value="theme" className="space-y-4">
          <ThemeEditor settingsId={settings.isNew ? "" : settings.id} />
        </TabsContent>

        <TabsContent value="hero" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">Hero banner slides</CardTitle>
              <Button size="sm" onClick={addSlide}><Plus className="mr-1 h-4 w-4" />Add slide</Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">
                Each photo can have its own text. Headline and Subheadline replace the big heading and the line under it while that photo is on screen;
                the button text and link replace the white button. Leave them empty to use the text from Page Layout → Big photo section (top).
              </p>
              {sortedSlides.length === 0 && (
                <p className="rounded-md border border-dashed border-border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
                  No slides yet. Add your first banner — it will auto-advance every 5 seconds on the home page.
                </p>
              )}
              {sortedSlides.map((s, i) => (
                <div key={s.id} className="rounded-lg border border-border bg-card p-4 shadow-card-soft">
                  <div className="grid gap-4 md:grid-cols-[200px_1fr]">
                    <div>
                      <Label className="mb-2 block text-xs">Image (recommended 1600×900)</Label>
                      <SingleImagePicker
                        value={s.image_url || null}
                        onChange={async (url) => {
                          const next = url || "";
                          updateSlideField(s.id, { image_url: next });
                          // Persist immediately so the uploaded banner can never
                          // be lost by forgetting to click "Save".
                          const { error } = await supabase
                            .from("homepage_hero_slides")
                            .update({ image_url: next })
                            .eq("id", s.id);
                          if (error) {
                            toast({ title: "Image save failed", description: error.message, variant: "destructive" });
                          } else if (next) {
                            toast({ title: "Banner image saved" });
                          }
                        }}
                        bucket="homepage-media"
                        folder="hero"
                      />
                    </div>
                    <div className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <Label className="text-xs">Headline</Label>
                          <Input value={s.headline ?? ""} onChange={(e) => updateSlideField(s.id, { headline: e.target.value })} />
                        </div>
                        <div>
                          <Label className="text-xs">Subheadline</Label>
                          <Input value={s.subheadline ?? ""} onChange={(e) => updateSlideField(s.id, { subheadline: e.target.value })} />
                        </div>
                        <div>
                          <Label className="text-xs">CTA label (optional)</Label>
                          <Input value={s.cta_label ?? ""} onChange={(e) => updateSlideField(s.id, { cta_label: e.target.value })} placeholder="Explore catalog" />
                        </div>
                        <div>
                          <Label className="text-xs">CTA link</Label>
                          <Input value={s.cta_link ?? ""} onChange={(e) => updateSlideField(s.id, { cta_link: e.target.value })} placeholder="/catalog" />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                          <Switch checked={s.is_visible} onCheckedChange={(v) => updateSlideField(s.id, { is_visible: v })} id={`vis-${s.id}`} />
                          <Label htmlFor={`vis-${s.id}`} className="text-xs flex items-center gap-1">
                            {s.is_visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                            {s.is_visible ? "Visible" : "Hidden"}
                          </Label>
                        </div>
                        <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => moveSlide(s.id, -1)}>
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button size="sm" variant="ghost" disabled={i === sortedSlides.length - 1} onClick={() => moveSlide(s.id, 1)}>
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                        <div className="ml-auto flex gap-2">
                          <Button size="sm" variant="destructive" onClick={() => deleteSlide(s.id)}>
                            <Trash2 className="mr-1 h-4 w-4" />Delete
                          </Button>
                          <Button size="sm" onClick={() => persistSlide(s)}>
                            <Save className="mr-1 h-4 w-4" />Save
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* HERO IMAGES (cinematic Visual Journey) */}
        <TabsContent value="hero_images" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Cinematic hero — main images</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <p className="text-xs text-muted-foreground">
                Full-screen photos for the big photo section at the top of the home page.
                Leave any box empty to use the built-in photo. Recommended size: 1920×1080 or
                larger, landscape.
              </p>
              {slides.some((x) => x.is_visible && x.image_url) && (
                <p className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                  <Info className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>ഇപ്പോൾ <b>Hero Slider</b>-ൽ ഫോട്ടോകൾ ഉള്ളതുകൊണ്ട് വെബ്സൈറ്റിൽ അതാണ് കാണിക്കുന്നത്. ഇവിടത്തെ 3 ഫോട്ടോകൾ കാണിക്കുക Hero Slider-ൽ കാണിക്കുന്ന (Visible) slide ഒന്നും ഇല്ലാത്തപ്പോൾ മാത്രം.</span>
                </p>
              )}
              {([
                { key: "hero_arch_image_url", label: "1. First photo", hint: "Shown first when the page opens." },
                { key: "hero_glass_door_image_url", label: "2. Second photo", hint: "Shown next as the visitor scrolls." },
                { key: "hero_interior_image_url", label: "3. Third photo", hint: "Shown after the second photo." },
              ] as const).map(({ key, label, hint }) => (
                <div key={key} className="grid gap-4 md:grid-cols-[220px_1fr]">
                  <SingleImagePicker
                    value={(settings[key] as string | null) || null}
                    onChange={async (url) => {
                      const next = url || null;
                      setSettings({ ...settings, [key]: next } as typeof settings);
                      // Persist immediately so the upload can never be lost.
                      if (settings.id) {
                        const patch: Partial<HomepageSettings> = { [key]: next };
                        const { error } = await supabase
                          .from("homepage_settings")
                          .update(patch)
                          .eq("id", settings.id);
                        if (error) {
                          toast({ title: "Image save failed", description: error.message, variant: "destructive" });
                        } else {
                          toast({ title: "Hero image saved", description: "Refresh the home page to see it." });
                        }
                      }
                    }}
                    bucket="homepage-media"
                    folder="hero-cinematic"
                  />
                  <div className="space-y-1.5 pt-1">
                    <Label className="text-sm font-semibold">{label}</Label>
                    <p className="text-xs text-muted-foreground">{hint}</p>
                  </div>
                </div>
              ))}
              {settings.isNew && (
                <p className="rounded-md border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                  Save the Contact tab once to create the settings row, then upload images here.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Visibility & overlay text</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">
                The top text can be changed in three places. If more than one is filled, the website shows:
                1) the photo's own text in <b>Hero Slider</b>, then 2) <b>Page Layout → Big photo section (top)</b>, then 3) these boxes.
                Empty boxes are skipped.
              </p>
              <div className="flex flex-wrap items-center gap-6">
                <div className="flex items-center gap-2">
                  <Switch id="show-hero-window" checked={settings.show_hero_window} onCheckedChange={(v) => setSettings({ ...settings, show_hero_window: v })} />
                  <Label htmlFor="show-hero-window" className="text-sm">Show cinematic main hero</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch id="show-hero-text" checked={settings.show_hero_text} onCheckedChange={(v) => setSettings({ ...settings, show_hero_text: v })} />
                  <Label htmlFor="show-hero-text" className="text-sm">Show text on main image</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch id="show-google-review" checked={settings.show_google_review} onCheckedChange={(v) => setSettings({ ...settings, show_google_review: v })} />
                  <Label htmlFor="show-google-review" className="text-sm">Show "Rate us on Google" section</Label>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <Label className="text-xs">Brand line (small caps above headline)</Label>
                  <Input value={settings.hero_brand_text ?? ""} onChange={(e) => setSettings({ ...settings, hero_brand_text: e.target.value })} placeholder="Hitech Furniture & Interiors" />
                </div>
                <div>
                  <Label className="text-xs">Scroll hint text</Label>
                  <Input value={settings.hero_scroll_hint ?? ""} onChange={(e) => setSettings({ ...settings, hero_scroll_hint: e.target.value })} placeholder="Scroll to explore" />
                </div>
                <div>
                  <Label className="text-xs">Headline — line 1</Label>
                  <Input value={settings.hero_headline_line1 ?? ""} onChange={(e) => setSettings({ ...settings, hero_headline_line1: e.target.value })} placeholder="Luxury Furniture," />
                </div>
                <div>
                  <Label className="text-xs">Headline — line 2</Label>
                  <Input value={settings.hero_headline_line2 ?? ""} onChange={(e) => setSettings({ ...settings, hero_headline_line2: e.target.value })} placeholder="Redefined." />
                </div>
                <div>
                  <Label className="text-xs">Small caption — label (bottom of the photo)</Label>
                  <Input value={settings.hero_caption_eyebrow ?? ""} onChange={(e) => setSettings({ ...settings, hero_caption_eyebrow: e.target.value })} placeholder="Step inside" />
                </div>
                <div>
                  <Label className="text-xs">Small caption — text (bottom of the photo)</Label>
                  <Input value={settings.hero_caption_title ?? ""} onChange={(e) => setSettings({ ...settings, hero_caption_title: e.target.value })} placeholder="Welcome to the showroom" />
                </div>
              </div>
              <div className="flex justify-end">
                <Button onClick={saveSettings} disabled={saving}>
                  {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}Save now
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* SECTIONS */}
        <TabsContent value="sections" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">Editable sections</CardTitle>
              <Button size="sm" onClick={addSection}><Plus className="mr-1 h-4 w-4" />Add section</Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">
                Suggested keys: {SECTION_PRESETS.map((p) => p.key).join(", ")}. Reorder with the arrows; toggle visibility to hide a section without deleting it.
              </p>
              {sortedSections.map((s, i) => (
                <div key={s.id} className="rounded-lg border border-border bg-card p-4 shadow-card-soft">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold text-secondary-foreground">
                      {s.section_key}
                    </span>
                    {(s.section_key === "hero_intro" || s.section_key === "brand_story") && (
                      <span className="basis-full rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 sm:order-last">
                        {s.section_key === "hero_intro"
                          ? "ഈ box പഴയ മുകളിലെ banner-ന്റേതാണ്, ഇത് വെബ്സൈറ്റിൽ കാണിക്കില്ല. മുകളിലെ വലിയ ഫോട്ടോയിലെ എഴുത്ത് മാറ്റാൻ Page Layout → Big photo section (top) തുറക്കുക."
                          : "ഈ എഴുത്ത് Page Layout → Our story-യിൽ ഒന്നും എഴുതാത്തപ്പോൾ മാത്രം അവിടെ കാണിക്കും."}
                      </span>
                    )}
                    <div className="flex items-center gap-2">
                      <Switch checked={s.is_visible} onCheckedChange={(v) => updateSectionField(s.id, { is_visible: v })} id={`secvis-${s.id}`} />
                      <Label htmlFor={`secvis-${s.id}`} className="text-xs flex items-center gap-1">
                        {s.is_visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                        {s.is_visible ? "Visible" : "Hidden"}
                      </Label>
                    </div>
                    <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => moveSection(s.id, -1)}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button size="sm" variant="ghost" disabled={i === sortedSections.length - 1} onClick={() => moveSection(s.id, 1)}>
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <div className="ml-auto flex gap-2">
                      <Button size="sm" variant="destructive" onClick={() => deleteSection(s.id)}>
                        <Trash2 className="mr-1 h-4 w-4" />Delete
                      </Button>
                      <Button size="sm" onClick={() => persistSection(s)}>
                        <Save className="mr-1 h-4 w-4" />Save
                      </Button>
                    </div>
                  </div>
                  <div className="grid gap-4 md:grid-cols-[200px_1fr]">
                    <div>
                      <Label className="mb-2 block text-xs">Cover image (optional)</Label>
                      <SingleImagePicker
                        value={s.image_url || null}
                        onChange={async (url) => {
                          updateSectionField(s.id, { image_url: url });
                          const { error } = await supabase
                            .from("homepage_sections")
                            .update({ image_url: url })
                            .eq("id", s.id);
                          if (error) {
                            toast({ title: "Image save failed", description: error.message, variant: "destructive" });
                          } else if (url) {
                            toast({ title: "Section image saved" });
                          }
                        }}
                        bucket="homepage-media"
                        folder="sections"
                      />
                      <Label className="mb-2 mt-4 block text-xs">
                        Gallery (auto-rotates every 3s)
                      </Label>
                      <MultiImagePicker
                        value={s.image_urls}
                        onChange={async (joined) => {
                          updateSectionField(s.id, { image_urls: joined });
                          const { error } = await supabase
                            .from("homepage_sections")
                            .update({ image_urls: joined })
                            .eq("id", s.id);
                          if (error) {
                            toast({ title: "Gallery save failed", description: error.message, variant: "destructive" });
                          }
                        }}
                        bucket="homepage-media"
                        folder="sections"
                      />
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Add 2+ images to show a slideshow. With one image, the cover above is used.
                      </p>
                    </div>
                    <div className="space-y-3">
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <Label className="text-xs">Eyebrow (small label above title)</Label>
                          <Input value={s.eyebrow ?? ""} onChange={(e) => updateSectionField(s.id, { eyebrow: e.target.value })} />
                        </div>
                        <div>
                          <Label className="text-xs">Title</Label>
                          <Input value={s.title ?? ""} onChange={(e) => updateSectionField(s.id, { title: e.target.value })} />
                        </div>
                      </div>
                      <div>
                        <Label className="text-xs">Body</Label>
                        <Textarea rows={3} value={s.body ?? ""} onChange={(e) => updateSectionField(s.id, { body: e.target.value })} />
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <Label className="text-xs">CTA label (optional)</Label>
                          <Input value={s.cta_label ?? ""} onChange={(e) => updateSectionField(s.id, { cta_label: e.target.value })} />
                        </div>
                        <div>
                          <Label className="text-xs">CTA link</Label>
                          <Input value={s.cta_link ?? ""} onChange={(e) => updateSectionField(s.id, { cta_link: e.target.value })} placeholder="/catalog or https://..." />
                        </div>
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        <div>
                          <Label className="text-xs">Style preset</Label>
                          <Select value={s.style_preset} onValueChange={(v) => updateSectionField(s.id, { style_preset: v as HomepageSection["style_preset"] })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {STYLE_PRESETS.map((p) => (
                                <SelectItem key={p.value} value={p.value}>
                                  <div>
                                    <div className="font-medium">{p.label}</div>
                                    <div className="text-xs text-muted-foreground">{p.description}</div>
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-xs">Text alignment</Label>
                          <Select value={s.text_align} onValueChange={(v) => updateSectionField(s.id, { text_align: v as HomepageSection["text_align"] })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="left">Left</SelectItem>
                              <SelectItem value="center">Center</SelectItem>
                              <SelectItem value="right">Right</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        {/* CONTACT */}
        <TabsContent value="contact" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Contact &amp; Find Us</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="text-xs">Brand tagline <span className="font-normal text-muted-foreground">(used on product share cards / PDFs)</span></Label>
                <Input value={settings.brand_tagline} onChange={(e) => setSettings({ ...settings, brand_tagline: e.target.value })} />
              </div>
              <div>
                <Label className="text-xs">Footer about</Label>
                <Textarea rows={3} value={settings.footer_about ?? ""} onChange={(e) => setSettings({ ...settings, footer_about: e.target.value })} />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <Label className="text-xs">Primary phone</Label>
                  <Input inputMode="tel" value={settings.contact_phone ?? ""} onChange={(e) => setSettings({ ...settings, contact_phone: e.target.value })} placeholder="+91 98951 34482" />
                </div>
                <div>
                  <Label className="text-xs">Secondary phone</Label>
                  <Input inputMode="tel" value={settings.contact_phone_secondary ?? ""} onChange={(e) => setSettings({ ...settings, contact_phone_secondary: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Email</Label>
                  <Input value={settings.contact_email ?? ""} onChange={(e) => setSettings({ ...settings, contact_email: e.target.value })} />
                </div>
                <div>
                  <Label className="text-xs">Managing partner <span className="font-normal text-muted-foreground">(for records — not shown on the website)</span></Label>
                  <Input value={settings.managing_partner ?? ""} onChange={(e) => setSettings({ ...settings, managing_partner: e.target.value })} />
                </div>
              </div>
              <div>
                <Label className="text-xs">Address (one line per row)</Label>
                <Textarea
                  rows={4}
                  value={(settings.address_lines ?? []).join("\n")}
                  onChange={(e) =>
                    setSettings({ ...settings, address_lines: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean) })
                  }
                />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <Label className="text-xs">Google Maps URL (open in new tab)</Label>
                  <Input value={settings.google_maps_url ?? ""} onChange={(e) => setSettings({ ...settings, google_maps_url: e.target.value })} placeholder="https://maps.app.goo.gl/..." />
                </div>
                <div>
                  <Label className="text-xs">Embedded map URL</Label>
                  <Input value={settings.google_maps_embed_url ?? ""} onChange={(e) => setSettings({ ...settings, google_maps_embed_url: e.target.value })} placeholder="https://www.google.com/maps?...&output=embed" />
                </div>
              </div>
              <div className="flex justify-end">
                <Button onClick={saveSettings} disabled={saving}>
                  {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}Save now
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* SOCIAL */}
        <TabsContent value="social" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Social &amp; messaging</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                <div>
                  <Label className="text-xs">WhatsApp number (digits only, with country code)</Label>
                  <Input value={settings.whatsapp_number} onChange={(e) => setSettings({ ...settings, whatsapp_number: e.target.value.replace(/\D/g, "") })} placeholder="919895134482" />
                </div>
                <div>
                  <Label className="text-xs">WhatsApp default message</Label>
                  <Input value={settings.whatsapp_default_message} onChange={(e) => setSettings({ ...settings, whatsapp_default_message: e.target.value })} />
                </div>
                <p className="text-xs text-muted-foreground md:col-span-2">Instagram, Facebook, Google review and other social links are managed in the list below.</p>
              </div>
              <div className="flex justify-end">
                <Button onClick={saveSettings} disabled={saving}>
                  {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}Save now
                </Button>
              </div>
            </CardContent>
          </Card>
          <SocialLinksAdminCard settings={settings} onSettingsSynced={(patch) => setSettings((prev) => (prev ? { ...prev, ...patch } : prev))} />
        </TabsContent>
      </Tabs>
    </AdminShell>
  );
};

export default AdminHomePage;

/**
 * Two big master switches at the top of the Home Page admin screen.
 *
 *  • Items ON/OFF  → flips `homepage_settings.show_public_catalog` AND, when
 *    turned ON, bulk-publishes every product/bundle so per-item "draft"
 *    flags don't silently hide everything from the public catalog.
 *  • Prices ON/OFF → flips `homepage_settings.hide_public_prices` (inverted
 *    for UX clarity: switch ON = prices visible).
 *
 *  Both auto-save the moment they are toggled — no separate Save click.
 */
const PublicCatalogMasterControls = ({
  settings,
  onChanged,
}: {
  settings: (HomepageSettings & { isNew?: boolean }) | null;
  onChanged: (patch: Partial<HomepageSettings>) => void;
}) => {
  const [busy, setBusy] = useState<"items" | "prices" | null>(null);

  if (!settings) return null;

  const itemsOn = settings.show_public_catalog !== false;
  const pricesOn = !settings.hide_public_prices;

  const persist = async (patch: Partial<HomepageSettings>) => {
    if (settings.isNew || !settings.id) {
      const { data, error } = await supabase
        .from("homepage_settings")
        .insert({ ...DEFAULT_SETTINGS, ...patch })
        .select()
        .single();
      if (error) throw error;
      onChanged({ ...(data as any), isNew: false } as any);
    } else {
      const { error } = await supabase
        .from("homepage_settings")
        .update(patch)
        .eq("id", settings.id);
      if (error) throw error;
      onChanged(patch);
    }
  };

  const toggleItems = async (on: boolean) => {
    setBusy("items");
    try {
      await persist({ show_public_catalog: on });
      if (on) {
        // Make sure every item is actually marked published so the public
        // catalog page (which filters by is_published) shows them all.
        await Promise.all([
          supabase.from("products").update({ is_published: true }).is("deleted_at", null),
          supabase.from("product_bundles").update({ is_published: true }).is("deleted_at", null),
        ]);
      }
      toast({ title: on ? "Public catalog: items visible" : "Public catalog hidden" });
    } catch (e: any) {
      toast({ title: "Failed", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const togglePrices = async (on: boolean) => {
    setBusy("prices");
    try {
      await persist({ hide_public_prices: !on });
      toast({ title: on ? "Prices & MRP visible to public" : "Prices & MRP hidden from public" });
    } catch (e: any) {
      toast({ title: "Failed", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="mb-6 border-primary/40 bg-primary/5">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Public Catalog — Master Controls (Admin only)</CardTitle>
        <p className="text-xs text-muted-foreground">
          Use these two switches to instantly show or hide what visitors see on the public catalog. Changes save automatically.{" "}
          <a href="/admin/catalog-visibility" className="font-semibold text-primary underline underline-offset-2">Hide by category, sub-category or item →</a>
        </p>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-card-soft">
          <div>
            <Label htmlFor="master-items" className="text-sm font-semibold">Show items in public catalog</Label>
            <p className="text-xs text-muted-foreground">Turning ON also publishes every product &amp; bundle.</p>
          </div>
          <div className="flex items-center gap-2">
            {busy === "items" && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            <Switch
              id="master-items"
              checked={itemsOn}
              disabled={busy !== null}
              onCheckedChange={toggleItems}
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-card-soft">
          <div>
            <Label htmlFor="master-prices" className="text-sm font-semibold">Show prices &amp; MRP</Label>
            <p className="text-xs text-muted-foreground">Hides every price &amp; MRP across the public site when OFF.</p>
          </div>
          <div className="flex items-center gap-2">
            {busy === "prices" && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
            <Switch
              id="master-prices"
              checked={pricesOn}
              disabled={busy !== null}
              onCheckedChange={togglePrices}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
};