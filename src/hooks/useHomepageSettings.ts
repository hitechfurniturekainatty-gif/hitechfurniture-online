import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { HomepageSettings } from "@/lib/homepage";
import { onLiveRefresh } from "@/lib/liveRefresh";

/**
 * Shared, live reader for the singleton home page settings row.
 * Used by header/footer/FAB/social links. One request and one realtime
 * channel for the whole page, so admin edits (phone, address, WhatsApp
 * message, footer text…) appear on open pages without a refresh.
 */
let current: HomepageSettings | null = null;
let channel: ReturnType<typeof supabase.channel> | null = null;
let stopPolling: (() => void) | null = null;
const listeners = new Set<(s: HomepageSettings | null) => void>();

function fetchSettings(): void {
  void Promise.resolve(supabase.from("homepage_settings").select("*").limit(1).maybeSingle())
    .then(({ data }) => {
      if (data && JSON.stringify(data) !== JSON.stringify(current)) {
        current = data as HomepageSettings;
        listeners.forEach((l) => l(current));
      }
    })
    .catch(() => { /* keep last known settings */ });
}

export const useHomepageSettings = () => {
  const [settings, setSettings] = useState<HomepageSettings | null>(current);

  useEffect(() => {
    listeners.add(setSettings);
    if (current) setSettings(current);
    if (!channel) {
      // Not live yet (first mount, or every reader had unmounted): read fresh, then follow changes.
      fetchSettings();
      channel = supabase
        .channel(`homepage-settings-${Math.random().toString(36).slice(2)}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "homepage_settings" }, () => fetchSettings())
        .subscribe();
      stopPolling = onLiveRefresh(fetchSettings);
    }
    return () => {
      listeners.delete(setSettings);
      if (!listeners.size && channel) {
        void supabase.removeChannel(channel);
        channel = null;
        stopPolling?.();
        stopPolling = null;
      }
    };
  }, []);

  return settings;
};
