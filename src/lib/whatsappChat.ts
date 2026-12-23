/** Turns stored WhatsApp chat rows into what the staff inbox shows. */
const PLACEHOLDER = /^I received a (\w+) message, but I can currently only read text/i;
const PHOTO_SENT = /^PHOTO SENT:\s*(https:\/\/\S+)\s*$/gm;
const KINDS: Record<string, string> = {
  image: "📷 Photo", sticker: "Sticker", audio: "🎤 Voice", video: "🎬 Video", document: "📄 Document", contacts: "👤 Contact", location: "📍 Location",
};

export type ChatContent = { text: string; photos: string[]; missing: string | null };

/** `missing` names a file that was never stored (sent before files were saved, or still being saved). */
export function chatContent(raw: string | null, mediaType?: string | null): ChatContent {
  const value = raw ?? "";
  const photos = [...value.matchAll(PHOTO_SENT)].map((m) => m[1]);
  const text = value.replace(PHOTO_SENT, "").replace(/^\[MANUAL\]\s*/, "").trim();
  const placeholder = text.match(PLACEHOLDER);
  if (placeholder) return { text: "", photos, missing: KINDS[placeholder[1].toLowerCase()] ?? "Message" };
  const captioned = mediaType ? text.match(/^\[\w+\]\s*([\s\S]*)$/) : null;
  return { text: captioned ? captioned[1] : text, photos, missing: mediaType ? KINDS[mediaType] ?? "File" : null };
}

export function chatPreview(raw: string | null, mediaType?: string | null): string {
  const c = chatContent(raw, mediaType);
  return [c.missing, c.text].filter(Boolean).join(" · ") || (c.photos.length ? "📷 Photo" : "");
}

export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86400000);
  if (days === 0) return "ഇന്ന്";
  if (days === 1) return "ഇന്നലെ";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
