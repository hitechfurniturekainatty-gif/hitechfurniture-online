import { Fragment } from "react";
import { Document, Page, Text, View, StyleSheet, Image, pdf } from "@react-pdf/renderer";
import logo from "@/assets/hitech-logo.jpeg";
import { CONTACT_LINE } from "./brand";

/**
 * Multi-product catalog brochure. Lazy-loaded from the Catalog page so the
 * heavy @react-pdf/renderer chunk never blocks first paint.
 */

const formatINR = (n: number | null | undefined) => {
  if (n == null) return "-";
  return `Rs ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(Math.round(n))}`;
};

const s = StyleSheet.create({
  page: { padding: 28, fontFamily: "Helvetica", color: "#292522", backgroundColor: "#FBF8F2" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottom: "1pt solid #5E2D05", paddingBottom: 10, marginBottom: 14 },
  logo: { width: 90, height: 40, objectFit: "contain" },
  brandLine: { fontSize: 9, color: "#5E2D05", letterSpacing: 1, textTransform: "uppercase" },
  coverWrap: { alignItems: "center", justifyContent: "center", height: 700 },
  coverTitle: { fontSize: 36, color: "#5E2D05", fontWeight: 700, textAlign: "center", marginBottom: 8 },
  coverSub: { fontSize: 13, color: "#493A2E", textAlign: "center", marginBottom: 24 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -6 },
  card: { width: "50%", height: 218, padding: 5 },
  cardInner: { border: "1pt solid #E5DFD2", borderRadius: 6, padding: 8, backgroundColor: "#FFFFFF", height: 208, overflow: "hidden" },
  img: { width: "100%", height: 119, objectFit: "contain", marginBottom: 5 },
  name: { fontSize: 11, fontWeight: 700, color: "#5E2D05", marginBottom: 2 },
  code: { fontSize: 8, color: "#655B52", letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 4 },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  price: { fontSize: 12, fontWeight: 700, color: "#5E2D05" },
  mrp: { fontSize: 8, color: "#655B52", textDecoration: "line-through" },
  meta: { fontSize: 8, color: "#493A2E", marginTop: 3 },
  footer: { position: "absolute", bottom: 16, left: 28, right: 28, textAlign: "center", fontSize: 8, color: "#655B52", borderTop: "1pt solid #5E2D05", paddingTop: 6 },
  pageLabel: { position: "absolute", bottom: 16, right: 28, fontSize: 8, color: "#655B52" },
});

export type CatalogPdfItem = {
  product_name: string;
  product_code: string;
  mrp: number;
  offer_price: number | null;
  material: string | null;
  dimensions: string | null;
  cover_image: string | null;
  stock_quantity?: number;
  stock_status?: "in_stock" | "out_of_stock";
  location_label?: string;
};

const PER_PAGE = 6; // 2 cols x 3 rows

const CatalogDoc = ({ items, title, subtitle }: { items: CatalogPdfItem[]; title: string; subtitle: string }) => {
  const pages: CatalogPdfItem[][] = [];
  for (let i = 0; i < items.length; i += PER_PAGE) pages.push(items.slice(i, i + PER_PAGE));

  return (
    <Document>
      {/* Cover */}
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <Image src={logo} style={s.logo} />
          <Text style={s.brandLine}>Furniture & Interiors</Text>
        </View>
        <View style={s.coverWrap}>
          <Text style={s.coverTitle}>{title}</Text>
          <Text style={s.coverSub}>{subtitle}</Text>
          <Text style={{ fontSize: 11, color: "#655B52" }}>{items.length} pieces in this catalog</Text>
        </View>
        <Text style={s.footer}>{CONTACT_LINE}</Text>
      </Page>

      {/* Product pages */}
      {pages.map((chunk, pi) => (
        <Page key={pi} size="A4" style={s.page}>
          <View style={s.header}>
            <Image src={logo} style={s.logo} />
            <Text style={s.brandLine}>{title}</Text>
          </View>
          <View style={s.grid}>
            {chunk.map((p, i) => {
              const onOffer = p.offer_price != null && p.offer_price < p.mrp;
              return (
                <View key={i} style={s.card} wrap={false}>
                  <View style={s.cardInner}>
                    {p.cover_image && <Image src={p.cover_image} style={s.img} />}
                    <Text style={s.name}>{p.product_name.slice(0, 72)}</Text>
                    <Text style={s.code}>Code · {p.product_code}</Text>
                    <View style={s.priceRow}>
                      <Text style={s.price}>{formatINR(onOffer ? p.offer_price : p.mrp)}</Text>
                      {onOffer && <Text style={s.mrp}>{formatINR(p.mrp)}</Text>}
                    </View>
                    {p.material && <Text style={s.meta}>Material: {p.material.slice(0, 46)}</Text>}
                    {p.dimensions && <Text style={s.meta}>Size: {p.dimensions.slice(0, 40)}</Text>}
                    {p.location_label && <Text style={s.meta}>Location: {p.location_label.slice(0, 65)}</Text>}
                    {p.stock_quantity != null && <Text style={s.meta}>Stock here: {p.stock_quantity} {p.stock_status === "out_of_stock" ? "(out of stock)" : ""}</Text>}
                  </View>
                </View>
              );
            })}
          </View>
          <Text style={s.footer}>{CONTACT_LINE}</Text>
          <Text style={s.pageLabel}>Page {pi + 1} / {pages.length}</Text>
        </Page>
      ))}
    </Document>
  );
};

