// Generates static "crawler snapshot" HTML for every public route, from live
// Supabase data, at build time. Written to public/_snapshots/... so Vite's
// build copies them straight into dist/_snapshots/... alongside the real SPA.
//
// WHY THIS EXISTS: this site is a client-side React SPA. Real visitors get the
// full interactive app. But AI/answer-engine crawlers (GPTBot, ClaudeBot,
// PerplexityBot, Google-Extended, CCBot, etc.) do NOT execute JavaScript — they
// only ever see dist/index.html's empty <div id="root"></div>. These crawlers
// are what feed ChatGPT/Claude/Perplexity/Google AI Overview answers, so
// without this, none of the 300+ products can ever be cited by an AI answer.
//
// public/.htaccess rewrites requests from known bot user-agents to these
// static files instead of index.html. Everyone else (real browsers, Googlebot,
// which does render JS) still gets the normal SPA. This is the standard
// "dynamic rendering" pattern for JS-heavy sites on static hosting.
//
// Run automatically via `npm run build` (see package.json "prebuild").
import { createClient } from "@supabase/supabase-js";
import { loadCatalogVisibility } from "./catalog-visibility.mjs";
import { writeFileSync, readFileSync, existsSync, mkdirSync, rmSync } from "fs";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf-8").split("\n")) {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
    if (!match) continue;
    const key = match[1];
    let value = (match[2] ?? "").trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}

const SITE_URL = "https://hitechfurniture.online";
const BRAND = "Hitech Furniture & Interiors";

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("[snapshots] Missing Supabase env vars — skipping snapshot generation.");
  process.exit(0);
}

const supabase = createClient(supabaseUrl, supabaseKey);

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const LOCAL_BUSINESS_JSONLD = {
  "@context": "https://schema.org",
  "@type": "FurnitureStore",
  name: BRAND,
  description: "Custom furniture manufacturer, retailer, wholesaler and interior designer in Kalpetta, Wayanad, Kerala. 14+ years in operation.",
  alternateName: ["Hitech Furniture and Interiors", "Hitech Furniture Kalpetta", "Hitech Furniture Wayanad"],
  telephone: "+91 98951 34482",
  contactPoint: [
    { "@type": "ContactPoint", telephone: "+91 98951 34482", contactType: "sales", availableLanguage: ["Malayalam", "English"] },
    { "@type": "ContactPoint", telephone: "+91 95266 10404", contactType: "customer service", availableLanguage: ["Malayalam", "English"] },
  ],
  logo: "https://hitechfurniture.online/hitech-logo.jpg",
  image: "https://hitechfurniture.online/og-image.jpg",
  priceRange: "₹-₹₹₹",
  paymentAccepted: "Cash, UPI, Bank Transfer",
  address: {
    "@type": "PostalAddress",
    // Canonical NAP address — keep identical to Google Business Profile,
    // Justdial, Instagram, Facebook and the footer (homepage_settings.address_lines).
    streetAddress: "Edapetty Shopping Centre, Edapetty",
    addressLocality: "Kalpetta",
    addressRegion: "Wayanad, Kerala",
    postalCode: "673122",
    addressCountry: "IN",
  },
  url: SITE_URL,
  geo: { "@type": "GeoCoordinates", latitude: 11.637805, longitude: 76.094218 },
  hasMap: "https://maps.app.goo.gl/DQWJCG1xRGEcRzx56",
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
      opens: "09:30",
      closes: "20:30",
    },
  ],
  sameAs: [
    "https://www.instagram.com/hitech_furniture_wayanad",
    "https://www.facebook.com/hitechfurniturewayanad",
  ],
  // Showroom is in Kalpetta, but sales and delivery go well beyond Wayanad:
  // across Kerala (incl. the Malabar region), Bengaluru and Tamil Nadu.
  areaServed: [
    { "@type": "City", name: "Kalpetta" },
    { "@type": "City", name: "Sulthan Bathery" },
    { "@type": "City", name: "Mananthavady" },
    { "@type": "AdministrativeArea", name: "Wayanad" },
    { "@type": "AdministrativeArea", name: "Malabar, Kerala" },
    { "@type": "State", name: "Kerala" },
    { "@type": "City", name: "Bengaluru" },
    { "@type": "State", name: "Karnataka" },
    { "@type": "State", name: "Tamil Nadu" },
  ],
};

