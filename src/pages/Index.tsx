import { fetchCategoriesInStock } from "@/lib/categoriesInStock";
import { Fragment, useEffect, useState, lazy, Suspense } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SiteHeader } from "@/components/SiteHeader";
import { ProductCard, type ProductCardData } from "@/components/ProductCard";
import { Button } from "@/components/ui/button";
import { ArrowRight, Copy, Check, QrCode, Star, MapPin, Phone, ClipboardList, Sparkles } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { SectionSlideshow } from "@/components/SectionSlideshow";
import { OffersStrip } from "@/components/OffersStrip";
import { LuxuryScrollHero, TrustStrip, ShopByRoom, InteriorIntro } from "@/components/LuxuryScrollHero";
import { useHomeLayout } from "@/hooks/useHomeLayout";
import { onLiveRefresh } from "@/lib/liveRefresh";
import { blockText, type BlockId } from "@/lib/homeLayout";
import { SectionStyleWrap } from "@/components/SectionStyleWrap";
import { openEnquiryForm } from "@/lib/enquiryForm";
import { usePublicCatalogVisibility } from "@/hooks/usePublicCatalogVisibility";
import { useSocialLinks } from "@/hooks/useSocialLinks";
import { ConnectSection } from "@/components/SocialLinks";

import { Seo } from "@/components/Seo";
import { LOCAL_BUSINESS_JSONLD } from "@/lib/localBusinessSchema";
import {
  alignClass,
  fetchHomepageData,
  HomepageSection,
  HomepageSettings,
  type HeroSlide,
  presetClasses,
} from "@/lib/homepage";
import { cn } from "@/lib/utils";
import { productImgProps } from "@/lib/productImage";

const SiteFooter = lazy(() =>
  import("@/components/SiteFooter").then((m) => ({ default: m.SiteFooter })),
);
const WhatsAppFab = lazy(() =>
  import("@/components/WhatsAppFab").then((m) => ({ default: m.WhatsAppFab })),
);

type Cat = { id: string; name: string; slug: string; image_url: string | null };