export async function generateCatalogPdf(items: CatalogPdfItem[], title: string, subtitle: string): Promise<Blob> {
  // React PDF cannot reliably embed remote product image URLs directly.
  // Fetch and normalize each distinct image before rendering; never silently
  // export a catalog with missing photos when the source has an image URL.
  const uniqueUrls = [...new Set(items.map(item => item.cover_image).filter((url): url is string => !!url))];
  const images = new Map<string, string>();
  const failed: string[] = [];
  for (let i = 0; i < uniqueUrls.length; i += 6) {
    await Promise.all(uniqueUrls.slice(i, i + 6).map(async url => {
      const dataUrl = await urlToDataUrl(url);
      if (dataUrl && dataUrl.startsWith("data:image/")) images.set(url, dataUrl);
      else failed.push(url);
    }));
  }
  if (failed.length) {
    const codes = items.filter(item => item.cover_image && failed.includes(item.cover_image))
      .map(item => item.product_code).slice(0, 8).join(", ");
    throw new Error(`Could not load ${failed.length} product photo(s) for PDF (${codes}). Check image access or re-upload these photos, then retry.`);
  }
  const ready = items.map(item => ({
    ...item,
    cover_image: item.cover_image ? images.get(item.cover_image) ?? null : null,
  }));
  const doc = <CatalogDoc items={ready} title={title} subtitle={subtitle} />;
  return await pdf(doc).toBlob();
}

/* ---------- Section-wise (category grouped) catalog ---------- */

export type CatalogPdfSection = {
  name: string;
  items: CatalogPdfItem[];
};

const sectionStyles = StyleSheet.create({
  sectionHeader: {
    fontSize: 16,
    fontWeight: 700,
    color: "#5E2D05",
    backgroundColor: "#EFE7D4",
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginBottom: 10,
    borderLeft: "3pt solid #F4A227",
  },
  sectionMeta: { fontSize: 9, color: "#655B52", marginBottom: 8 },
});