// General FAQ — only facts we can actually stand behind (confirmed business
// policy). Does not invent per-product/per-SKU warranty or delivery specifics
// that aren't in the product data yet — kept in sync with src/pages/Faq.tsx.
const GENERAL_FAQ = [
  {
    q: "Where is Hitech Furniture & Interiors located?",
    a: "Hitech Furniture & Interiors is located at Edapetty Shopping Centre, Edapetty, Kalpetta, Wayanad, PIN 673122, Kerala, on the Kozhikode–Kollegal Highway: the showroom is in the big curved building at the big curve between Edapetty and Kachery Honda. Coming from Kalpetta, pass Kachery Honda and the building is on the right at the curve; coming from Sulthan Bathery, pass Edapetty and the building is on the left at the curve, just before Kachery Honda (Google Maps: https://maps.app.goo.gl/DQWJCG1xRGEcRzx56). The showroom is open Monday to Saturday, 9:30 AM to 8:30 PM, and closed on Sunday. Sales and delivery cover customers across Kerala, Bengaluru and Tamil Nadu, not only Wayanad.",
  },
  {
    q: "What does Hitech Furniture & Interiors sell?",
    a: "Hitech Furniture & Interiors sells sofas, beds, wardrobes, dining sets, chairs and other home furniture, and also offers custom interior design and wholesale furniture supply, across 37 product categories.",
  },
  {
    q: "How can I get a price quote or place an enquiry?",
    a: "You can browse the live catalog at hitechfurniture.online/catalog and send a product enquiry directly on WhatsApp for pricing, availability and delivery details.",
  },
  {
    q: "How long has Hitech Furniture & Interiors been operating?",
    a: "Hitech Furniture & Interiors has been operating in Wayanad, Kerala for over 14 years.",
  },
  {
    q: "Do you deliver outside Wayanad?",
    a: "Yes. Hitech Furniture & Interiors delivers across Kerala including the Malabar region, and also to Bengaluru and Tamil Nadu. Enquire on WhatsApp for delivery charges and timelines to your location.",
  },
  {
    q: "Is EMI available?",
    a: "Yes, EMI is available through Bajaj Finserv on eligible purchases. Ask in-store or on WhatsApp for current terms.",
  },
  {
    q: "Is there a warranty on furniture?",
    a: "Locally manufactured wooden furniture carries a 10-year warranty against termite and wood-borer damage (original bill required; does not cover physical damage). Ask about the specific item's warranty before purchase.",
  },
];

const faqBlockHtml = (items) => `
  <section>
    <h2>Frequently Asked Questions</h2>
    ${items.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join("\n")}
  </section>`;

const faqJsonLd = (items) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: items.map((f) => ({
    "@type": "Question",
    name: f.q,
    acceptedAnswer: { "@type": "Answer", text: f.a },
  })),
});

const PHONE_DISPLAY = "+91 98951 34482";
const PHONE_TEL = "+919895134482";
const WHATSAPP_DISPLAY = "+91 99475 32233";
const WHATSAPP_LINK = "https://wa.me/919947532233";
const DEFAULT_OG_IMAGE = `${SITE_URL}/og-image.jpg`;

// Social link previews (WhatsApp, Facebook, Instagram DMs, Telegram) are read
// from these tags. Product pages pass their own photo + price so a shared
// product link shows the product, not the generic logo.
const imageType = (url) =>
  /\.webp(\?|$)/i.test(url) ? "image/webp" : /\.png(\?|$)/i.test(url) ? "image/png" : "image/jpeg";

