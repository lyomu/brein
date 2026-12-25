'use client';

import { useState } from 'react';
import { cn, Icon } from '@company-brain/design-system';

import { moneyIn } from '@/lib/money';
import type { Budget, BudgetDetail } from '@/lib/operations';

/*
 * Spent and waiting are one ordered pair on the blue ramp: spent is the brand primary, waiting a lighter
 * step (#84b9f3 on light, #1757ac on dark). Both pass the ordinal checks (monotone lightness, visible step
 * gap, the light end at least 2:1 on the card). Over budget is the reserved danger colour and always comes
 * with an icon and words.
 */
const SPENT = 'bg-primary';
const WAITING = 'bg-[#84b9f3] dark:bg-[#1757ac]';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function Key({ swatch, label }: { swatch: string; label: string }) {
  return <span className="flex items-center gap-1.5"><span aria-hidden className={cn('inline-block size-2.5 rounded-sm', swatch)} />{label}</span>;
}

/**
 * A budget as a meter: what is spent, then what is waiting for approval, on a track that is the whole
 * budget. The line under it says the same in words, so nothing rests on colour alone.
 */
export function BudgetMeter({ budget: b, currency }: { budget: Budget; currency: string }) {
  const total = Math.max(b.amountCents, b.spentCents + b.pendingCents, 1);
  const over = b.spentCents > b.amountCents;
  const share = (c: number) => `${(c / total) * 100}%`;
  return (
    <div className="space-y-1.5">
      <div role="img" aria-label={`${moneyIn(b.spentCents, currency)} spent and ${moneyIn(b.pendingCents, currency)} waiting, of ${moneyIn(b.amountCents, currency)}`} className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-primary-subtle">
        {b.spentCents > 0 && <div className={cn('h-full rounded-full', over ? 'bg-destructive' : SPENT)} style={{ width: share(b.spentCents) }} />}
        {b.pendingCents > 0 && <div className={cn('h-full rounded-full', WAITING)} style={{ width: share(b.pendingCents) }} />}
      </div>
      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        <span>{moneyIn(b.spentCents, currency)} spent</span>
        {b.pendingCents > 0 && <span>{moneyIn(b.pendingCents, currency)} waiting</span>}
        {over && <span className="flex items-center gap-1 font-medium text-destructive"><Icon name="error" size={14} />Over by {moneyIn(b.spentCents - b.amountCents, currency)}</span>}
      </p>
    </div>
  );
}

/** Round tick steps (1, 2, 2.5, 5 × a power of ten) so the axis reads 0 / 500 / 1,000. */
function ticks(max: number) {
  if (max <= 0) return [0];
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(v);
  if (out[out.length - 1]! < max) out.push(out[out.length - 1]! + step);
  return out;
}
const compact = (cents: number, currency: string) => {
  const v = cents / 100;
  try {
    return v.toLocaleString(undefined, { style: 'currency', currency, notation: v >= 10000 ? 'compact' : 'standard', maximumFractionDigits: v >= 10000 ? 1 : 0 });
  } catch {
    return String(Math.round(v));
  }
};

/**
 * Spending by month as stacked columns (spent, then waiting), with the even monthly pace of the budget as
 * a dashed reference line. Each column shows its numbers on hover and keyboard focus, and the same
 * figures are in the table under it.
 */