const SectionedCatalogDoc = ({
  sections,
  title,
  subtitle,
}: {
  sections: CatalogPdfSection[];
  title: string;
  subtitle: string;
}) => {
  const totalItems = sections.reduce((sum, s) => sum + s.items.length, 0);
  return (
    <Document>
      {/* Cover */}
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <Image src={logo} style={s.logo} />
          <Text style={s.brandLine}>Furniture & Interiors</Text>
        </View>
        <View style={s.coverWrap}>
          <Text style={s.coverTitle}>{title}</Text>
          <Text style={s.coverSub}>{subtitle}</Text>
          <Text style={{ fontSize: 11, color: "#655B52" }}>
            {sections.length} sections · {totalItems} pieces
          </Text>
        </View>
        <Text style={s.footer}>{CONTACT_LINE}</Text>
      </Page>

      {sections.map((section, si) => {
        const pages: CatalogPdfItem[][] = [];
        for (let i = 0; i < section.items.length; i += PER_PAGE) {
          pages.push(section.items.slice(i, i + PER_PAGE));
        }
        if (pages.length === 0) pages.push([]);
        return pages.map((chunk, pi) => (
          <Page key={`${si}-${pi}`} size="A4" style={s.page}>
            <View style={s.header}>
              <Image src={logo} style={s.logo} />
              <Text style={s.brandLine}>{title}</Text>
            </View>
            {pi === 0 && (
              <>
                <Text style={sectionStyles.sectionHeader}>{section.name}</Text>
                <Text style={sectionStyles.sectionMeta}>{section.items.length} item{section.items.length === 1 ? "" : "s"}</Text>
              </>
            )}
            {chunk.length === 0 ? (
              <Text style={{ fontSize: 10, color: "#655B52", marginTop: 20 }}>No items in this section.</Text>
            ) : (
              <View style={s.grid}>
                {chunk.map((p, i) => {
                  const onOffer = p.offer_price != null && p.offer_price < p.mrp;
                  return (
                    <View key={i} style={s.card} wrap={false}>
                      <View style={s.cardInner}>
                        {p.cover_image && <Image src={p.cover_image} style={s.img} />}
                        <Text style={s.name}>{p.product_name}</Text>
                        <Text style={s.code}>Code · {p.product_code}</Text>
                        <View style={s.priceRow}>
                          <Text style={s.price}>{formatINR(onOffer ? p.offer_price : p.mrp)}</Text>
                          {onOffer && <Text style={s.mrp}>{formatINR(p.mrp)}</Text>}
                        </View>
                        {p.material && <Text style={s.meta}>Material: {p.material}</Text>}
                        {p.dimensions && <Text style={s.meta}>Size: {p.dimensions}</Text>}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
            <Text style={s.footer}>{CONTACT_LINE}</Text>
            <Text style={s.pageLabel}>{section.name} · {pi + 1} / {pages.length}</Text>
          </Page>
        ));
      })}
    </Document>
  );
};

export async function generateSectionedCatalogPdf(
  sections: CatalogPdfSection[],
  title: string,
  subtitle: string,
): Promise<Blob> {
  const doc = <SectionedCatalogDoc sections={sections} title={title} subtitle={subtitle} />;
  return await pdf(doc).toBlob();
}

/* ============================================================
 * Structured catalog (Main category → Sub-category → Products)
 * Premium cover, banner pages, 2x2 product grid (4/page).
 * ============================================================ */

export type StructuredSubSection = {
  sub_name: string;
  sub_banner: string | null;
  items: CatalogPdfItem[];
};

export type StructuredMainSection = {
  main_name: string;
  main_banner: string | null;
  subs: StructuredSubSection[];
};

export type StructuredCatalogCover = {
  title: string;
  brand_name: string;
  tagline: string | null;
  about: string | null;
  contact_lines: string[]; // e.g. ["+91 …", "hello@…", "Wayanad, Kerala"]
};

/** Output Books photos (books.hitechfurniture.online) have no CORS, so a browser cannot read them.
 *  The existing logged-in `image-proxy` function fetches them for us (same one the quotation PDF uses). */
async function fetchViaStaffProxy(url: string): Promise<Blob | null> {
  try {
    const { supabase } = await import("@/integrations/supabase/client");
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) return null;
    const r = await fetch("https://ejxautrxbcemrncpzjyg.supabase.co/functions/v1/image-proxy", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    if (!r.ok) return null;
    const b = await r.blob();
    return b.size > 0 && b.type.startsWith("image/") ? b : null;
  } catch {
    return null;
  }
}

/**
 * Pre-fetch a remote image URL and convert it to a data URL so
 * @react-pdf/renderer can embed it reliably (avoids CORS / async hiccups
 * where network images silently fail to render).
 */
async function urlToDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  try {
    const absoluteUrl =
      typeof window !== "undefined" && url.startsWith("/")
        ? new URL(url, window.location.origin).toString()
        : url;
    let blob: Blob | null = null;
    try {
      const res = await fetch(absoluteUrl, { mode: "cors", credentials: "omit", cache: "force-cache" });
      if (res.ok) blob = await res.blob();
    } catch {
      /* Output Books photos send no CORS headers — use the logged-in server-side photo fetch below */
    }
    if (!blob) blob = await fetchViaStaffProxy(absoluteUrl);
    if (!blob) return null;
    if (typeof document === "undefined") {
      return await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result as string);
        fr.onerror = () => reject(fr.error);
        fr.readAsDataURL(blob);
      });
    }

    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = document.createElement("img");
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Image decode failed"));
        el.src = objectUrl;
      });
      const maxEdge = 1200;
      const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.84);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

/**
 * Walk the structured tree and resolve every image_url → data URL in
 * parallel (de-duplicated). Returns a new tree with the resolved URLs.
 */
export async function resolveCatalogImages(
  sections: StructuredMainSection[],
): Promise<StructuredMainSection[]> {
  const urls = new Set<string>();
  for (const m of sections) {
    if (m.main_banner) urls.add(m.main_banner);
    for (const s of m.subs) {
      if (s.sub_banner) urls.add(s.sub_banner);
      for (const it of s.items) if (it.cover_image) urls.add(it.cover_image);
    }
  }
  const urlList = Array.from(urls);
  const resolvedEntries: [string, string | null][] = [];
  const batchSize = 8;
  for (let i = 0; i < urlList.length; i += batchSize) {
    const batch = await Promise.all(
      urlList.slice(i, i + batchSize).map(async (u) => [u, await urlToDataUrl(u)] as [string, string | null]),
    );
    resolvedEntries.push(...batch);
  }
  const map = new Map(resolvedEntries);
  const swap = (u: string | null) => (u ? map.get(u) ?? u : null);
  return sections.map((m) => ({
    ...m,
    main_banner: swap(m.main_banner),
    subs: m.subs.map((s) => ({
      ...s,
      sub_banner: swap(s.sub_banner),
      items: s.items.map((it) => ({ ...it, cover_image: swap(it.cover_image) })),
    })),
  }));
}

const cs = StyleSheet.create({
  page: { padding: 28, paddingBottom: 44, fontFamily: "Helvetica", color: "#292522", backgroundColor: "#FBF8F2" },
  // Cover
  coverPage: { padding: 0, fontFamily: "Helvetica", color: "#292522", backgroundColor: "#FBF8F2" },
  coverBand: { backgroundColor: "#5E2D05", height: 140, paddingHorizontal: 36, paddingTop: 36, flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  coverLogo: { width: 110, height: 50, objectFit: "contain", backgroundColor: "#FBF8F2", padding: 4, borderRadius: 4 },
  coverBandRight: { fontSize: 9, color: "#EFE7D4", letterSpacing: 2, textTransform: "uppercase", marginTop: 14 },
  coverBody: { paddingHorizontal: 48, paddingTop: 56 },
  coverEyebrow: { fontSize: 10, color: "#F4A227", letterSpacing: 4, textTransform: "uppercase", marginBottom: 14 },
  coverTitle: { fontSize: 40, color: "#5E2D05", fontWeight: 700, marginBottom: 10, lineHeight: 1.15 },
  coverBrand: { fontSize: 16, color: "#493A2E", marginBottom: 6 },
  coverTagline: { fontSize: 11, color: "#655B52", fontStyle: "italic", marginBottom: 32 },
  coverDivider: { height: 1, backgroundColor: "#5E2D05", opacity: 0.25, marginVertical: 16, width: 80 },
  coverAboutLabel: { fontSize: 9, color: "#5E2D05", letterSpacing: 3, textTransform: "uppercase", marginBottom: 8 },
  coverAbout: { fontSize: 11, color: "#493A2E", lineHeight: 1.55, marginBottom: 36 },
  coverContactBlock: { borderTop: "1pt solid #5E2D05", paddingTop: 14, marginTop: 18 },
  coverContactLabel: { fontSize: 9, color: "#5E2D05", letterSpacing: 3, textTransform: "uppercase", marginBottom: 6 },
  coverContactLine: { fontSize: 10, color: "#493A2E", marginBottom: 2 },
  coverFooterBar: { position: "absolute", bottom: 0, left: 0, right: 0, height: 24, backgroundColor: "#F4A227" },

  // Page chrome
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottom: "1pt solid #5E2D05", paddingBottom: 8, marginBottom: 14 },
  headerLogo: { width: 70, height: 28, objectFit: "contain" },
  headerCrumb: { fontSize: 9, color: "#5E2D05", letterSpacing: 1.5, textTransform: "uppercase" },
  footer: { position: "absolute", bottom: 16, left: 28, right: 28, flexDirection: "row", justifyContent: "space-between", borderTop: "1pt solid #5E2D05", paddingTop: 6 },
  footerText: { fontSize: 8, color: "#655B52" },

  // Main category banner page
  mainBannerWrap: { marginTop: 30, alignItems: "center" },
  mainBannerImg: { width: "100%", height: 320, objectFit: "cover", borderRadius: 6 },
  mainBannerPlaceholder: { width: "100%", height: 320, backgroundColor: "#EFE7D4", borderRadius: 6, alignItems: "center", justifyContent: "center" },
  mainBannerEyebrow: { fontSize: 10, color: "#F4A227", letterSpacing: 4, textTransform: "uppercase", marginTop: 28, marginBottom: 8, textAlign: "center" },
  mainBannerTitle: { fontSize: 30, color: "#5E2D05", fontWeight: 700, textAlign: "center", marginBottom: 6 },
  mainBannerMeta: { fontSize: 10, color: "#655B52", textAlign: "center" },

  // Sub-category header
  subWrap: { marginBottom: 12 },
  subBannerImg: { width: "100%", height: 64, objectFit: "cover", borderRadius: 4, marginBottom: 8 },
  subHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#EFE7D4", borderLeft: "3pt solid #F4A227", paddingVertical: 6, paddingHorizontal: 10, marginBottom: 10 },
  subTitle: { fontSize: 14, fontWeight: 700, color: "#5E2D05" },
  subMeta: { fontSize: 9, color: "#655B52" },

  // 10-product grid: 2 columns x 5 rows per product page (horizontal cards)
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -3 },
  card: { width: "50%", padding: 3 },
  cardInner: {
    flexDirection: "row",
    border: "1pt solid #E5DFD2",
    borderRadius: 5,
    backgroundColor: "#FFFFFF",
    height: 96,
    overflow: "hidden",
    padding: 0,
  },
  imgBox: {
    width: 96,
    height: "100%",
    backgroundColor: "#F4F1EA",
    alignItems: "center",
    justifyContent: "center",
  },
  img: { width: "100%", height: "100%", objectFit: "cover" },
  imgPlaceholder: { fontSize: 7, color: "#A8B1B3" },
  details: { flex: 1, paddingVertical: 6, paddingHorizontal: 8, justifyContent: "center" },
  name: { fontSize: 8.5, fontWeight: 700, color: "#5E2D05", marginBottom: 1, lineHeight: 1.15 },
  code: { fontSize: 6.5, color: "#655B52", letterSpacing: 0.4, textTransform: "uppercase", marginBottom: 2 },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  price: { fontSize: 8.5, fontWeight: 700, color: "#5E2D05" },
  mrp: { fontSize: 6.5, color: "#655B52", textDecoration: "line-through" },
  meta: { fontSize: 6.5, color: "#493A2E", marginTop: 1.5 },
});

