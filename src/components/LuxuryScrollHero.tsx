import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, ClipboardList, MapPin, ShieldCheck, Sparkles } from "lucide-react";
import livingRoomImage from "@/assets/living-room-hero.webp";
import livingRoomImageM from "@/assets/living-room-hero-m.webp";
import diningRoomImage from "@/assets/dining-room-hero.webp";
import diningRoomImageM from "@/assets/dining-room-hero-m.webp";
import kitchenImage from "@/assets/kitchen-hero.webp";
import kitchenImageM from "@/assets/kitchen-hero-m.webp";
import masterBedroomImage from "@/assets/master-bedroom-hero.webp";
import masterBedroomImageM from "@/assets/master-bedroom-hero-m.webp";
import balconyImage from "@/assets/balcony-hero.webp";
import balconyImageM from "@/assets/balcony-hero-m.webp";
import { openEnquiryForm } from "@/lib/enquiryForm";
import { blockImage, blockText, emptyHomeLayout, heroText, type HomeLayout } from "@/lib/homeLayout";
import type { HeroSlide, HomepageSettings } from "@/lib/homepage";

type Scene = {
  id: string;
  label: string;
  imageUrl: string;
  /** Admin Hero Slider extras (offers etc.) */
  headline?: string | null;
  subtitle?: string | null;
  ctaLabel?: string | null;
  ctaLink?: string | null;
  mobileUrl: string;
  alt: string;
};

const DEFAULT_SCENES: Scene[] = [
  {
    id: "living-room",
    label: "Living Room",
    imageUrl: livingRoomImage,
    mobileUrl: livingRoomImageM,
    alt: "Luxury living room interior with marble, walnut, chandelier and daylight flooding through tall glass windows",
  },
  {
    id: "dining-room",
    label: "Dining Room",
    imageUrl: diningRoomImage,
    mobileUrl: diningRoomImageM,
    alt: "Luxury dining room interior with sculptural lighting, walnut finishes and soft beige seating",
  },
  {
    id: "kitchen",
    label: "Kitchen",
    imageUrl: kitchenImage,
    mobileUrl: kitchenImageM,
    alt: "Premium kitchen with marble island, walnut cabinetry and warm daylight",
  },
  {
    id: "master-bedroom",
    label: "Master Bedroom",
    imageUrl: masterBedroomImage,
    mobileUrl: masterBedroomImageM,
    alt: "Luxury master bedroom with upholstered bed, marble wall and floor-to-ceiling tropical view",
  },
  {
    id: "balcony",
    label: "Balcony",
    imageUrl: balconyImage,
    mobileUrl: balconyImageM,
    alt: "Luxury balcony lounge with soft sectional seating, marble table and mountain view",
  },
];

const clamp = (n: number, min = 0, max = 1) => Math.min(Math.max(n, min), max);
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

