'use client';

import Link from '@/lib/nav';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn, Icon } from '@company-brain/design-system';

import { compact } from '@/components/charts';
import { errorMessage } from '@/lib/api';

/** Loads data for a key; while a new key loads, the last result stays so the charts don't jump. */
export function useDashboard<T>(key: string | null, load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const loader = useRef(load);
  loader.current = load;
  const latest = useRef(0);
  const reload = useCallback(async () => {
    if (key === null) return;
    const ticket = ++latest.current;
    setLoading(true);
    try {
      const value = await loader.current();
      if (ticket !== latest.current) return;
      setData(value);
      setError(null);
    } catch (e) {
      if (ticket !== latest.current) return;
      setError(errorMessage(e));
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [key]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading };
}

/**
 * A headline number with its change against the period before, e.g. "12 · ↑ 3 vs previous 30 days".
 * The arrow and the words carry the direction; the colour only says whether that is good.
 */
export function Headline({ label, value, text, before, upIsGood = true, href, hint }: {
  label: string;
  value: number;
  text?: string;
  before?: number;
  upIsGood?: boolean;
  href?: string;
  hint?: string;
}) {
  const diff = before === undefined ? null : value - before;
  const good = diff === null || diff === 0 ? null : (diff > 0) === upIsGood;
  const shown = text ?? compact(value);
  return (
    <div className="min-w-0 px-4 py-3 first:pl-0">
      <p className="truncate text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold text-foreground">
        {href ? <Link href={href} className="hover:underline" aria-label={`${label}: ${shown}`}>{shown}</Link> : shown}
      </p>
      {diff !== null ? (
        <p className={cn('flex items-center gap-0.5 text-xs', good === null ? 'text-muted-foreground' : good ? 'text-success' : 'text-destructive')}>
          <Icon name={diff > 0 ? 'arrow_upward' : diff < 0 ? 'arrow_downward' : 'remove'} size={14} />
          {diff === 0 ? 'Same as' : `${compact(Math.abs(diff))} ${diff > 0 ? 'more than' : 'fewer than'}`} the period before
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function HeadlineRow({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 divide-border border-y border-border sm:grid-cols-4 sm:divide-x">{children}</div>;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "14 Dec" for a day; "w/c 14 Dec" for a week. */
export function dayLabel(iso: string, weekly = false) {
  const [, m, d] = iso.split('-').map(Number);
  return `${weekly ? 'w/c ' : ''}${d} ${MONTHS[(m ?? 1) - 1]}`;
}

/** "Dec" for a month key (2026-12), with the year when the range spans two. */
export function monthLabel(key: string, withYear: boolean) {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]}${withYear ? ` ${String(y).slice(2)}` : ''}`;
}

export function money(cents: number, currency: string) {
  const v = cents / 100;
  try {
    return v.toLocaleString(undefined, { style: 'currency', currency, notation: Math.abs(v) >= 10000 ? 'compact' : 'standard', maximumFractionDigits: Math.abs(v) >= 10000 ? 1 : 0 });
  } catch {
    return compact(v);
  }
}