const PER_GRID = 10; // 2 x 5

const PageChrome = ({ crumb, footerLine }: { crumb: string; footerLine: string }) => (
  <>
    <View style={cs.header} fixed>
      <Image src={logo} style={cs.headerLogo} />
      <Text style={cs.headerCrumb}>{crumb}</Text>
    </View>
    <View style={cs.footer} fixed>
      <Text style={cs.footerText}>{footerLine}</Text>
      <Text
        style={cs.footerText}
        render={({ pageNumber, totalPages }) => `Page ${pageNumber} / ${totalPages}`}
      />
    </View>
  </>
);

const ProductCard = ({ p }: { p: CatalogPdfItem }) => {
  const onOffer = p.offer_price != null && p.offer_price < p.mrp;
  return (
    <View style={cs.card} wrap={false}>
      <View style={cs.cardInner}>
        <View style={cs.imgBox}>
          {p.cover_image ? (
            <Image src={p.cover_image} style={cs.img} />
          ) : (
            <Text style={cs.imgPlaceholder}>No image</Text>
          )}
        </View>
        <View style={cs.details}>
          <Text style={cs.name}>{p.product_name}</Text>
          <Text style={cs.code}>Code · {p.product_code}</Text>
          <View style={cs.priceRow}>
            <Text style={cs.price}>{formatINR(onOffer ? p.offer_price : p.mrp)}</Text>
            {onOffer && <Text style={cs.mrp}>{formatINR(p.mrp)}</Text>}
          </View>
          {typeof p.stock_quantity === "number" && (
            <Text style={cs.meta}>
              Stock: {p.stock_status === "out_of_stock" || p.stock_quantity <= 0 ? "No stock" : `${p.stock_quantity} ready`}
            </Text>
          )}
          {p.material && <Text style={cs.meta}>Material: {p.material}</Text>}
          {p.dimensions && <Text style={cs.meta}>Size: {p.dimensions}</Text>}
        </View>
      </View>
    </View>
  );
};