const page = ({ title, description, canonical, jsonLd, bodyHtml, image, imageAlt, ogType = "website", price }) => {
  const ogImage = image || DEFAULT_OG_IMAGE;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}" />
<meta property="og:site_name" content="${esc(BRAND)}">
<meta property="og:locale" content="en_IN">
<meta property="og:type" content="${ogType}" />
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(ogImage)}">
<meta property="og:image:secure_url" content="${esc(ogImage)}">
<meta property="og:image:type" content="${imageType(ogImage)}">
<meta property="og:image:alt" content="${esc(imageAlt || title)}">
${price ? `<meta property="product:price:amount" content="${price}">
<meta property="product:price:currency" content="INR">` : ""}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(ogImage)}">
${(Array.isArray(jsonLd) ? jsonLd : [jsonLd]).map((j) => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join("\n")}
</head>
<body>
<header><h1>${esc(title.split(" — ")[0])}</h1></header>
<main>
${bodyHtml}
</main>
<footer>
<p>${esc(BRAND)} — Edapetty Shopping Centre, Edapetty, Kalpetta, Wayanad, PIN 673122. Phone: <a href="tel:${PHONE_TEL}">${PHONE_DISPLAY}</a> · WhatsApp: <a href="${WHATSAPP_LINK}">${WHATSAPP_DISPLAY}</a>. <a href="${SITE_URL}">Visit the full interactive site</a>.</p>
</footer>
</body>
</html>
`;
};

async function main() {
  // Start clean so items that were hidden or removed since the last build don't linger.
  rmSync("public/_snapshots/product", { recursive: true, force: true });
  rmSync("public/_snapshots/bundle", { recursive: true, force: true });
  mkdirSync("public/_snapshots/product", { recursive: true });
  mkdirSync("public/_snapshots/bundle", { recursive: true });

  // ---- Homepage ----
  writeFileSync(
    "public/_snapshots/index.html",
    page({
      title: "Hitech Furniture & Interiors — Custom Sofas, Beds & Wardrobes in Wayanad",
      description:
        "14+ years of crafting custom furniture and interiors in Kalpetta, Wayanad. Browse our live catalog of sofas, beds, wardrobes and more — enquire on WhatsApp.",
      canonical: `${SITE_URL}/`,
      jsonLd: [LOCAL_BUSINESS_JSONLD, faqJsonLd(GENERAL_FAQ)],
      bodyHtml: `
<p>Hitech Furniture &amp; Interiors is a furniture retailer, wholesaler and interior design business at Edapetty Shopping Centre, Edapetty, Kalpetta, Wayanad, PIN 673122, Kerala, operating for over 14 years. Browse the full catalog at <a href="${SITE_URL}/catalog">hitechfurniture.online/catalog</a>.</p>
<p>Call: <a href="tel:${PHONE_TEL}">${PHONE_DISPLAY}</a> · WhatsApp: <a href="${WHATSAPP_LINK}">${WHATSAPP_DISPLAY}</a></p>
<p>Showroom in Kalpetta, Wayanad. Sales and delivery across Kerala including the Malabar region, Bengaluru and Tamil Nadu.</p>
${faqBlockHtml(GENERAL_FAQ)}`,
    })
  );

  // ---- Catalog ----
  const vis = await loadCatalogVisibility(supabase);
  const { data: categoriesRaw } = await supabase
    .from("main_categories")
    .select("id, name")
    .is("deleted_at", null)
    .order("display_order", { ascending: true });
  // Category names always stay public; hidden products are left out below.
  const categories = categoriesRaw ?? [];

  writeFileSync(
    "public/_snapshots/catalog.html",
    page({
      title: "Full Furniture Catalog — Hitech Furniture & Interiors, Wayanad",
      description: `Browse ${categories?.length ?? "all"} furniture categories from Hitech Furniture & Interiors in Kalpetta, Wayanad — sofas, beds, wardrobes, dining sets and more.`,
      canonical: `${SITE_URL}/catalog`,
      jsonLd: LOCAL_BUSINESS_JSONLD,
      bodyHtml: `
<p>Hitech Furniture &amp; Interiors' catalog spans ${categories?.length ?? "several"} categories, including: ${(categories ?? []).map((c) => esc(c.name)).join(", ")}.</p>
<p>See live prices, colors and stock on the <a href="${SITE_URL}/catalog">full interactive catalog</a>, or view individual products below.</p>`,
    })
  );

  // ---- About ----
  writeFileSync(
    "public/_snapshots/about.html",
    page({
      title: `About ${BRAND} — Furniture Shop in Kalpetta, Wayanad`,
      description: "Hitech Furniture & Interiors — 14+ years serving Wayanad, Kerala with furniture retail, wholesale and interior design.",
      canonical: `${SITE_URL}/about`,
      jsonLd: LOCAL_BUSINESS_JSONLD,
      bodyHtml: `<p>${BRAND} has served customers in Kalpetta, Wayanad, Kerala for over 14 years, offering furniture retail, wholesale, custom-made furniture and interior design for every budget. Branded mattresses: Kurlon, Repose, Peps. Delivery across Wayanad, Malabar, Kerala, Bengaluru and Tamil Nadu.</p>
<p><strong>Address:</strong> Hitech Furniture and Interiors, Edapetty Shopping Centre, Edapetty, Kalpetta, Wayanad, Kerala - 673122 (Kalpetta–Sulthan Bathery road). <a href="https://maps.app.goo.gl/DQWJCG1xRGEcRzx56">Google Maps</a></p>
<p><strong>Phone:</strong> +91 98951 34482, +91 95266 10404 · <strong>WhatsApp:</strong> +91 99475 32233 · <strong>Hours:</strong> Monday–Saturday 9:30 AM – 8:30 PM</p>`,
    })
  );

  // ---- Furniture shop in Wayanad (local landing page) ----
  const WAYANAD_FAQ = [
    { q: "Where is Hitech Furniture in Kalpetta?", a: "Edapetty Shopping Centre, Edapetty, Kalpetta, Wayanad - 673122, on the Kalpetta–Sulthan Bathery road." },
    { q: "Do you have furniture for every budget?", a: "Yes. Hitech stocks budget, mid-range and premium furniture and mattresses." },
    { q: "Do you deliver outside Wayanad?", a: "Yes. Delivery across Wayanad and Malabar, and to Bengaluru and Tamil Nadu on request." },
    { q: "Can you make furniture to my size?", a: "Yes. Cots, wardrobes, sofas and dining sets are made to your size, finish and budget." },
    { q: "Which mattress brands are available?", a: "Kurlon, Repose, Peps, Modo and local makes, for every budget." },
    { q: "How can I contact Hitech Furniture?", a: "Call 98951 34482 or 95266 10404, WhatsApp 99475 32233, message on Instagram or Facebook, or send an enquiry from hitechfurniture.online." },
  ];
  mkdirSync("public/_snapshots", { recursive: true });
  writeFileSync(
    "public/_snapshots/furniture-shop-wayanad.html",
    page({
      title: "Furniture Shop in Wayanad | Hitech Furniture, Kalpetta",
      description: "Furniture shop in Kalpetta, Wayanad: sofas, beds, mattresses (Kurlon, Repose, Peps), dining sets, wardrobes, custom furniture and interiors for every budget. 14+ years.",
      canonical: `${SITE_URL}/furniture-shop-wayanad`,
      jsonLd: [LOCAL_BUSINESS_JSONLD, faqJsonLd(WAYANAD_FAQ)],
      bodyHtml: `<p>${BRAND} is a furniture showroom, custom furniture maker and interior designer in Kalpetta, Wayanad, Kerala, in business for more than 14 years. Furniture for premium, mid-range and low budgets.</p>
<h2>Products</h2><ul><li>Sofas, recliners, centre tables, TV units</li><li>Wooden and steel cots, storage beds, bedroom sets</li><li>Mattresses: Kurlon, Repose, Peps, Modo and local makes</li><li>Dining tables and chairs (4, 6, 8 seater)</li><li>Wardrobes, dressing tables, shelves</li><li>Custom furniture made to size</li><li>Complete home and shop interiors</li></ul>
<p><strong>Address:</strong> Hitech Furniture and Interiors, Edapetty Shopping Centre, Edapetty, Kalpetta, Wayanad, Kerala - 673122 (Kalpetta–Sulthan Bathery road). <a href="https://maps.app.goo.gl/DQWJCG1xRGEcRzx56">Google Maps</a></p>
<p><strong>Phone:</strong> +91 98951 34482, +91 95266 10404 · <strong>WhatsApp:</strong> +91 99475 32233 · <strong>Hours:</strong> Monday–Saturday 9:30 AM – 8:30 PM</p>
${faqBlockHtml(WAYANAD_FAQ)}`,
    })
  );

  // ---- FAQ ----
  writeFileSync(
    "public/_snapshots/faq.html",
    page({
      title: `Frequently Asked Questions — ${BRAND}`,
      description: "Answers about location, delivery areas, product range, pricing, EMI and warranty for Hitech Furniture & Interiors, Kalpetta, Wayanad.",
      canonical: `${SITE_URL}/faq`,
      jsonLd: faqJsonLd(GENERAL_FAQ),
      bodyHtml: faqBlockHtml(GENERAL_FAQ),
    })
  );

  // ---- Products ----
  const { data: productsRaw, error: productsError } = await supabase
    .from("products")
    .select(
      "id, main_category_id, sub_category_id, product_name, product_code, description, mrp, offer_price, material, primary_material, secondary_material, dimensions, color_finish, warranty_period, delivery_condition, primary_image_url, stock_status, main_categories(name), sub_categories(name)"
    )
    .eq("is_published", true)
    .is("deleted_at", null);

  const products = (productsRaw ?? []).filter((p) => !vis.itemHidden(p));
  if (productsError) {
    console.error("[snapshots] Failed to fetch products:", productsError.message);
  } else {
    for (const p of products) {
      const canonical = `${SITE_URL}/product/${p.id}`;
      const categoryName = p.main_categories?.name;
      const price = Number(p.offer_price ?? p.mrp ?? 0);
      const hasPrice = price > 0;
      const title = `${p.product_name}${categoryName ? ` — ${categoryName}` : ""} | ${BRAND}`;
      const description =
        p.description?.slice(0, 155) ||
        `${p.product_name} (Code ${p.product_code}) by ${BRAND}, Wayanad. Enquire on WhatsApp for price and delivery.`;

      const facts = [
        categoryName && `<li>Category: ${esc(categoryName)}${p.sub_categories?.name ? ` — ${esc(p.sub_categories.name)}` : ""}</li>`,
        (p.primary_material || p.material) && `<li>Material: ${esc(p.primary_material || p.material)}${p.secondary_material ? ` (with ${esc(p.secondary_material)})` : ""}</li>`,
        p.dimensions && `<li>Dimensions: ${esc(p.dimensions)}</li>`,
        p.color_finish && `<li>Finish: ${esc(p.color_finish)}</li>`,
        p.warranty_period && `<li>Warranty: ${esc(p.warranty_period)}</li>`,
        p.delivery_condition && `<li>Delivery: ${esc(p.delivery_condition)}</li>`,
        hasPrice && `<li>Price: ₹${price.toLocaleString("en-IN")}</li>`,
      ].filter(Boolean);

      const productJsonLd = {
        "@context": "https://schema.org",
        "@type": "Product",
        name: p.product_name,
        sku: p.product_code,
        description: p.description || undefined,
        image: p.primary_image_url || undefined,
        brand: { "@type": "Brand", name: BRAND },
        category: categoryName || undefined,
        material: p.primary_material || p.material || undefined,
        ...(hasPrice
          ? {
              offers: {
                "@type": "Offer",
                priceCurrency: "INR",
                price,
                availability:
                  p.stock_status === "in_stock" ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
                url: canonical,
              },
            }
          : {}),
      };

      writeFileSync(
        `public/_snapshots/product/${p.id}.html`,
        page({
          title,
          description,
          canonical,
          jsonLd: productJsonLd,
          image: p.primary_image_url,
          imageAlt: `${p.product_name}${categoryName ? ` — ${categoryName}` : ""}`,
          ogType: "product",
          price: hasPrice ? price : undefined,
          bodyHtml: `
${p.primary_image_url ? `<img src="${esc(p.primary_image_url)}" alt="${esc(p.product_name)}" width="800" loading="lazy">` : ""}
${p.description ? `<p>${esc(p.description)}</p>` : ""}
${facts.length ? `<ul>${facts.join("\n")}</ul>` : ""}
<p>See photos, colors and place an enquiry on the <a href="${canonical}">full product page</a>.</p>`,
        })
      );
    }
  }

  // ---- Bundles ----
  const { data: bundlesRaw, error: bundlesError } = await supabase
    .from("product_bundles")
    .select("id, main_category_id, sub_category_id, name, description, mrp, offer_price, material, dimensions, main_image_url, stock_status, main_categories(name)")
    .eq("is_published", true)
    .is("deleted_at", null);

  const bundles = (bundlesRaw ?? []).filter((b) => !vis.itemHidden({ ...b, isBundle: true }));
  if (bundlesError) {
    console.error("[snapshots] Failed to fetch bundles:", bundlesError.message);
  } else {
    for (const b of bundles) {
      const canonical = `${SITE_URL}/bundle/${b.id}`;
      const price = Number(b.offer_price ?? b.mrp ?? 0);
      const hasPrice = price > 0;
      const title = `${b.name} Bundle | ${BRAND}`;
      const description = b.description?.slice(0, 155) || `${b.name} furniture bundle by ${BRAND}, Wayanad. Enquire on WhatsApp for price and delivery.`;

      const bundleJsonLd = {
        "@context": "https://schema.org",
        "@type": "ProductGroup",
        name: b.name,
        description: b.description || undefined,
        image: b.main_image_url || undefined,
        brand: { "@type": "Brand", name: BRAND },
        ...(hasPrice
          ? {
              offers: {
                "@type": "Offer",
                priceCurrency: "INR",
                price,
                availability: b.stock_status === "in_stock" ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
                url: canonical,
              },
            }
          : {}),
      };

      writeFileSync(
        `public/_snapshots/bundle/${b.id}.html`,
        page({
          title,
          description,
          canonical,
          jsonLd: bundleJsonLd,
          image: b.main_image_url,
          imageAlt: b.name,
          ogType: "product",
          price: hasPrice ? price : undefined,
          bodyHtml: `
${b.main_image_url ? `<img src="${esc(b.main_image_url)}" alt="${esc(b.name)}" width="800" loading="lazy">` : ""}
${b.description ? `<p>${esc(b.description)}</p>` : ""}
${b.material ? `<p>Material: ${esc(b.material)}</p>` : ""}
${b.dimensions ? `<p>Dimensions: ${esc(b.dimensions)}</p>` : ""}
${hasPrice ? `<p>Price: ₹${price.toLocaleString("en-IN")}</p>` : ""}
<p>See photos and place an enquiry on the <a href="${canonical}">full bundle page</a>.</p>`,
        })
      );
    }
  }

  console.log(
    `[snapshots] Wrote crawler snapshots: 1 home, 1 catalog, 1 about, ${products?.length ?? 0} products, ${bundles?.length ?? 0} bundles.`
  );
}

main();