export function MonthlySpend({ detail, currency }: { detail: BudgetDetail; currency: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const months = MONTHS.map((label, i) => {
    const m = detail.byMonth.find((x) => x.month === i + 1);
    return { label, spent: m?.spentCents ?? 0, pending: m?.pendingCents ?? 0 };
  });
  const pace = Math.round(detail.budget.amountCents / 12);
  const axis = ticks(Math.max(pace, ...months.map((m) => m.spent + m.pending)));
  const top = axis[axis.length - 1]! || 1;
  const pct = (c: number) => `${(c / top) * 100}%`;
  const H = 200;

  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <Key swatch={SPENT} label="Spent" />
        <Key swatch={WAITING} label="Waiting for approval" />
        <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block w-4 border-t-[1.5px] border-dashed border-muted-foreground" />Even pace, {moneyIn(pace, currency)} a month</span>
      </div>
      <div className="flex gap-2 pt-4">
        <div className="relative w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground" style={{ height: H }} aria-hidden>
          {axis.map((t) => <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: pct(t) }}>{compact(t, currency)}</span>)}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height: H }}>
          {axis.map((t) => <div key={t} aria-hidden className="absolute inset-x-0 border-t border-border" style={{ bottom: pct(t) }} />)}
          <div className="absolute inset-0 flex items-end">
            {months.map((m, i) => {
              const total = m.spent + m.pending;
              return (
                <button
                  key={m.label}
                  type="button"
                  className="group relative flex h-full flex-1 items-end justify-center outline-none focus-visible:bg-secondary/60"
                  aria-label={`${m.label}: ${moneyIn(m.spent, currency)} spent, ${moneyIn(m.pending, currency)} waiting`}
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                >
                  {total > 0 && (
                    <span className={cn('flex w-full max-w-6 flex-col-reverse gap-0.5 transition-opacity', hover !== null && hover !== i && 'opacity-60')} style={{ height: pct(total) }}>
                      {m.spent > 0 && <span className={cn('w-full', SPENT, m.pending === 0 && 'rounded-t')} style={{ height: `${(m.spent / total) * 100}%` }} />}
                      {m.pending > 0 && <span className={cn('w-full rounded-t', WAITING)} style={{ height: `${(m.pending / total) * 100}%` }} />}
                    </span>
                  )}
                  {hover === i && (
                    <span role="tooltip" className="pointer-events-none absolute bottom-full z-10 mb-1 w-max rounded-md border border-border bg-popover px-2.5 py-1.5 text-left text-xs shadow-md">
                      <span className="block font-medium text-foreground">{m.label}</span>
                      <span className="flex items-center gap-1.5"><span aria-hidden className="inline-block h-0.5 w-3 bg-primary" /><strong className="tabular-nums text-foreground">{moneyIn(m.spent, currency)}</strong><span className="text-muted-foreground">spent</span></span>
                      <span className="flex items-center gap-1.5"><span aria-hidden className={cn('inline-block h-0.5 w-3', WAITING)} /><strong className="tabular-nums text-foreground">{moneyIn(m.pending, currency)}</strong><span className="text-muted-foreground">waiting</span></span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {pace > 0 && (
            <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-muted-foreground" style={{ bottom: pct(pace) }}>
              <span className="absolute -top-5 right-0 bg-card px-1 text-xs text-muted-foreground">Pace {compact(pace, currency)}</span>
            </div>
          )}
        </div>
      </div>
      <div className="flex pl-16 text-xs text-muted-foreground" aria-hidden>
        {months.map((m) => <span key={m.label} className="flex-1 text-center">{m.label.slice(0, 1)}<span className="hidden sm:inline">{m.label.slice(1)}</span></span>)}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Show as a table</summary>
        <table className="mt-2 w-full max-w-md text-xs">
          <thead><tr className="text-muted-foreground"><th scope="col" className="py-1 text-left font-medium">Month</th><th scope="col" className="py-1 text-right font-medium">Spent</th><th scope="col" className="py-1 text-right font-medium">Waiting</th></tr></thead>
          <tbody className="tabular-nums">
            {months.map((m) => <tr key={m.label} className="border-t border-border"><th scope="row" className="py-1 text-left font-normal">{m.label}</th><td className="py-1 text-right">{moneyIn(m.spent, currency)}</td><td className="py-1 text-right">{moneyIn(m.pending, currency)}</td></tr>)}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** Where the money went, largest first: one bar a category with its amount at the tip. */
export function CategoryBars({ detail, currency }: { detail: BudgetDetail; currency: string }) {
  const list = [...detail.byCategory].sort((a, b) => b.spentCents - a.spentCents);
  const max = Math.max(1, ...list.map((c) => c.spentCents));
  if (list.length === 0) return <p className="text-sm text-muted-foreground">Nothing spent yet.</p>;
  return (
    <ul className="space-y-2.5" aria-label="Spent by category">
      {list.map((c) => (
        <li key={c.category} className="grid grid-cols-[8rem_minmax(0,1fr)] items-center gap-3 text-sm">
          <span className="truncate text-body" title={c.category}>{c.category}</span>
          <span className="flex items-center gap-2">
            <span aria-hidden className={cn('h-3 rounded-r', SPENT)} style={{ width: `${Math.max(1, (c.spentCents / max) * 100) * 0.8}%` }} />
            <span className="whitespace-nowrap tabular-nums text-foreground">{moneyIn(c.spentCents, currency)}</span>
            <span className="sr-only">, {c.count} expenses</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