const StructuredCatalogDoc = ({
  cover,
  sections,
  footerLine,
}: {
  cover: StructuredCatalogCover;
  sections: StructuredMainSection[];
  footerLine: string;
}) => {
  const totalItems = sections.reduce((sum, m) => sum + m.subs.reduce((a, s) => a + s.items.length, 0), 0);
  return (
    <Document>
      {/* Cover */}
      <Page size="A4" style={cs.coverPage}>
        <View style={cs.coverBand}>
          <Image src={logo} style={cs.coverLogo} />
          <Text style={cs.coverBandRight}>Furniture & Interiors</Text>
        </View>
        <View style={cs.coverBody}>
          <Text style={cs.coverEyebrow}>Product Catalog</Text>
          <Text style={cs.coverTitle}>{cover.title}</Text>
          <Text style={cs.coverBrand}>{cover.brand_name}</Text>
          {cover.tagline && <Text style={cs.coverTagline}>{cover.tagline}</Text>}
          <View style={cs.coverDivider} />
          {cover.about && (
            <>
              <Text style={cs.coverAboutLabel}>About Us</Text>
              <Text style={cs.coverAbout}>{cover.about}</Text>
            </>
          )}
          <Text style={{ fontSize: 10, color: "#655B52", marginBottom: 4 }}>
            {sections.length} categor{sections.length === 1 ? "y" : "ies"} · {totalItems} pieces
          </Text>
          <View style={cs.coverContactBlock}>
            <Text style={cs.coverContactLabel}>Get in touch</Text>
            {cover.contact_lines.map((l, i) => (
              <Text key={i} style={cs.coverContactLine}>{l}</Text>
            ))}
          </View>
        </View>
        <View style={cs.coverFooterBar} />
      </Page>

      {sections.map((main, mi) => {
        const mainItemCount = main.subs.reduce((a, s) => a + s.items.length, 0);
        return (
          <Fragment key={`main-${mi}`}>
            {/* Main category banner page */}
            <Page key={`mb-${mi}`} size="A4" style={cs.page}>
              <PageChrome crumb={main.main_name} footerLine={footerLine} />
              {main.main_banner ? (
                <Image src={main.main_banner} style={cs.mainBannerImg} />
              ) : (
                <View style={cs.mainBannerPlaceholder}>
                  <Text style={{ fontSize: 28, color: "#5E2D05", fontWeight: 700 }}>{main.main_name}</Text>
                </View>
              )}
              <Text style={cs.mainBannerEyebrow}>Main Category</Text>
              <Text style={cs.mainBannerTitle}>{main.main_name}</Text>
              <Text style={cs.mainBannerMeta}>
                {main.subs.length} sub-categor{main.subs.length === 1 ? "y" : "ies"} · {mainItemCount} pieces
              </Text>
            </Page>

            {/* Each sub-category: header + 2x2 grids */}
            {main.subs.map((sub, si) => {
              const pages: CatalogPdfItem[][] = [];
              for (let i = 0; i < sub.items.length; i += PER_GRID) {
                pages.push(sub.items.slice(i, i + PER_GRID));
              }
              if (pages.length === 0) pages.push([]);
              return pages.map((chunk, pi) => (
                <Page key={`s-${mi}-${si}-${pi}`} size="A4" style={cs.page}>
                  <PageChrome crumb={`${main.main_name} › ${sub.sub_name}`} footerLine={footerLine} />
                  {pi === 0 && (
                    <View style={cs.subWrap}>
                      {sub.sub_banner && <Image src={sub.sub_banner} style={cs.subBannerImg} />}
                      <View style={cs.subHeaderRow}>
                        <Text style={cs.subTitle}>{sub.sub_name}</Text>
                        <Text style={cs.subMeta}>
                          {sub.items.length} item{sub.items.length === 1 ? "" : "s"}
                        </Text>
                      </View>
                    </View>
                  )}
                  {chunk.length === 0 ? (
                    <Text style={{ fontSize: 10, color: "#655B52", marginTop: 20 }}>
                      No products in this sub-category.
                    </Text>
                  ) : (
                    <View style={cs.grid}>
                      {chunk.map((p, i) => (
                        <ProductCard key={i} p={p} />
                      ))}
                    </View>
                  )}
                </Page>
              ));
            })}
          </Fragment>
        );
      })}
    </Document>
  );
};

