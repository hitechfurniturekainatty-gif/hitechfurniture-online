import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Shared building blocks for "open a record" views (lead, quotation origin,
 * convert screen) so every detail page reads the same way: one titled card
 * per topic, label-over-value facts in a tidy grid.
 */
export function DetailSection({ icon: Icon, title, hint, action, children, className = "" }: {
  icon?: LucideIcon;
  title: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-border/70 bg-card shadow-[0_1px_3px_rgba(0,0,0,0.04)] ${className}`}>
      <header className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {Icon && (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <h3 className="text-sm font-semibold leading-tight">{title}</h3>
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          </div>
        </div>
        {action}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

export function InfoGrid({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = cols === 4 ? "sm:grid-cols-4" : cols === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2";
  return <dl className={`grid grid-cols-2 gap-x-4 gap-y-3 ${c}`}>{children}</dl>;
}

export function InfoItem({ label, children, wide = false }: { label: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2 sm:col-span-full" : ""}`}>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-foreground">{children}</dd>
    </div>
  );
}

/** Coloured pill for a lead's status. */
export const LEAD_STATUS_STYLE: Record<string, { label: string; cls: string }> = {
  pending: { label: "Pending", cls: "border-amber-300 bg-amber-50 text-amber-800" },
  contacted: { label: "Contacted", cls: "border-sky-300 bg-sky-50 text-sky-800" },
  converted: { label: "Quotation ആയി", cls: "border-emerald-300 bg-emerald-50 text-emerald-800" },
  lost: { label: "Lost", cls: "border-red-300 bg-red-50 text-red-800" },
  cancelled: { label: "Cancelled", cls: "border-red-300 bg-red-50 text-red-800" },
};

export function LeadStatusPill({ status }: { status: string }) {
  const s = LEAD_STATUS_STYLE[status] ?? { label: status, cls: "border-border bg-muted text-foreground" };
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${s.cls}`}>{s.label}</span>;
}
