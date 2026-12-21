import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export type CalendarItem = { date: string; kind: string; done: boolean };

/** Colour per kind of dated work, so a day shows at a glance what is on it. */
export const kindDot: Record<string, string> = {
  meeting: 'bg-violet-500', payment: 'bg-rose-500', call: 'bg-sky-500', task: 'bg-teal-600', other: 'bg-slate-400',
  creditor: 'bg-amber-500', lead: 'bg-emerald-500', followup: 'bg-emerald-500', delivery: 'bg-orange-500',
  measurement: 'bg-indigo-500', production: 'bg-amber-500', complaint: 'bg-red-500', service: 'bg-red-500', installation: 'bg-orange-500',
};
export const kindLabel: Record<string, string> = {
  meeting: 'Meeting', payment: 'Payment', call: 'Call', task: 'Task', other: 'Other', creditor: 'Creditor call',
  lead: 'Lead', followup: 'Quotation follow-up', delivery: 'Delivery', measurement: 'Measurement',
};

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** Month grid for My Diary: tap a day to see everything on it. */
export function DiaryMonthCalendar({ items, today, selected, onSelect }: {
  items: CalendarItem[]; today: string; selected: string; onSelect: (day: string) => void;
}) {
  const [cursor, setCursor] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of items) { if (!item.date) continue; const list = map.get(item.date) ?? []; list.push(item); map.set(item.date, list); }
    return map;
  }, [items]);
  const first = new Date(Date.UTC(cursor.y, cursor.m, 1));
  const lead = first.getUTCDay();
  const days = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const move = (n: number) => setCursor(c => { const d = new Date(Date.UTC(c.y, c.m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const kinds = [...new Set(items.filter(i => i.date?.startsWith(iso(cursor.y, cursor.m, 1).slice(0, 7))).map(i => i.kind))];
  return (
    <section className="rounded-2xl border bg-white p-3 text-slate-900 sm:p-5" aria-label="Diary calendar">
      <div className="mb-3 flex items-center justify-between">
        <button type="button" className="rounded-lg p-2 hover:bg-slate-100" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft className="h-5 w-5" /></button>
        <p className="font-semibold">{first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</p>
        <button type="button" className="rounded-lg p-2 hover:bg-slate-100" aria-label="Next month" onClick={() => move(1)}><ChevronRight className="h-5 w-5" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium uppercase text-slate-500">
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <span key={d}>{d}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (!d) return <span key={`b${i}`} />;
          const day = iso(cursor.y, cursor.m, d);
          const list = byDay.get(day) ?? [];
          const open = list.filter(x => !x.done);
          const late = day < today && open.length > 0;
          return (
            <button key={day} type="button" onClick={() => onSelect(day)} aria-label={`${day}: ${open.length} open`}
              className={cn('flex min-h-[52px] flex-col items-center rounded-lg border p-1 text-sm',
                selected === day ? 'border-teal-700 bg-teal-700 text-white' : day === today ? 'border-amber-400 bg-amber-50' : late ? 'border-rose-200 bg-rose-50' : 'border-slate-100 bg-slate-50')}>
              <span className="font-semibold">{d}</span>
              {open.length > 0 && <span className="mt-0.5 flex flex-wrap justify-center gap-0.5">
                {[...new Set(open.map(x => x.kind))].slice(0, 4).map(k => <span key={k} className={cn('h-1.5 w-1.5 rounded-full', kindDot[k] ?? 'bg-slate-400')} />)}
              </span>}
              {open.length > 1 && <span className={cn('text-[10px]', selected === day ? 'text-white' : 'text-slate-500')}>{open.length}</span>}
            </button>
          );
        })}
      </div>
      {kinds.length > 0 && <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
        {kinds.map(k => <span key={k} className="flex items-center gap-1"><span className={cn('h-2 w-2 rounded-full', kindDot[k] ?? 'bg-slate-400')} />{kindLabel[k] ?? k}</span>)}
      </div>}
    </section>
  );
}