export async function generateStructuredCatalogPdf(
  sections: StructuredMainSection[],
  cover: StructuredCatalogCover,
  footerLine: string = CONTACT_LINE,
): Promise<Blob> {
  // Resolve all images (banners + product covers) to data URLs first so
  // @react-pdf/renderer never has to fetch over the network mid-render.
  const resolved = await resolveCatalogImages(sections);
  const doc = (
    <StructuredCatalogDoc cover={cover} sections={resolved} footerLine={footerLine} />
  );
  return await pdf(doc).toBlob();
}
/* ============================================================
 * Grouped staff catalog (Shop / Floor / Section / Category /
 * Sub-category). Used by the Staff Catalog PDF export dialog.
 * ============================================================ */

export type GroupedPdfGroup = { key: string; title: string; items: CatalogPdfItem[]; children?: GroupedPdfGroup[] };

export type GroupedPdfOptions = {
  title: string;
  subtitle: string;
  filterLines: string[];
  layout: "large" | "compact";
  showLocation: boolean;
  showStock: boolean;
  /** false = leave prices out (public site when "hide prices" is on). Default true. */
  showPrice?: boolean;
};

type GroupedHeading = { text: string; level: 1 | 2; count: number };
type GroupedPageSpec = { crumb: string; headings: GroupedHeading[]; items: CatalogPdfItem[]; continued: boolean };

const gs = StyleSheet.create({
  h1: { fontSize: 15, fontWeight: 700, color: "#FBF8F2", backgroundColor: "#5E2D05", paddingVertical: 6, paddingHorizontal: 10, marginBottom: 8, borderRadius: 3 },
  h2: { fontSize: 12.5, fontWeight: 700, color: "#5E2D05", backgroundColor: "#EFE7D4", borderLeft: "3pt solid #F4A227", paddingVertical: 5, paddingHorizontal: 10, marginBottom: 8 },
  hCount: { fontSize: 8.5, fontWeight: 400 },
  cont: { fontSize: 8.5, color: "#655B52", marginBottom: 6 },
  lgCard: { width: "50%", height: 230, padding: 5 },
  lgInner: { border: "1pt solid #E5DFD2", borderRadius: 6, padding: 8, backgroundColor: "#FFFFFF", height: 220, overflow: "hidden" },
  lgImgBox: { width: "100%", height: 112, marginBottom: 5, alignItems: "center", justifyContent: "center", backgroundColor: "#F8F5EE" },
  lgImg: { width: "100%", height: 112, objectFit: "contain" },
  tocRow: { flexDirection: "row", justifyContent: "space-between", borderBottom: "0.5pt solid #E5DFD2", paddingVertical: 3 },
  tocText: { fontSize: 9.5, color: "#493A2E" },
  tocSub: { fontSize: 8.5, color: "#655B52", paddingLeft: 12 },
});

const countLabel = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