const Index = () => {
  const [categories, setCategories] = useState<Cat[]>([]);
  const [featured, setFeatured] = useState<(ProductCardData & { main_category_id?: string | null; sub_category_id?: string | null })[]>([]);
  const vis = usePublicCatalogVisibility();
  const social = useSocialLinks();
  const layout = useHomeLayout();
  const [stockMain, setStockMain] = useState<Record<string, number> | null>(null);
  useEffect(() => { let off = false; fetchCategoriesInStock().then((m) => { if (!off) setStockMain(m.main); }).catch(() => {}); return () => { off = true; }; }, []);
  // Only categories with in-stock items are shown (visibility hiding still keeps those tiles).
  const shownCategories = stockMain ? categories.filter((c) => (stockMain[c.id] ?? 0) > 0) : [];
  const shownFeatured = featured.filter((p) => !vis.itemHidden({ id: p.id, main_category_id: p.main_category_id, sub_category_id: p.sub_category_id }));
  const [sections, setSections] = useState<HomepageSection[]>([]);
  const [settings, setSettings] = useState<HomepageSettings | null>(null);
  const [slides, setSlides] = useState<HeroSlide[]>([]);

  useEffect(() => {
    let cancelled = false;
    const loadCategories = async () => {
      const { data } = await supabase
        .from("main_categories")
        .select("id, name, slug, image_url")
        .is("deleted_at", null)
        .order("display_order", { ascending: true });
      if (!cancelled) setCategories(data ?? []);
    };
    void loadCategories().catch(()=>{ /* categories can retry via realtime */ });
    // Each section can render as soon as its own data arrives.
    void (async()=>{
      try{
        const {data}=await supabase.from("products")
          .select("id, product_name, product_code, mrp, offer_price, available_colors, stock_quantity, main_category_id, sub_category_id, product_images(image_url, display_order)")
          .eq("is_published",true).eq("is_featured",true).is("deleted_at",null)
          .order("created_at",{ascending:false}).limit(8);
        if(!cancelled)setFeatured((data||[]) as ProductCardData[]);
      }catch{ /* optional featured section */ }
    })();
    const reloadHome = () => { void fetchHomepageData().then(hp=>{
      if(cancelled) return;
      // Only update what really changed, so the quiet re-reads never make the page jump.
      const same = <T,>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);
      setSections(p => same(p, hp.sections) ? p : hp.sections);
      setSettings(p => same(p, hp.settings) ? p : hp.settings);
      setSlides(p => same(p, hp.slides) ? p : hp.slides);
    }).catch(()=>{ /* default hero remains available */ }); };
    reloadHome();

    type IdleCb = (cb: () => void, opts?: { timeout: number }) => number;
    const idle = (window as unknown as { requestIdleCallback?: IdleCb }).requestIdleCallback;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const setup = () => {
      if (cancelled) return;
      channel = supabase
        .channel("home-main-categories")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "main_categories" },
          () => { loadCategories(); },
        )
        .on("postgres_changes", { event: "*", schema: "public", table: "homepage_settings" }, reloadHome)
        .on("postgres_changes", { event: "*", schema: "public", table: "homepage_hero_slides" }, reloadHome)
        .on("postgres_changes", { event: "*", schema: "public", table: "homepage_sections" }, reloadHome)
        .subscribe();
      import("./Catalog.tsx"); import("./ProductDetail.tsx");
    };
    if (idle) idle(setup, { timeout: 4000 }); else setTimeout(setup, 2500);
    // Visitors don't get realtime events, so re-read the home page text quietly too.
    const stopPolling = onLiveRefresh(reloadHome);

    return () => {
      cancelled = true;
      stopPolling();
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  const brandStory = sections.find((s) => s.section_key === "brand_story");
  const belowSections = sections.filter((s) => s.section_key !== "hero_intro" && s.section_key !== "brand_story");
  const reviewUrl = social.links.find((l) => l.key === "google")?.url || GOOGLE_REVIEW_URL;

  const renderBlock = (id: BlockId) => {
    const t = blockText(layout, id);
    switch (id) {
      case "trust":
        return <TrustStrip layout={layout} />;
      case "connect":
        return social.ready && social.config.show_on_home ? <ConnectSection links={social.links} eyebrow={t("eyebrow")} title={t("title")} body={t("body")} /> : null;
      case "rooms":
        return <ShopByRoom layout={layout} />;
      case "interior_intro":
        return <InteriorIntro layout={layout} />;
      case "story": {
        // Older "brand_story" section text still applies unless the layout overrides it.
        const st = (k: string, legacy?: string | null) => (layout.text[`story.${k}`]?.trim() ? t(k) : legacy || t(k));
        return (
          <section id="about" className="container-page py-14 md:py-20">
            <div className="mx-auto max-w-5xl overflow-hidden rounded-[2rem] border border-border bg-card shadow-card-soft">
              <div className="grid md:grid-cols-[0.8fr_1.2fr]">
                <div className="flex flex-col justify-between bg-primary px-7 py-9 text-primary-foreground md:px-10 md:py-12">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.28em] text-primary-foreground/70">{st("badge", brandStory?.eyebrow)}</p>
                    <p className="mt-5 font-display text-4xl leading-none md:text-5xl">{t("number")}</p>
                    <p className="mt-2 max-w-[14rem] text-sm leading-relaxed text-primary-foreground/75">{t("number_text")}</p>
                  </div>
                  <p className="mt-10 text-xs uppercase tracking-[0.22em] text-primary-foreground/60">{t("place")}</p>
                </div>
                <div className="p-7 sm:p-9 md:p-12">
                  <p className="text-xs font-semibold uppercase tracking-[0.25em] text-accent">{t("eyebrow")}</p>
                  <h2 className="mt-3 max-w-2xl font-display text-3xl leading-tight text-foreground md:text-4xl">{st("title", brandStory?.title)}</h2>
                  <p className="mt-5 max-w-2xl whitespace-pre-line text-sm leading-7 text-muted-foreground md:text-base">{st("body", brandStory?.body)}</p>
                  <div className="mt-7 flex flex-wrap gap-3">
                    <Link to="/about" className="inline-flex items-center gap-2 text-sm font-bold text-primary hover:underline">{t("link1")} <ArrowRight className="h-4 w-4" /></Link>
                    <a href="/catalog" className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">{t("link2")} <ArrowRight className="h-4 w-4" /></a>
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      }
      case "delivery":
        return (
          <section className="container-page pb-5">
            <div className="mx-auto max-w-4xl rounded-2xl bg-muted/55 px-5 py-4 text-center">
              <p className="whitespace-pre-line text-xs leading-6 text-muted-foreground sm:text-sm">
                {t("text") ? t("text") : (<>
                  Showroom in <strong className="text-foreground">Kalpetta, Wayanad</strong>. We deliver across{" "}
                  <strong className="text-foreground">Kerala</strong> including the{" "}
                  <strong className="text-foreground">Malabar region</strong>, to{" "}
                  <strong className="text-foreground">Bengaluru</strong> and{" "}
                  <strong className="text-foreground">Tamil Nadu</strong>. Enquire on WhatsApp for delivery to your location.
                </>)}
              </p>
            </div>
          </section>
        );
      case "categories":
        return (
          <section className="container-page py-14 md:py-20">
            <div className="mb-8 flex items-end justify-between gap-6 md:mb-10">
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-accent">{t("eyebrow")}</p>
                <h2 className="font-display text-3xl text-foreground md:text-4xl">{t("title")}</h2>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground md:text-base">{t("body")}</p>
              </div>
              <Link to="/catalog" className="hidden items-center gap-2 text-sm font-bold text-primary hover:underline sm:flex">{t("link")} <ArrowRight className="h-4 w-4" /></Link>
            </div>
            {shownCategories.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
                <p className="text-muted-foreground">Our furniture categories will appear here.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-6">
                {shownCategories.map((c) => (
                  <Link key={c.id} to={`/catalog?cat=${c.slug}`} className="group overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-product">
                    <div className="relative aspect-[1/0.88] overflow-hidden bg-muted/40">
                      {c.image_url ? (
                        <img
                          {...productImgProps(c.image_url, { widths: [240, 360, 540], sizes: "(max-width: 768px) 50vw, (max-width: 1024px) 33vw, 17vw", fallbackWidth: 360, quality: 78 })}
                          alt={c.name} loading="lazy" decoding="async" width={360} height={320}
                          className="h-full w-full object-contain p-4 transition duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-primary/10 to-accent/10"><span className="font-display text-3xl text-primary">{c.name[0]}</span></div>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 px-4 py-3.5">
                      <span className="text-sm font-bold text-foreground">{c.name}</span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-primary" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
            <Link to="/catalog" className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-primary sm:hidden">{t("link")} <ArrowRight className="h-4 w-4" /></Link>
          </section>
        );
      case "featured":
        if (vis.allHidden) return null;
        return (
          <section className="border-y border-border bg-muted/30">
            <div className="container-page py-14 md:py-20">
              <div className="mb-8 flex items-end justify-between gap-6 md:mb-10">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-accent">{t("eyebrow")}</p>
                  <h2 className="font-display text-3xl text-foreground md:text-4xl">{t("title")}</h2>
                  <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground md:text-base">{t("body")}</p>
                </div>
                <Link to="/catalog" className="hidden items-center gap-2 text-sm font-bold text-primary hover:underline sm:flex">{t("link")} <ArrowRight className="h-4 w-4" /></Link>
              </div>
              {shownFeatured.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
                  <p className="text-muted-foreground">Featured products will appear here.</p>
                  <Button asChild variant="link" className="mt-2"><Link to="/catalog">Browse the catalog →</Link></Button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-4 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
                  {shownFeatured.map((p) => <ProductCard key={p.id} product={p} />)}
                </div>
              )}
              <Link to="/catalog" className="mt-7 inline-flex items-center gap-2 text-sm font-bold text-primary sm:hidden">{t("link")} <ArrowRight className="h-4 w-4" /></Link>
            </div>
          </section>
        );
      case "custom":
        return (
          <section className="container-page py-16 md:py-24">
            <div className="grid overflow-hidden rounded-[2rem] border border-border bg-card shadow-card-soft lg:grid-cols-2">
              <div className="flex flex-col justify-center p-8 sm:p-10 lg:p-14">
                <p className="text-xs font-bold uppercase tracking-[0.28em] text-accent">{t("eyebrow")}</p>
                <h2 className="mt-4 max-w-xl font-display text-3xl leading-tight text-foreground md:text-5xl">{t("title")}</h2>
                <p className="mt-5 max-w-xl whitespace-pre-line text-sm leading-7 text-muted-foreground md:text-base">{t("body")}</p>
                <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                  <Button size="lg" className="rounded-xl" onClick={() => openEnquiryForm()}><ClipboardList className="mr-2 h-5 w-5" /> {t("btn1")}</Button>
                  <Button asChild size="lg" variant="outline" className="rounded-xl"><a href="/catalog">{t("btn2")} <ArrowRight className="ml-2 h-4 w-4" /></a></Button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-px bg-border">
                {[1, 2, 3, 4].map((n) => <PremiumFeature key={n} number={`0${n}`} title={t(`f${n}_title`)} text={t(`f${n}_text`)} />)}
              </div>
            </div>
          </section>
        );
      case "interiors":
        return (
          <section id="interiors" className="border-y border-border bg-primary text-primary-foreground">
            <div className="container-page py-16 md:py-24">
              <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:items-end">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.28em] text-primary-foreground/60">{t("eyebrow")}</p>
                  <h2 className="mt-4 max-w-2xl font-display text-4xl leading-tight md:text-5xl">{t("title")}</h2>
                  <p className="mt-5 max-w-xl whitespace-pre-line text-sm leading-7 text-primary-foreground/72 md:text-base">{t("body")}</p>
                  <Button size="lg" variant="secondary" className="mt-8 rounded-xl" onClick={() => openEnquiryForm()}>{t("btn")} <ArrowRight className="ml-2 h-4 w-4" /></Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {[1, 2, 3, 4].map((n) => <InteriorStep key={n} number={`0${n}`} title={t(`s${n}_title`)} text={t(`s${n}_text`)} />)}
                </div>
              </div>
            </div>
          </section>
        );
      case "why":
        return (
          <section className="container-page py-16 md:py-24">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-xs font-bold uppercase tracking-[0.28em] text-accent">{t("eyebrow")}</p>
              <h2 className="mt-4 font-display text-3xl leading-tight text-foreground md:text-5xl">{t("title")}</h2>
              <p className="mx-auto mt-5 max-w-2xl whitespace-pre-line text-sm leading-7 text-muted-foreground md:text-base">{t("body")}</p>
            </div>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((n) => <WhyCard key={n} title={t(`c${n}_title`)} text={t(`c${n}_text`)} />)}
            </div>
          </section>
        );
      case "extra":
        return belowSections.length > 0 ? (
          <div className="container-page space-y-16 py-16 md:space-y-20 md:py-20">
            {belowSections.map((sec) => <DynamicSection key={sec.id} section={sec} />)}
          </div>
        ) : null;
      case "contact":
        return (
          <section id="contact" className="container-page pb-16 pt-4 md:pb-20">
            <div className="grid overflow-hidden rounded-[2rem] border border-border bg-card shadow-card-soft lg:grid-cols-[0.9fr_1.1fr]">
              <div className="bg-primary p-8 text-primary-foreground sm:p-10 lg:p-12">
                <p className="text-xs font-bold uppercase tracking-[0.28em] text-primary-foreground/65">{t("eyebrow")}</p>
                <h2 className="mt-4 font-display text-3xl leading-tight sm:text-4xl">{t("title")}</h2>
                <p className="mt-5 max-w-md whitespace-pre-line text-sm leading-7 text-primary-foreground/75">{t("body")}</p>
                <div className="mt-8 space-y-4">
                  <div className="flex items-start gap-3">
                    <MapPin className="mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                      <p className="text-sm font-bold">{t("place")}</p>
                      <p className="mt-1 text-xs text-primary-foreground/65">{t("place_sub")}</p>
                    </div>
                  </div>
                  {settings?.contact_phone && (
                    <a href={`tel:${settings.contact_phone.replace(/[^\d+]/g, "")}`} className="flex items-start gap-3 transition hover:opacity-80">
                      <Phone className="mt-0.5 h-5 w-5 shrink-0" />
                      <div>
                        <p className="text-sm font-bold">{settings.contact_phone}</p>
                        <p className="mt-1 text-xs text-primary-foreground/65">{t("phone_sub")}</p>
                      </div>
                    </a>
                  )}
                  <div className="flex flex-wrap gap-2 pt-2">
                    <a href={`https://wa.me/${settings?.whatsapp_number || "919947532233"}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-full bg-primary-foreground/10 px-4 text-sm font-semibold hover:bg-primary-foreground/20">WhatsApp</a>
                    <a href={settings?.instagram_url || "https://www.instagram.com/hitech_furniture_wayanad"} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-full bg-primary-foreground/10 px-4 text-sm font-semibold hover:bg-primary-foreground/20">Instagram DM</a>
                    <a href="https://m.me/634075729791776" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center rounded-full bg-primary-foreground/10 px-4 text-sm font-semibold hover:bg-primary-foreground/20">Facebook Message</a>
                    <button type="button" onClick={() => openEnquiryForm()} className="inline-flex min-h-11 items-center rounded-full bg-primary-foreground/10 px-4 text-sm font-semibold hover:bg-primary-foreground/20">Enquiry Form</button>
                  </div>
                </div>
              </div>
              <div className="flex flex-col justify-center p-8 sm:p-10 lg:p-12">
                <div className="inline-flex w-fit items-center gap-2 rounded-full bg-accent/10 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.18em] text-accent">
                  <Sparkles className="h-3.5 w-3.5" /> {t("badge")}
                </div>
                <h3 className="mt-5 max-w-xl font-display text-3xl leading-tight text-foreground md:text-4xl">{t("title2")}</h3>
                <p className="mt-4 max-w-xl whitespace-pre-line text-sm leading-7 text-muted-foreground md:text-base">{t("body2")}</p>
                <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                  <Button size="lg" className="rounded-xl" onClick={() => openEnquiryForm()}><ClipboardList className="mr-2 h-5 w-5" /> {t("btn1")}</Button>
                  <Button asChild size="lg" variant="outline" className="rounded-xl"><a href="/catalog">{t("btn2")} <ArrowRight className="ml-2 h-4 w-4" /></a></Button>
                </div>
                <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[1, 2, 3, 4].map((n) => <MiniTrust key={n} title={t(`m${n}_title`)} text={t(`m${n}_text`)} />)}
                </div>
              </div>
            </div>
          </section>
        );
      case "google_review":
        return settings?.show_google_review !== false ? <GoogleReviewCta reviewUrl={reviewUrl} eyebrow={t("eyebrow")} title={t("title")} body={t("body")} btn={t("btn")} /> : null;
      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Seo
        title="Hitech Furniture & Interiors — Custom Sofas, Beds & Wardrobes in Wayanad"
        description="14+ years of crafting custom furniture and interiors in Kalpetta, Wayanad. Browse our live catalog of sofas, beds, wardrobes and more — enquire on WhatsApp."
        jsonLd={{
          ...LOCAL_BUSINESS_JSONLD,
          telephone: settings?.contact_phone ?? LOCAL_BUSINESS_JSONLD.telephone,
        }}
      />
      <SiteHeader />
      {/* <main> lets the Theme tab's heading / text alignment and border width reach the home page too. */}
      <main>
      <SectionStyleWrap style={layout.styles?.hero}><LuxuryScrollHero layout={layout} slides={slides} settings={settings} /></SectionStyleWrap>
      <OffersStrip where="home" className="py-4" />

      {layout.order.filter((id) => !layout.hidden.includes(id)).map((id) => <SectionStyleWrap key={id} style={layout.styles?.[id]}>{renderBlock(id)}</SectionStyleWrap>)}
      </main>

      <Suspense fallback={null}>
        <SiteFooter />
        <WhatsAppFab />
      </Suspense>
    </div>
  );
};

export default Index;

const PremiumFeature = ({ number, title, text }: { number: string; title: string; text: string }) => (
  <div className="min-h-44 bg-background p-6 sm:p-8">
    <p className="text-[11px] font-bold tracking-[0.24em] text-accent">{number}</p>
    <h3 className="mt-5 font-display text-xl text-foreground">{title}</h3>
    <p className="mt-2 text-sm leading-6 text-muted-foreground">{text}</p>
  </div>
);

const InteriorStep = ({ number, title, text }: { number: string; title: string; text: string }) => (
  <div className="rounded-2xl border border-primary-foreground/15 bg-primary-foreground/[0.06] p-6 backdrop-blur-sm">
    <p className="text-xs font-bold tracking-[0.24em] text-accent">{number}</p>
    <h3 className="mt-4 font-display text-2xl">{title}</h3>
    <p className="mt-2 text-sm leading-6 text-primary-foreground/68">{text}</p>
  </div>
);

const WhyCard = ({ title, text }: { title: string; text: string }) => (
  <div className="rounded-2xl border border-border bg-card p-6 shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-product">
    <div className="mb-5 h-px w-10 bg-accent" />
    <h3 className="font-display text-xl text-foreground">{title}</h3>
    <p className="mt-3 text-sm leading-6 text-muted-foreground">{text}</p>
  </div>
);

const MiniTrust = ({ title, text }: { title: string; text: string }) => (
  <div className="rounded-xl border border-border bg-muted/25 p-3">
    <p className="text-xs font-bold text-foreground">{title}</p>
    <p className="mt-1 text-[10px] leading-4 text-muted-foreground">{text}</p>
  </div>
);

const GOOGLE_REVIEW_URL =
  "https://search.google.com/local/writereview?placeid=ChIJh4fFy6kMpjsR9mGrdWARwXo";

const GoogleReviewCta = ({ reviewUrl, eyebrow, title, body, btn }: { reviewUrl: string; eyebrow: string; title: string; body: string; btn: string }) => {
  const GOOGLE_REVIEW_URL = reviewUrl;
  const qrUrl =
    "https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=2&data=" +
    encodeURIComponent(GOOGLE_REVIEW_URL);
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_REVIEW_URL);
      setCopied(true);
      toast({ title: "Link copied", description: "Share it with friends & family." });
      setTimeout(() => setCopied(false), 2200);
    } catch {
      toast({ title: "Couldn't copy", description: "Please copy the link manually.", variant: "destructive" });
    }
  };

  return (
    <section className="container-page pb-16 md:pb-20">
      <div className="relative mx-auto max-w-3xl overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-card via-card to-amber-50/40 p-8 text-center shadow-card-soft md:p-12">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-amber-200/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 -left-16 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />

        <div className="relative">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-600 shadow-sm">
            <Star className="h-7 w-7 fill-current" />
          </div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-accent">{eyebrow}</p>
          <h2 className="font-display text-3xl text-foreground md:text-4xl">{title}</h2>
          <div className="mt-3 flex items-center justify-center gap-1 text-amber-500">
            {Array.from({ length: 5 }).map((_, i) => (
              <svg key={i} viewBox="0 0 24 24" className="h-6 w-6 fill-current drop-shadow-sm">
                <path d="M12 2l2.9 6.9L22 10l-5.5 4.8L18.2 22 12 18.3 5.8 22l1.7-7.2L2 10l7.1-1.1z" />
              </svg>
            ))}
          </div>
          <p className="mx-auto mt-4 max-w-md text-sm text-muted-foreground md:text-base">
            {body}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button asChild size="lg" className="group shadow-md">
              <a href={GOOGLE_REVIEW_URL} target="_blank" rel="noopener">
                {btn}
                <ArrowRight className="ml-1 h-4 w-4 transition-transform group-hover:translate-x-1" />
              </a>
            </Button>
            <Button size="lg" variant="outline" onClick={handleCopy}>
              {copied ? (
                <><Check className="h-4 w-4 text-emerald-600" />Link copied</>
              ) : (
                <><Copy className="h-4 w-4" />Copy review link</>
              )}
            </Button>
            <Button size="lg" variant="ghost" onClick={() => setShowQr((v) => !v)} aria-expanded={showQr}>
              <QrCode className="h-4 w-4" />
              {showQr ? "Hide QR code" : "Show QR code"}
            </Button>
          </div>

          {showQr && (
            <div className="mt-7 flex animate-fade-up flex-col items-center gap-2">
              <div className="rounded-2xl border border-border bg-background p-3 shadow-sm">
                <img
                  src={qrUrl}
                  alt="Scan to rate Hitech Furniture on Google"
                  loading="lazy"
                  decoding="async"
                  width={180}
                  height={180}
                  className="h-44 w-44"
                />
              </div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Scan with your phone camera</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

const DynamicSection = ({ section }: { section: HomepageSection }) => {
  const cls = presetClasses(section.style_preset);
  const align = alignClass(section.text_align);
  // A button shows as soon as it has a label; an empty link goes to the catalog.
  const ctaLink = section.cta_link?.trim() || "/catalog";
  const isHttp = /^(https?:|mailto:|tel:)/i.test(ctaLink);
  const cta = section.cta_label?.trim() ? (
    isHttp ? (
      <Button asChild size="lg" className="mt-6">
        <a href={ctaLink} target="_blank" rel="noopener">{section.cta_label}</a>
      </Button>
    ) : (
      <Button asChild size="lg" className="mt-6">
        <Link to={ctaLink}>{section.cta_label}</Link>
      </Button>
    )
  ) : null;

  // Cover photo and gallery both show: the cover goes first in the slideshow.
  const galleryUrls = Array.from(new Set([section.image_url?.trim() || "", ...(section.image_urls ?? "").split(/\r?\n/).map((s) => s.trim())].filter(Boolean)));
  const hasGallery = galleryUrls.length > 1;

  if (section.style_preset === "bold") {
    return (
      <section className={cn("hero-bg relative overflow-hidden rounded-3xl px-6 py-14 text-primary-foreground md:px-16 md:py-20", align)}>
        {section.eyebrow && <p className="mb-3 text-xs font-semibold uppercase tracking-[0.3em] text-accent">{section.eyebrow}</p>}
        {section.title && <h2 className="mx-auto max-w-2xl font-display text-3xl md:text-5xl">{section.title}</h2>}
        {section.body && <p className="mx-auto mt-4 max-w-xl whitespace-pre-line text-primary-foreground/80">{section.body}</p>}
        {cta && <div className={cn(section.text_align === "center" ? "flex justify-center" : "")}>{cta}</div>}
        {hasGallery ? (
          <div className="mx-auto mt-8 max-w-3xl"><SectionSlideshow images={galleryUrls} alt={section.title ?? ""} /></div>
        ) : galleryUrls[0] ? (
          <img src={galleryUrls[0]} alt={section.title ?? ""} loading="lazy" decoding="async"
            className="mx-auto mt-8 aspect-[16/9] w-full max-w-3xl rounded-2xl object-cover shadow-product" />
        ) : null}
      </section>
    );
  }

  if (galleryUrls.length) {
    return (
      <section className="grid items-center gap-10 md:grid-cols-2">
        <div className={align}>
          {section.eyebrow && <p className={cn("mb-3", cls.eyebrow)}>{section.eyebrow}</p>}
          {section.title && <h2 className={cls.title}>{section.title}</h2>}
          {section.body && <p className={cn("mt-4 whitespace-pre-line", cls.body)}>{section.body}</p>}
          {cta}
        </div>
        {hasGallery ? (
          <SectionSlideshow images={galleryUrls} alt={section.title ?? ""} />
        ) : (
          <div className="overflow-hidden rounded-3xl shadow-product">
            <img
              src={galleryUrls[0]}
              alt={section.title ?? ""}
              loading="lazy"
              decoding="async"
              className="aspect-[4/3] w-full object-cover"
            />
          </div>
        )}
      </section>
    );
  }

  return (
    <section className={cn("mx-auto max-w-3xl", align)}>
      {section.eyebrow && <p className={cn("mb-3", cls.eyebrow)}>{section.eyebrow}</p>}
      {section.title && <h2 className={cls.title}>{section.title}</h2>}
      {section.body && <p className={cn("mt-4 whitespace-pre-line", cls.body)}>{section.body}</p>}
      {cta && <div className={cn(section.text_align === "center" ? "flex justify-center" : "")}>{cta}</div>}
    </section>
  );
};