// Right-sized product photos for the public website.
//
// Output Books keeps two copies of every photo: a full-size original
// (about 1080-1856 px, 80-650 KB) and a tiny 105 px thumbnail. The website must
// always use the original (the sync takes care of that), but sending a 600 KB
// original into a small grid card makes pages slow. So for Output Books photos
// we ask a free, cached image resizer (wsrv.nl, also used by the admin grid)
// for a WebP copy at the width the screen actually needs, and the browser
// picks the best one from srcset. If the resizer ever fails, <img onError>
// falls back to the original photo, so a photo never disappears.

const OB_HOST = "https://books.hitechfurniture.online/";

const isOutputBooks = (url: string) => url.startsWith(OB_HOST);
const isSupabaseStorage = (url: string) => url.includes("/storage/v1/object/public/");

/** One resized copy of a photo, `width` CSS pixels wide (or the original if it can't be resized). */
export function sizedImage(url: string | null | undefined, width: number, quality = 82): string | undefined {
  if (!url) return undefined;
  if (isOutputBooks(url)) {
    return `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=${width}&q=${quality}&output=webp&we`;
  }
  if (isSupabaseStorage(url)) {
    return url.replace("/object/public/", "/render/image/public/")
      + (url.includes("?") ? "&" : "?")
      + `width=${width}&quality=${quality}&resize=contain`;
  }
  return url;
}

/** srcset with several widths, or undefined when the photo can't be resized. */
export function imageSrcSet(url: string | null | undefined, widths: number[], quality = 82): string | undefined {
  if (!url || !isOutputBooks(url)) return undefined;
  return widths.map((w) => `${sizedImage(url, w, quality)} ${w}w`).join(", ");
}

/** Props for a product <img>: right-sized src + srcset + sizes, falling back to the original on error. */
export function productImgProps(
  url: string | null | undefined,
  opts: { widths: number[]; sizes: string; fallbackWidth?: number; quality?: number },
) {
  if (!url) return {};
  const { widths, sizes, quality = 82 } = opts;
  const fallbackWidth = opts.fallbackWidth ?? widths[Math.min(1, widths.length - 1)];
  const srcSet = imageSrcSet(url, widths, quality);
  return {
    src: sizedImage(url, fallbackWidth, quality),
    srcSet,
    sizes: srcSet ? sizes : undefined,
    onError: (e: React.SyntheticEvent<HTMLImageElement>) => {
      const img = e.currentTarget;
      if (img.dataset.fallback === "1") return;
      img.dataset.fallback = "1";
      img.removeAttribute("srcset");
      img.src = url;
    },
  };
}

/** Card / grid photos (2 per row on phones, up to ~4 per row on desktop). */
export const CARD_WIDTHS = [360, 540, 720];
export const CARD_SIZES = "(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 320px";

/** Big product-page photo; customers can zoom, so go up to 1600 px. */
export const DETAIL_WIDTHS = [640, 960, 1280, 1600];
export const DETAIL_SIZES = "(max-width: 1024px) 100vw, 60vw";
