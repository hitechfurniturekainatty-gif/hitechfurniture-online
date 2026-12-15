import { Check } from "lucide-react";

const STEPS = ["Lead", "Quotation", "Order", "Making", "Ready", "Delivery", "Delivered"] as const;

/**
 * Where this quotation stands, start to finish, as one compact step bar.
 * Read-only: it only reflects status / pipeline_stage, it never moves anything.
 */
export function journeyStep(q: { status?: string | null; commercial_status?: string | null; pipeline_stage?: number | null; confirmed_at?: string | null }): number {
  const status = String(q.status ?? "").toLowerCase();
  const stage = Number(q.pipeline_stage ?? 1);
  if (status === "delivered") return 6;
  if (stage >= 6) return 5;
  if (stage === 5) return 4;
  if (stage === 4) return 3;
  const confirmed = q.commercial_status === "confirmed" || !!q.confirmed_at || status === "finalized" || stage === 3;
  return confirmed ? 2 : 1;
}

export function QuotationJourney({ q }: { q: Parameters<typeof journeyStep>[0] }) {
  if (String(q.status ?? "").toLowerCase() === "rejected") {
    return <p className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-medium text-destructive">This quotation was rejected · ഈ quotation റദ്ദാക്കി</p>;
  }
  const current = journeyStep(q);
  const allDone = current === 6;
  return (
    <ol className="flex items-start overflow-x-auto pb-1" aria-label="Order progress">
      {STEPS.map((label, i) => {
        const done = i < current || allDone;
        const now = i === current && !allDone;
        return (
          <li key={label} className="flex min-w-[3.6rem] flex-1 flex-col items-center text-center" aria-current={now ? "step" : undefined}>
            <div className="flex w-full items-center">
              <span className={`h-0.5 flex-1 ${i === 0 ? "opacity-0" : done || now ? "bg-primary" : "bg-border"}`} />
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[10px] font-bold ${done ? "border-primary bg-primary text-primary-foreground" : now ? "border-primary bg-background text-primary ring-4 ring-primary/15" : "border-border bg-background text-muted-foreground"}`}>
                {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
              </span>
              <span className={`h-0.5 flex-1 ${i === STEPS.length - 1 ? "opacity-0" : done ? "bg-primary" : "bg-border"}`} />
            </div>
            <span className={`mt-1 text-[11px] leading-tight ${now ? "font-semibold text-primary" : done ? "text-foreground" : "text-muted-foreground"}`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
