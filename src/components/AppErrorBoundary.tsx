import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";

// 25 Dec 2026: before this, any error while drawing a page left a blank white screen,
// and in the phone home-screen app there is no browser Back button to get out.
// Now an error shows a small screen with Reload and Home, and the error is saved in
// client_errors so it can be fixed.

const isStaleChunk = (msg: string) =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|not a valid JavaScript MIME type|Unable to preload CSS|Failed to load module script|Loading chunk|ChunkLoadError/i.test(msg);
const RELOAD_KEY = "__boundary_chunk_reload__";

type Props = { children: ReactNode; resetKey: string };
type State = { error: Error | null };

class Boundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const message = String(error?.message ?? error);
    // A new version was deployed while the page was open: load the new one once.
    if (isStaleChunk(message) && Date.now() - Number(sessionStorage.getItem(RELOAD_KEY) ?? 0) > 60_000) {
      sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      window.location.reload();
      return;
    }
    void (async () => {
      try {
        const { data } = await supabase.auth.getUser();
        await (supabase as any).from("client_errors").insert({
          user_id: data.user?.id ?? null,
          path: window.location.pathname + window.location.search,
          message: message.slice(0, 1000),
          stack: `${String(error?.stack ?? "").slice(0, 3000)}\n--- component ---\n${String(info?.componentStack ?? "").slice(0, 2000)}`,
          user_agent: navigator.userAgent.slice(0, 400),
        });
      } catch { /* logging is best effort */ }
    })();
  }

  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg font-semibold">ഈ page തുറക്കാൻ പറ്റിയില്ല</p>
        <p className="text-sm text-muted-foreground">ഒരു തകരാർ വന്നു. അത് രേഖപ്പെടുത്തിയിട്ടുണ്ട്. വീണ്ടും load ചെയ്ത് നോക്കുക, അല്ലെങ്കിൽ Home-ലേക്ക് പോകുക.</p>
        <div className="flex w-full flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => { sessionStorage.removeItem(RELOAD_KEY); window.location.reload(); }} className="h-11 flex-1 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">വീണ്ടും load ചെയ്യുക</button>
          <button type="button" onClick={() => { window.location.href = window.location.pathname.startsWith("/admin") ? "/admin" : "/"; }} className="h-11 flex-1 rounded-md border px-4 text-sm font-medium">Home</button>
        </div>
        {window.history.length > 1 && <button type="button" onClick={() => window.history.back()} className="text-sm underline">തിരിച്ച് പോകുക</button>}
      </div>
    );
  }
}

/** Catches errors in any page; resets when the address changes. */
export function AppErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <Boundary resetKey={pathname}>{children}</Boundary>;
}

/** Same, for one part of a page, so an error there never blanks the whole page. */
export function SectionErrorBoundary({ children, resetKey = "" }: { children: ReactNode; resetKey?: string }) {
  return <Boundary resetKey={resetKey}>{children}</Boundary>;
}