function groupedPages(groups: GroupedPdfGroup[], layout: GroupedPdfOptions["layout"]): GroupedPageSpec[] {
  const full = layout === "compact" ? 10 : 6;
  const withHeading = layout === "compact" ? 10 : 4;
  const out: GroupedPageSpec[] = [];
  const single = groups.length === 1 && groups[0].key === "all";
  const push = (crumb: string, headings: GroupedHeading[], items: CatalogPdfItem[]) => {
    let i = 0;
    let first = true;
    while (first || i < items.length) {
      const cap = first && headings.length ? withHeading : full;
      out.push({ crumb, headings: first ? headings : [], items: items.slice(i, i + cap), continued: !first });
      i += cap;
      first = false;
    }
  };
  for (const g of groups) {
    const total = g.items.length;
    if (single) { push("", [], g.items); continue; }
    if (!g.children?.length) { push(g.title, [{ text: g.title, level: 1, count: total }], g.items); continue; }
    g.children.forEach((c, ci) => {
      const heads: GroupedHeading[] = ci === 0 ? [{ text: g.title, level: 1, count: total }] : [];
      heads.push({ text: c.title, level: 2, count: c.items.length });
      push(`${g.title} › ${c.title}`, heads, c.items);
    });
  }
  return out;
}

const GroupedCard = ({ p, opts }: { p: CatalogPdfItem; opts: GroupedPdfOptions }) => {
  const onOffer = p.offer_price != null && p.offer_price < p.mrp;
  const stockText = typeof p.stock_quantity === "number"
    ? (p.stock_status === "out_of_stock" || p.stock_quantity <= 0 ? "No stock" : `${p.stock_quantity} in stock`)
    : null;
  if (opts.layout === "compact") {
    return (
      <View style={cs.card} wrap={false}>
        <View style={cs.cardInner}>
          <View style={cs.imgBox}>
            {p.cover_image ? <Image src={p.cover_image} style={{ ...cs.img, objectFit: "contain" }} /> : <Text style={cs.imgPlaceholder}>No image</Text>}
          </View>
          <View style={cs.details}>
            <Text style={cs.name}>{p.product_name.slice(0, 70)}</Text>
            <Text style={cs.code}>Code · {p.product_code}</Text>
            {opts.showPrice !== false && (
              <View style={cs.priceRow}>
                <Text style={cs.price}>{formatINR(onOffer ? p.offer_price : p.mrp)}</Text>
                {onOffer && <Text style={cs.mrp}>{formatINR(p.mrp)}</Text>}
              </View>
            )}
            {opts.showStock && stockText && <Text style={cs.meta}>Stock: {stockText}</Text>}
            {p.material && <Text style={cs.meta}>Material: {p.material.slice(0, 40)}</Text>}
            {p.dimensions && <Text style={cs.meta}>Size: {p.dimensions.slice(0, 40)}</Text>}
            {opts.showLocation && p.location_label && <Text style={cs.meta}>{p.location_label.slice(0, 60)}</Text>}
          </View>
        </View>
      </View>
    );
  }
  return (
    <View style={gs.lgCard} wrap={false}>
      <View style={gs.lgInner}>
        <View style={gs.lgImgBox}>
          {p.cover_image ? <Image src={p.cover_image} style={gs.lgImg} /> : <Text style={cs.imgPlaceholder}>No image</Text>}
        </View>
        <Text style={s.name}>{p.product_name.slice(0, 72)}</Text>
        <Text style={s.code}>Code · {p.product_code}</Text>
        {opts.showPrice !== false && (
          <View style={s.priceRow}>
            <Text style={s.price}>{formatINR(onOffer ? p.offer_price : p.mrp)}</Text>
            {onOffer && <Text style={s.mrp}>{formatINR(p.mrp)}</Text>}
          </View>
        )}
        {p.material && <Text style={s.meta}>Material: {p.material.slice(0, 46)}</Text>}
        {p.dimensions && <Text style={s.meta}>Size: {p.dimensions.slice(0, 40)}</Text>}
        {opts.showLocation && p.location_label && <Text style={s.meta}>Location: {p.location_label.slice(0, 60)}</Text>}
        {opts.showStock && stockText && <Text style={s.meta}>Stock: {stockText}</Text>}
      </View>
    </View>
  );
};

