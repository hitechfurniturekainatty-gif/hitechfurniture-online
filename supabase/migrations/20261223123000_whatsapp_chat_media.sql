-- Photos, voice notes, videos and documents customers send on WhatsApp.
ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS media_id text,
  ADD COLUMN IF NOT EXISTS media_type text,
  ADD COLUMN IF NOT EXISTS media_mime text,
  ADD COLUMN IF NOT EXISTS media_name text,
  ADD COLUMN IF NOT EXISTS media_path text,
  ADD COLUMN IF NOT EXISTS media_tries integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS whatsapp_messages_media_pending_idx
  ON public.whatsapp_messages (id) WHERE media_id IS NOT NULL AND media_path IS NULL;
CREATE INDEX IF NOT EXISTS whatsapp_messages_phone_created_idx
  ON public.whatsapp_messages (phone, created_at DESC);

-- Private file store; only admin and office staff can open the files.
INSERT INTO storage.buckets (id, name, public) VALUES ('whatsapp-media', 'whatsapp-media', false)
ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS "WhatsApp media for office staff" ON storage.objects;
CREATE POLICY "WhatsApp media for office staff" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'whatsapp-media' AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'staff'::public.app_role)));
