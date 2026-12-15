import { Document, Page, Text, View, StyleSheet, Image, pdf } from "@react-pdf/renderer";
import logo from "@/assets/hitech-logo.jpeg";
import { COMPANY } from "./companyInfo";
import { TIER_LABEL, formatRs, tierRangeLabel, type TierId } from "./budgetTiers";

/**
 * Customer-facing budget catalogue: one page per price tier (Premium / Mid range / Budget)
 * with up to 5 models and a "talk to us" card. Shows only the customer price (MRP or offer),
 * never cost. Lazy-loaded from the Budget Catalogues page.
 */

export type BudgetPdfItem = {
  product_name: string;
  product_code: string;
  sub_category: string | null;
  price: number;
  mrp: number;
  material: string | null;
  dimensions: string | null;
  colors: string[];
  /** data: URL (already resolved) or null */
  image: string | null;
};

export type BudgetPdfTier = { id: TierId; items: BudgetPdfItem[]; min: number; max: number };

const BROWN = "#5E2D05";
const GOLD = "#F4A227";
const INK = "#292522";
const MUTED = "#655B52";
const LINE = "#E5DFD2";
const CREAM = "#FBF8F2";

const TIER_COLOR: Record<TierId, string> = { premium: "#3B1D04", mid: BROWN, budget: "#8A5A2B" };

const s = StyleSheet.create({
  page: { paddingTop: 24, paddingHorizontal: 26, paddingBottom: 36, fontFamily: "Helvetica", color: INK, backgroundColor: CREAM },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottom: `1pt solid ${BROWN}`, paddingBottom: 8, marginBottom: 10 },
  logo: { width: 86, height: 36, objectFit: "contain" },
  headRight: { alignItems: "flex-end" },
  headLine: { fontSize: 8.5, color: BROWN, letterSpacing: 1, textTransform: "uppercase" },
  headSub: { fontSize: 8, color: MUTED, marginTop: 2 },
  band: { borderRadius: 4, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  bandTitle: { fontSize: 16, color: "#FFFFFF", fontFamily: "Helvetica-Bold" },
  bandRange: { fontSize: 10, color: "#FFE9C2" },
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -5 },
  card: { width: "50%", height: 222, padding: 5 },
  inner: { border: `1pt solid ${LINE}`, borderRadius: 6, padding: 8, backgroundColor: "#FFFFFF", height: 212, overflow: "hidden" },
  imgBox: { width: "100%", height: 124, alignItems: "center", justifyContent: "center", backgroundColor: "#F8F5EE", borderRadius: 4, marginBottom: 6 },
  img: { width: "100%", height: 124, objectFit: "contain" },
  noImg: { fontSize: 9, color: MUTED },
  name: { fontSize: 10.5, fontFamily: "Helvetica-Bold", color: BROWN },
  meta: { fontSize: 7.8, color: MUTED, marginTop: 1.5 },
  priceRow: { flexDirection: "row", alignItems: "baseline", marginTop: 4 },
  price: { fontSize: 13, fontFamily: "Helvetica-Bold", color: BROWN },
  mrp: { fontSize: 8, color: MUTED, textDecoration: "line-through", marginLeft: 6 },
  custom: { fontSize: 7.6, color: "#8A5A2B", marginTop: 3 },
  contact: { border: `1pt solid ${BROWN}`, borderRadius: 6, padding: 12, backgroundColor: "#FFF7E8", height: 212, justifyContent: "space-between" },
  cTitle: { fontSize: 12, fontFamily: "Helvetica-Bold", color: BROWN, marginBottom: 6 },
  cLine: { fontSize: 8.6, color: INK, marginBottom: 4, lineHeight: 1.35 },
  cStrong: { fontSize: 10, fontFamily: "Helvetica-Bold", color: BROWN, marginBottom: 2 },
  footer: { position: "absolute", bottom: 14, left: 26, right: 26, flexDirection: "row", justifyContent: "space-between", borderTop: `1pt solid ${BROWN}`, paddingTop: 5 },
  footText: { fontSize: 7.6, color: MUTED },
  coverWrap: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  coverKicker: { fontSize: 10, color: GOLD, letterSpacing: 3, textTransform: "uppercase", marginBottom: 8 },
  coverTitle: { fontSize: 34, color: BROWN, fontFamily: "Helvetica-Bold", textAlign: "center" },
  coverSub: { fontSize: 12, color: MUTED, marginTop: 8, textAlign: "center" },
  coverRow: { flexDirection: "row", justifyContent: "space-between", border: `1pt solid ${LINE}`, backgroundColor: "#FFFFFF", borderRadius: 6, paddingVertical: 10, paddingHorizontal: 14, marginTop: 8, width: 380 },
  coverRowL: { fontSize: 12, fontFamily: "Helvetica-Bold", color: BROWN },
  coverRowR: { fontSize: 11, color: INK },
});

const phones = COMPANY.phone.split("|").map((p) => p.trim()).filter(Boolean);

