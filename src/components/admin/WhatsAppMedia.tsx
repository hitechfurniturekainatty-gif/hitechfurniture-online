import { useEffect, useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

/** A photo, voice note, video or document from the private WhatsApp store. */
export const WhatsAppMedia = ({ path, type, mime, name }: { path: string; type: string | null; mime: string | null; name: string | null }) => {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setUrl(null);
    setFailed(false);
    supabase.storage.from("whatsapp-media").createSignedUrl(path, 3600).then(({ data, error }) => {
      if (!live) return;
      if (error || !data) setFailed(true);
      else setUrl(data.signedUrl);
    });
    return () => { live = false; };
  }, [path]);

  if (failed) return <p className="text-xs opacity-80">File തുറക്കാനായില്ല</p>;
  if (!url) return <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading file" />;
  if (type === "audio" || mime?.startsWith("audio/")) return <audio controls preload="metadata" src={url} className="w-60 max-w-full" />;
  if (type === "video" || mime?.startsWith("video/")) return <video controls playsInline preload="metadata" src={url} className="max-h-80 max-w-full rounded-lg" />;
  if (mime?.startsWith("image/")) return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      <img src={url} alt="Customer photo" loading="lazy" onError={() => setFailed(true)} className="max-h-72 max-w-full rounded-lg object-contain" />
    </a>
  );
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center gap-2 underline">
      <FileText className="h-5 w-5 shrink-0" /> <span className="break-all">{name || "Document"}</span>
    </a>
  );
};
