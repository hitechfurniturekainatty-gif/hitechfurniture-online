-- Offers and promotions shown on the public website.
-- Staff (office/admin) create an offer with a title, short text, optional
-- photo, a link (catalog search, category or product) and start/end dates.
-- The website shows only offers that are switched on and inside their dates.
-- New table only; nothing existing changes.
CREATE TABLE IF NOT EXISTS public.site_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  subtitle text,
  badge text,
  image_url text,
  link_url text,
  link_label text,
  starts_on date,
  ends_on date,
  is_active boolean NOT NULL DEFAULT true,
  show_on_home boolean NOT NULL DEFAULT true,
  show_on_catalog boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.site_offers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public sees live offers" ON public.site_offers
  FOR SELECT USING (
    is_active
    AND (starts_on IS NULL OR starts_on <= (now() AT TIME ZONE 'Asia/Kolkata')::date)
    AND (ends_on IS NULL OR ends_on >= (now() AT TIME ZONE 'Asia/Kolkata')::date)
  );

CREATE POLICY "Office manages offers" ON public.site_offers
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role));

CREATE OR REPLACE FUNCTION public.touch_site_offers_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END; $$;

DROP TRIGGER IF EXISTS trg_site_offers_touch ON public.site_offers;
CREATE TRIGGER trg_site_offers_touch BEFORE UPDATE ON public.site_offers
  FOR EACH ROW EXECUTE FUNCTION public.touch_site_offers_updated_at();

GRANT SELECT ON public.site_offers TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.site_offers TO authenticated;