const Header = ({ category, stamp }: { category: string; stamp: string }) => (
  <View style={s.header}>
    <Image src={logo} style={s.logo} />
    <View style={s.headRight}>
      <Text style={s.headLine}>{category} · Budget catalogue</Text>
      <Text style={s.headSub}>Prices as on {stamp}</Text>
    </View>
  </View>
);

const Footer = () => (
  <View style={s.footer} fixed>
    <Text style={s.footText}>{COMPANY.name} · Kalpetta, Wayanad · hitechfurniture.online</Text>
    <Text style={s.footText}>Call / WhatsApp {phones[0] ?? ""}</Text>
  </View>
);

const Card = ({ p }: { p: BudgetPdfItem }) => {
  const onOffer = p.mrp > 0 && p.price < p.mrp;
  const extra = [p.sub_category, p.material, p.dimensions].filter(Boolean).join(" · ");
  return (
    <View style={s.card} wrap={false}>
      <View style={s.inner}>
        <View style={s.imgBox}>
          {p.image ? <Image src={p.image} style={s.img} /> : <Text style={s.noImg}>Photo on request</Text>}
        </View>
        <Text style={s.name}>{p.product_name.slice(0, 60)}</Text>
        <Text style={s.meta}>Model code: {p.product_code}{extra ? `  ·  ${extra.slice(0, 60)}` : ""}</Text>
        <View style={s.priceRow}>
          <Text style={s.price}>{formatRs(p.price)}</Text>
          {onOffer && <Text style={s.mrp}>{formatRs(p.mrp)}</Text>}
        </View>
        <Text style={s.custom}>
          {p.colors.length ? `Colours: ${p.colors.slice(0, 4).join(", ")}. ` : ""}Colour and fabric can be changed on order.
        </Text>
      </View>
    </View>
  );
};

const ContactCard = ({ tier }: { tier: TierId }) => (
  <View style={s.card} wrap={false}>
    <View style={s.contact}>
      <View>
        <Text style={s.cTitle}>Liked a model?</Text>
        <Text style={s.cLine}>Send us the model code. We can change the colour, fabric or size for you and give the final price.</Text>
        <Text style={s.cLine}>{tier === "budget" ? "Want a better finish? Ask for our Mid range catalogue." : tier === "mid" ? "Ask for our Premium or Budget catalogue too." : "More premium models are on display in the showroom."}</Text>
      </View>
      <View>
        <Text style={s.cStrong}>Call / WhatsApp</Text>
        <Text style={s.cLine}>{phones.join("  ·  ")}</Text>
        <Text style={s.cStrong}>Showroom</Text>
        <Text style={s.cLine}>{COMPANY.address}</Text>
      </View>
    </View>
  </View>
);

const TierPage = ({ category, tier, stamp }: { category: string; tier: BudgetPdfTier; stamp: string }) => (
  <Page size="A4" style={s.page}>
    <Header category={category} stamp={stamp} />
    <View style={[s.band, { backgroundColor: TIER_COLOR[tier.id] }]}>
      <Text style={s.bandTitle}>{category} · {TIER_LABEL[tier.id]}</Text>
      <Text style={s.bandRange}>{tierRangeLabel(tier)}</Text>
    </View>
    <View style={s.grid}>
      {tier.items.slice(0, 5).map((p, i) => <Card key={i} p={p} />)}
      <ContactCard tier={tier.id} />
    </View>
    <Footer />
  </Page>
);

const Cover = ({ category, tiers, stamp }: { category: string; tiers: BudgetPdfTier[]; stamp: string }) => (
  <Page size="A4" style={s.page}>
    <Header category={category} stamp={stamp} />
    <View style={s.coverWrap}>
      <Text style={s.coverKicker}>Hitech Furniture & Interiors</Text>
      <Text style={s.coverTitle}>{category}</Text>
      <Text style={s.coverSub}>Models for every budget. Pick a range, then tell us the model code.</Text>
      <View style={{ marginTop: 22 }}>
        {tiers.map((t) => (
          <View key={t.id} style={s.coverRow}>
            <Text style={s.coverRowL}>{TIER_LABEL[t.id]}</Text>
            <Text style={s.coverRowR}>{tierRangeLabel(t)}</Text>
          </View>
        ))}
      </View>
      <Text style={[s.coverSub, { marginTop: 26 }]}>{COMPANY.address}</Text>
      <Text style={s.coverSub}>Call / WhatsApp {phones.join("  ·  ")}</Text>
    </View>
    <Footer />
  </Page>
);

export async function generateBudgetCataloguePdf(category: string, tiers: BudgetPdfTier[], withCover: boolean): Promise<Blob> {
  const stamp = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const doc = (
    <Document title={`${category} budget catalogue`} author={COMPANY.name}>
      {withCover && <Cover category={category} tiers={tiers} stamp={stamp} />}
      {tiers.map((t) => <TierPage key={t.id} category={category} tier={t} stamp={stamp} />)}
    </Document>
  );
  return await pdf(doc).toBlob();
}