const GroupedCatalogDoc = ({ groups, opts }: { groups: GroupedPdfGroup[]; opts: GroupedPdfOptions }) => {
  const total = groups.reduce((a, g) => a + g.items.length, 0);
  const pages = groupedPages(groups, opts.layout);
  const showToc = !(groups.length === 1 && groups[0].key === "all");
  const tocRows: { text: string; count: number; sub: boolean }[] = [];
  for (const g of groups) {
    tocRows.push({ text: g.title, count: g.items.length, sub: false });
    for (const c of g.children ?? []) tocRows.push({ text: c.title, count: c.items.length, sub: true });
  }
  const TOC_MAX = 28;
  return (
    <Document title={opts.title} author="HITECH Furniture & Interiors">
      <Page size="A4" style={s.page}>
        <View style={s.header}>
          <Image src={logo} style={s.logo} />
          <Text style={s.brandLine}>Furniture & Interiors</Text>
        </View>
        <View style={{ alignItems: "center", marginTop: showToc ? 60 : 220 }}>
          <Text style={s.coverTitle}>{opts.title}</Text>
          <Text style={s.coverSub}>{opts.subtitle}</Text>
          {opts.filterLines.map((l, i) => <Text key={i} style={{ fontSize: 9.5, color: "#655B52", marginBottom: 2 }}>{l}</Text>)}
          <Text style={{ fontSize: 11, color: "#5E2D05", marginTop: 8 }}>{total} pieces{showToc ? ` · ${groups.length} group${groups.length === 1 ? "" : "s"}` : ""}</Text>
        </View>
        {showToc && (
          <View style={{ marginTop: 22, marginHorizontal: 30 }}>
            <Text style={{ fontSize: 9, color: "#5E2D05", letterSpacing: 2, textTransform: "uppercase", marginBottom: 6 }}>Contents</Text>
            {tocRows.slice(0, TOC_MAX).map((r, i) => (
              <View key={i} style={gs.tocRow}>
                <Text style={r.sub ? gs.tocSub : gs.tocText}>{r.text}</Text>
                <Text style={r.sub ? gs.tocSub : gs.tocText}>{r.count}</Text>
              </View>
            ))}
            {tocRows.length > TOC_MAX && <Text style={{ fontSize: 8.5, color: "#655B52", marginTop: 4 }}>+ {tocRows.length - TOC_MAX} more groups inside</Text>}
          </View>
        )}
        <Text style={s.footer}>{CONTACT_LINE}</Text>
      </Page>
      {pages.map((pg, pi) => (
        <Page key={pi} size="A4" style={s.page}>
          <View style={s.header}>
            <Image src={logo} style={s.logo} />
            <Text style={s.brandLine}>{(pg.crumb || opts.title).slice(0, 70)}</Text>
          </View>
          {pg.headings.map((h, hi) => (
            <Text key={hi} style={h.level === 1 ? gs.h1 : gs.h2}>
              {h.text}  <Text style={gs.hCount}>({countLabel(h.count)})</Text>
            </Text>
          ))}
          {pg.continued && pg.crumb && <Text style={gs.cont}>{pg.crumb} (continued)</Text>}
          {pg.items.length === 0 ? (
            <Text style={{ fontSize: 10, color: "#655B52", marginTop: 20 }}>No items here.</Text>
          ) : (
            <View style={opts.layout === "compact" ? cs.grid : s.grid}>
              {pg.items.map((p, i) => <GroupedCard key={i} p={p} opts={opts} />)}
            </View>
          )}
          <Text style={s.footer}>{CONTACT_LINE}</Text>
          <Text style={s.pageLabel} render={({ pageNumber, totalPages }) => `Page ${pageNumber} / ${totalPages}`} fixed />
        </Page>
      ))}
    </Document>
  );
};

/** Resolve product photos once for many PDFs. Missing photos never block the export. */
export async function prepareCatalogImages(urls: (string | null | undefined)[]): Promise<{ map: Map<string, string>; failed: number }> {
  const unique = [...new Set(urls.filter((u): u is string => !!u))];
  const map = new Map<string, string>();
  let failed = 0;
  // Same small (640px) copy the website itself shows: far faster than the full-size upload.
  const small = (u: string) => u.includes("/storage/v1/object/public/")
    ? u.replace("/object/public/", "/render/image/public/") + (u.includes("?") ? "&" : "?") + "width=640&quality=80&resize=contain"
    : null;
  const load = async (url: string) => {
    const s = small(url);
    let data = s ? await urlToDataUrl(s) : null;
    if (!data) data = await urlToDataUrl(url);
    if (data && data.startsWith("data:image/")) map.set(url, data);
    else failed++;
  };
  for (let i = 0; i < unique.length; i += 12) {
    await Promise.all(unique.slice(i, i + 12).map(load));
  }
  return { map, failed };
}

const swapGroupImages = (groups: GroupedPdfGroup[], map: Map<string, string>): GroupedPdfGroup[] =>
  groups.map(g => ({
    ...g,
    items: g.items.map(it => ({ ...it, cover_image: it.cover_image ? map.get(it.cover_image) ?? null : null })),
    children: g.children ? swapGroupImages(g.children, map) : undefined,
  }));

export async function generateGroupedCatalogPdf(
  groups: GroupedPdfGroup[],
  opts: GroupedPdfOptions,
  images: Map<string, string>,
): Promise<Blob> {
  const doc = <GroupedCatalogDoc groups={swapGroupImages(groups, images)} opts={opts} />;
  return await pdf(doc).toBlob();
}
