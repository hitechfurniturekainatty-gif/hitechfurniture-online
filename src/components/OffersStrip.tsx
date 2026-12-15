import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Tag } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { safeOfferLink, type SiteOffer } from "@/lib/offers";
import { cn } from "@/lib/utils";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- site_offers is newer than the generated types
const db = supabase as any;

/**
 * Live offers on the public website. The database returns only offers that
 * are switched on and inside their dates; nothing shows when there are none.
 */
export function OffersStrip({ where, className }: { where: "home" | "catalog"; className?: string }) {
  const [offers, setOffers] = useState<SiteOffer[]>([]);

  useEffect(() => {
    let off = false;
    db.from("site_offers")
      .select("id,title,subtitle,badge,image_url,link_url,link_label,starts_on,ends_on,is_active,show_on_home,show_on_catalog,display_order")
      .eq("is_active", true)
      .eq(where === "home" ? "show_on_home" : "show_on_catalog", true)
      .order("display_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(8)
      .then(({ data }: { data: SiteOffer[] | null }) => { if (!off) setOffers(data ?? []); }, () => {});
    return () => { off = true; };
  }, [where]);

  if (offers.length === 0) return null;

  return (
    <section aria-label="Offers" className={cn("container-page", className)}>
      <div className={cn("flex snap-x gap-3 overflow-x-auto pb-1", offers.length === 1 && "block")}>
        {offers.map((o) => {
          const href = safeOfferLink(o.link_url);
          const inner = (
            <div className="flex h-full items-stretch overflow-hidden rounded-2xl border border-accent/40 bg-gradient-to-r from-primary to-primary/85 text-primary-foreground shadow-card-soft">
              {o.image_url && (
                <img src={o.image_url} alt="" loading="lazy" className="w-28 shrink-0 object-cover sm:w-40" />
              )}
              <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 p-4 sm:p-5">
                {o.badge && (
                  <span className="inline-flex w-fit items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-accent-foreground">
                    <Tag aria-hidden="true" className="h-3 w-3" />{o.badge}
                  </span>
                )}
                <p className="font-display text-lg leading-snug sm:text-xl">{o.title}</p>
                {o.subtitle && <p className="text-xs leading-snug text-primary-foreground/80 sm:text-sm">{o.subtitle}</p>}
                {href && (
                  <span className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-accent">
                    {o.link_label || "See offer"} <ArrowRight aria-hidden="true" className="h-4 w-4" />
                  </span>
                )}
              </div>
            </div>
          );
          const cardClass = cn("block snap-start", offers.length > 1 ? "w-[85%] shrink-0 sm:w-[420px]" : "w-full");
          if (!href) return <div key={o.id} className={cardClass}>{inner}</div>;
          return href.startsWith("/") ? (
            <Link key={o.id} to={href} className={cardClass}>{inner}</Link>
          ) : (
            <a key={o.id} href={href} target="_blank" rel="noopener noreferrer" className={cardClass}>{inner}</a>
          );
        })}
      </div>
    </section>
  );
}
