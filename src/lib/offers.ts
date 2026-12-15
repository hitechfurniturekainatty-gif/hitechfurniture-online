// Offers and promotions shown on the public website (table site_offers).
// Staff set them up on /admin/offers; the website shows only offers that are
// switched on and inside their dates (the database policy enforces this too).

export type SiteOffer = {
  id: string;
  title: string;
  subtitle: string | null;
  badge: string | null;
  image_url: string | null;
  link_url: string | null;
  link_label: string | null;
  starts_on: string | null;
  ends_on: string | null;
  is_active: boolean;
  show_on_home: boolean;
  show_on_catalog: boolean;
  display_order: number;
  created_at?: string;
};

export type OfferState = "live" | "scheduled" | "ended" | "off";

/** Where an offer stands on a given India date (YYYY-MM-DD). */
export function offerState(o: Pick<SiteOffer, "is_active" | "starts_on" | "ends_on">, today: string): OfferState {
  if (!o.is_active) return "off";
  if (o.ends_on && o.ends_on < today) return "ended";
  if (o.starts_on && o.starts_on > today) return "scheduled";
  return "live";
}

/** A catalog search link for a word, e.g. "sofa" -> /catalog?q=sofa. */
export function catalogSearchLink(word: string): string {
  const w = word.trim();
  return w ? `/catalog?q=${encodeURIComponent(w)}` : "";
}

/**
 * Only links inside the website ("/...") or https links are kept, so a typo
 * or a script link can never reach the public page.
 */
export function safeOfferLink(link: string | null | undefined): string | null {
  const l = (link ?? "").trim();
  if (!l) return null;
  if (l.startsWith("/") && !l.startsWith("//")) return l;
  if (/^https:\/\/[^\s]+$/i.test(l)) return l;
  return null;
}
