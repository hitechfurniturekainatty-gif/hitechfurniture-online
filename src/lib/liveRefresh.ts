/**
 * Fallback for "changes show without a refresh".
 *
 * Realtime (postgres_changes) only delivers to signed-in staff: visitors use
 * the publishable key, which Realtime does not accept as a login, so their
 * subscriptions never start. To make admin edits still reach open pages, we
 * re-read quietly every 20 seconds while the tab is visible, and right away
 * when the visitor comes back to the tab. Returns a stop function.
 */
export function onLiveRefresh(run: () => void, everyMs = 20_000): () => void {
  if (typeof window === "undefined") return () => {};
  const tick = () => { if (document.visibilityState === "visible") run(); };
  const onVisible = () => { if (document.visibilityState === "visible") run(); };
  const t = window.setInterval(tick, everyMs);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("focus", onVisible);
  return () => {
    window.clearInterval(t);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("focus", onVisible);
  };
}