/** The big sticky photo hero (always first on the home page). Text comes from the admin Page Layout. */
export const LuxuryScrollHero = ({ layout, slides, settings }: { layout?: HomeLayout; slides?: HeroSlide[]; settings?: HomepageSettings | null } = {}) => {
  const L = layout ?? emptyHomeLayout();
  const h = heroText(L);
  const rt = blockText(L, "rooms");
  // Photos come from admin: Hero Slider slides first, then any "Main Images"
  // uploads after them. With no visible slides, the built-in photos show with
  // the Main Images uploads replacing the first three.
  const SCENES = useMemo<Scene[]>(() => {
    const live = (slides ?? []).filter((s) => s.is_visible && s.image_url);
    const over = [settings?.hero_arch_image_url, settings?.hero_glass_door_image_url, settings?.hero_interior_image_url];
    if (live.length) {
      const extra: Scene[] = over
        .map((url, i) => (url ? { id: `main-image-${i + 1}`, label: "", imageUrl: url, mobileUrl: url, alt: "Hitech Furniture and Interiors" } : null))
        .filter((x): x is Scene => !!x);
      return [...live.map((s, i) => ({
        id: s.id,
        label: s.headline || DEFAULT_SCENES[i % DEFAULT_SCENES.length].label,
        imageUrl: s.image_url,
        mobileUrl: s.image_url,
        alt: s.headline || "Hitech Furniture and Interiors",
        headline: s.headline,
        subtitle: s.subheadline,
        ctaLabel: s.cta_label,
        ctaLink: s.cta_link,
      })), ...extra];
    }
    return DEFAULT_SCENES.map((sc, i) => (over[i] ? { ...sc, imageUrl: over[i]!, mobileUrl: over[i]! } : sc));
  }, [slides, settings]);
  const fromSlides = !!(slides ?? []).some((s) => s.is_visible && s.image_url);
  const sceneLabel = (i: number) => (fromSlides ? SCENES[i]?.label : rt(`r${i + 1}`) || SCENES[i]?.label);
  const sectionRef = useRef<HTMLElement | null>(null);
  const [progress, setProgress] = useState(0);
  const progressRef = useRef(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduceMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    let raf = 0;
    const update = () => {
      raf = 0;
      const rect = el.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const total = Math.max(el.offsetHeight - viewportHeight, 1);
      const next = clamp(-rect.top / total);
      if (Math.abs(next - progressRef.current) > 0.005) {
        progressRef.current = next;
        setProgress(next);
      }
    };

    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const sceneMetrics = useMemo(() => {
    const count = SCENES.length;
    return SCENES.map((scene, index) => {
      const start = index / count;
      const end = (index + 1) / count;
      const local = clamp((progress - start) / (end - start));
      const reveal = reduceMotion ? local : ease(local);
      const fadeIn = clamp(local / 0.32);
      const fadeOut = 1 - clamp((local - 0.72) / 0.28);
      const opacity = clamp(fadeIn * fadeOut);
      const active = progress >= start && progress < end;
      return {
        ...scene,
        index,
        active,
        local,
        reveal,
        opacity: index === 0 && progress < start + 0.02 ? 1 : opacity,
      };
    });
  }, [progress, reduceMotion, SCENES]);

  const activeIndex = Math.min(Math.floor(progress * SCENES.length), SCENES.length - 1);
  const introFade = clamp(1 - progress * 1.45);

  // Text on the big photo. Every admin box shows on the site; when several
  // boxes fill the same spot, the most specific one wins:
  //   1. Hero Slider → this slide's Headline / Subheadline / Button
  //   2. Page Layout → "Big photo section (top)"
  //   3. Main Images → overlay text boxes
  //   4. built-in default
  const trim = (v?: string | null) => (v ?? "").trim();
  const override = (k: string) => trim(L.text[`hero.${k}`]);
  const active = fromSlides ? SCENES[activeIndex] : undefined;
  const settingsTitle = [trim(settings?.hero_headline_line1), trim(settings?.hero_headline_line2)].filter(Boolean).join(" ");
  const heroBadge = override("badge") || trim(settings?.hero_brand_text) || h("badge");
  const heroTitle = trim(active?.headline) || override("title") || settingsTitle || h("title");
  const heroBody = trim(active?.subtitle) || h("body");
  const heroBtnLabel = trim(active?.ctaLabel) || h("btn1");
  const heroBtnLink = trim(active?.ctaLink) || "/catalog";
  const heroBtnExternal = /^https?:\/\//i.test(heroBtnLink);
  const scrollHint = trim(settings?.hero_scroll_hint) || "Scroll to explore";
  const captionEyebrow = trim(settings?.hero_caption_eyebrow);
  const captionTitle = trim(settings?.hero_caption_title);
  const showText = settings?.show_hero_text !== false;

  if (settings && settings.show_hero_window === false) return null;

  return (
    <>
      <section
        ref={sectionRef}
        className="relative"
        style={{ height: reduceMotion ? "100vh" : `${SCENES.length * 80}vh` }}
        aria-label="Hitech Furniture and Interiors visual journey"
      >
        <div className="sticky top-0 h-screen overflow-hidden bg-[#1c1009]">
          <div className="absolute inset-0">
            {sceneMetrics.map((scene) => {
              const depthShift = reduceMotion ? 0 : (scene.index - activeIndex) * 24 - scene.reveal * 18;
              const slowZoom = reduceMotion ? 1 : 1.04 + scene.reveal * 0.07;
              const parallaxY = reduceMotion ? 0 : 4 - scene.reveal * 16;
              const shouldRenderImage = reduceMotion || Math.abs(scene.index - activeIndex) <= 1;

              return (
                <div
                  key={scene.id}
                  className="absolute inset-0"
                  style={{
                    opacity: scene.index === activeIndex ? Math.max(scene.opacity, 0.82) : scene.opacity,
                    transform: `translate3d(0, ${depthShift}px, 0)`,
                    transition: reduceMotion ? "opacity 280ms ease" : undefined,
                    willChange: scene.index === activeIndex ? "opacity, transform" : undefined,
                  }}
                  aria-hidden={!scene.active}
                >
                  {shouldRenderImage && (
                    <img
                      src={scene.imageUrl}
                      srcSet={`${scene.mobileUrl} 900w, ${scene.imageUrl} 1600w`}
                      sizes="100vw"
                      alt={scene.alt}
                      className="absolute inset-0 h-full w-full object-cover"
                      loading={scene.index === 0 ? "eager" : "lazy"}
                      decoding="async"
                      {...({ fetchpriority: scene.index === 0 ? "high" : "low" } as Record<string, string>)}
                      style={{
                        transform: `scale(${slowZoom}) translate3d(0, ${parallaxY}px, 0)`,
                        transformOrigin: "center center",
                        willChange: scene.index === activeIndex ? "transform" : undefined,
                      }}
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/40 to-black/10" />
                  <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/70" />
                </div>
              );
            })}
          </div>

          {/* Fixed shade behind the text: stays put while photos change, so bright photos never wash the text out. */}
          <div aria-hidden className="pointer-events-none absolute inset-0 z-[5] bg-gradient-to-b from-black/55 via-black/35 to-black/45 md:bg-gradient-to-r md:from-black/60 md:via-black/25 md:to-transparent" />

          <div className="absolute inset-0 z-10 flex flex-col justify-between px-5 pb-10 pt-24 sm:px-8 md:px-12 md:pt-28 lg:px-20">
            <div className={showText ? "max-w-4xl" : "invisible max-w-4xl"} aria-hidden={!showText}>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-black/40 px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.28em] text-white backdrop-blur-md sm:text-xs">
                <Sparkles className="h-3.5 w-3.5" />
                {heroBadge}
              </div>

              <h1 className="mt-5 max-w-4xl font-display text-4xl leading-[1.02] text-white [text-shadow:0_3px_18px_rgba(0,0,0,0.65)] sm:text-5xl md:text-6xl lg:text-7xl">
                {heroTitle}
              </h1>

              <div className="mt-5 flex flex-wrap gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-white sm:text-xs">
                {["chip1", "chip2", "chip3"].map((k) => h(k)).filter(Boolean).map((c) => (
                  <span key={c} className="rounded-full border border-white/25 bg-black/35 px-3 py-1.5 backdrop-blur-sm">{c}</span>
                ))}
              </div>

              <p className="mt-4 max-w-2xl text-sm font-medium leading-relaxed text-white [text-shadow:0_2px_12px_rgba(0,0,0,0.75)] sm:text-base md:text-lg">
                {heroBody}
              </p>

              <div className="pointer-events-auto mt-7 flex flex-col gap-3 sm:flex-row">
                <a
                  href={heroBtnLink}
                  {...(heroBtnExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-bold text-slate-900 shadow-xl transition hover:-translate-y-0.5 hover:bg-slate-100"
                >
                  {heroBtnLabel}
                  <ArrowRight className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={() => openEnquiryForm()}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/50 bg-black/35 px-6 py-3 text-sm font-bold text-white shadow-lg backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-black/50"
                >
                  <ClipboardList className="h-4 w-4" />
                  {h("btn2")}
                </button>
              </div>
            </div>

            <div className="flex items-end justify-between gap-6">
              {/* "Explore <room>" label removed on request — keeps the hero clean.
                  The Main Images caption shows here only when it is filled in. */}
              {showText && (captionEyebrow || captionTitle) ? (
                <div className="max-w-sm text-white [text-shadow:0_2px_12px_rgba(0,0,0,0.75)]">
                  {captionEyebrow && <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-white/80 sm:text-xs">{captionEyebrow}</p>}
                  {captionTitle && <p className="mt-1 font-display text-xl leading-tight sm:text-2xl">{captionTitle}</p>}
                </div>
              ) : <div />}

              <div className="hidden items-center gap-3 md:flex">
                <div className="flex gap-2">
                  {SCENES.map((scene, index) => (
                    <span
                      key={scene.id}
                      className="h-1.5 rounded-full bg-white/30 transition-all duration-500"
                      style={{ width: index === activeIndex ? 44 : 16 }}
                      aria-hidden
                    >
                      <span
                        className="block h-full rounded-full bg-white"
                        style={{
                          width: index === activeIndex ? `${Math.max(sceneMetrics[index]?.local ?? 0, 0.1) * 100}%` : "0%",
                        }}
                      />
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {!reduceMotion && (
            <div
              className="pointer-events-none absolute bottom-9 left-1/2 z-20 hidden -translate-x-1/2 flex-col items-center gap-1.5 text-white/80 sm:flex"
              style={{ opacity: introFade }}
            >
              <span className="text-[9px] font-medium uppercase tracking-[0.35em]">{scrollHint}</span>
              <ChevronDown className="h-4 w-4 animate-bounce" aria-hidden />
            </div>
          )}
        </div>
      </section>

    </>
  );
};

type TrustItemProps = {
  icon: typeof ShieldCheck;
  title: string;
  subtitle: string;
};

const TrustItem = ({ icon: Icon, title, subtitle }: TrustItemProps) => (
  <div className="flex items-center gap-3 px-2 py-3 sm:justify-center sm:px-4">
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
      <Icon className="h-4 w-4" />
    </div>
    <div>
      <p className="text-sm font-bold text-foreground">{title}</p>
      <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground sm:text-xs">{subtitle}</p>
    </div>
  </div>
);

export const TrustStrip = ({ layout }: { layout: HomeLayout }) => {
  const L = layout;
  const t = blockText(L, "trust");
  void L;
  return (
      <section className="border-b border-border bg-card" aria-label="Why choose Hitech">
        <div className="container-page grid grid-cols-2 gap-px py-3 sm:grid-cols-4 sm:py-4">
          <TrustItem icon={ShieldCheck} title={t("i1_title")} subtitle={t("i1_text")} />
          <TrustItem icon={Sparkles} title={t("i2_title")} subtitle={t("i2_text")} />
          <TrustItem icon={MapPin} title={t("i3_title")} subtitle={t("i3_text")} />
          <TrustItem icon={ClipboardList} title={t("i4_title")} subtitle={t("i4_text")} />
        </div>
      </section>
  );
};

export const ShopByRoom = ({ layout }: { layout: HomeLayout }) => {
  const L = layout;
  const t = blockText(L, "rooms");
  void L;
  return (
      <section className="container-page py-14 md:py-20" aria-labelledby="shop-by-room-title">
        <div className="mb-8 flex items-end justify-between gap-5 md:mb-10">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-accent">{t("eyebrow")}</p>
            <h2 id="shop-by-room-title" className="font-display text-3xl text-foreground md:text-4xl">{t("title")}</h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground md:text-base">
              {t("body")}
            </p>
          </div>
          <Link to="/catalog" className="hidden items-center gap-2 text-sm font-semibold text-primary hover:underline sm:flex">
            {t("link")} <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-5 md:gap-4">
          {DEFAULT_SCENES.map((scene, i) => (
            <Link
              key={scene.id}
              to="/catalog"
              className="group relative min-h-[190px] overflow-hidden rounded-2xl bg-muted sm:min-h-[240px] md:min-h-[300px]"
            >
              <img
                src={blockImage(L, "rooms", `r${i + 1}`, scene.imageUrl)}
                alt={scene.alt}
                loading="lazy"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-4 text-white">
                <p className="font-display text-lg font-semibold md:text-xl">{t(`r${i + 1}`) || scene.label}</p>
                <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-white/80">
                  Explore <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
  );
};

export const InteriorIntro = ({ layout }: { layout: HomeLayout }) => {
  const L = layout;
  const t = blockText(L, "interior_intro");
  void L;
  return (
      <section id="interiors" className="container-page pb-14 md:pb-20">
        <div className="grid overflow-hidden rounded-3xl border border-border bg-card shadow-card-soft lg:grid-cols-[1.05fr_0.95fr]">
          <div className="order-2 flex flex-col justify-center p-7 sm:p-10 lg:order-1 lg:p-14">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.25em] text-accent">{t("eyebrow")}</p>
            <h2 className="font-display text-3xl leading-tight text-foreground md:text-4xl">{t("title")}</h2>
            <p className="mt-5 max-w-xl text-sm leading-relaxed text-muted-foreground md:text-base">
              {t("body")}
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => openEnquiryForm()}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground transition hover:opacity-90"
              >
                {t("btn1")}
                <ArrowRight className="h-4 w-4" />
              </button>
              <Link
                to="/about"
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-muted"
              >
                {t("btn2")}
              </Link>
            </div>
          </div>

          <div className="order-1 grid min-h-[320px] grid-cols-2 lg:order-2 lg:min-h-[470px]">
            <img src={blockImage(L, "interior_intro", "a", kitchenImage)} alt="Hitech kitchen interior inspiration" loading="lazy" decoding="async" className="h-full w-full object-cover" />
            <div className="grid grid-rows-2">
              <img src={blockImage(L, "interior_intro", "b", masterBedroomImage)} alt="Hitech bedroom interior inspiration" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              <img src={blockImage(L, "interior_intro", "c", livingRoomImage)} alt="Hitech living room interior inspiration" loading="lazy" decoding="async" className="h-full w-full object-cover" />
            </div>
          </div>
        </div>
      </section>
  );
};
