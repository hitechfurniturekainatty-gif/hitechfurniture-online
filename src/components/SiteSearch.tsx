import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Search box for the top of every page. Typing a name or code and pressing Enter opens the
 * catalog (or the Staff Catalog inside the staff portal) already filtered by it.
 * On phones it shows as an icon that opens a full-width box under the header.
 */
export function SiteSearch({ to = "/catalog", placeholder = "Search sofa, cot, code…", className }: { to?: string; placeholder?: string; className?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const mobileRef = useRef<HTMLInputElement>(null);

  // Keep the box in step with the page's own ?q= when you land on the catalog from a search.
  useEffect(() => {
    if (location.pathname === to) setTerm(new URLSearchParams(location.search).get("q") ?? "");
  }, [location.pathname, location.search, to]);
  useEffect(() => { if (open) mobileRef.current?.focus(); }, [open]);

  const go = (e: FormEvent) => {
    e.preventDefault();
    const q = term.trim();
    navigate(q ? `${to}?q=${encodeURIComponent(q)}` : to);
    setOpen(false);
  };

  const box = (ref?: React.Ref<HTMLInputElement>) => (
    <div className="relative w-full">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={ref}
        type="search"
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder={placeholder}
        aria-label="Search products"
        enterKeyHint="search"
        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-primary/40 focus:bg-white focus:ring-2 focus:ring-primary/15"
      />
    </div>
  );

  return (
    <>
      <form role="search" onSubmit={go} className={cn("hidden w-full max-w-xs md:block", className)}>{box()}</form>
      <button
        type="button"
        aria-label={open ? "Close search" : "Search products"}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 transition hover:bg-slate-50 md:hidden"
      >
        {open ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
      </button>
      {open && (
        <form role="search" onSubmit={go} className="absolute inset-x-0 top-full z-50 border-b border-slate-200 bg-white px-3 py-2 shadow-md md:hidden">
          {box(mobileRef)}
        </form>
      )}
    </>
  );
}
