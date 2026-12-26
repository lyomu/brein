'use client';

import { useState } from 'react';
import { cn, Icon } from '@company-brain/design-system';

/** One part of a whole. `tone` names a status colour (reserved for states) or a categorical slot. */
export interface Segment {
  key: string;
  name: string;
  value: number;
  tone: 'good' | 'warning' | 'critical' | 'neutral' | number;
  icon?: string;
}

const STATUS: Record<string, string> = { good: '#0aac23', warning: '#fbb315', critical: '#dc3c3d', neutral: 'var(--color-muted-foreground)' };
const fill = (t: Segment['tone']) => (typeof t === 'number' ? `var(--series-${t})` : STATUS[t]!);
const ink = (t: Segment['tone']) => (t === 'warning' || t === 4 ? '#0b0b0b' : '#ffffff');

/**
 * One whole split into parts (goal health, requests on time vs late): a tall 28px bar, each part its own
 * block with its share printed inside when it fits. The legend below names every part with an icon, so
 * a status never rests on colour alone; hover and focus give each part's number and share.
 */
export function SegmentBar({ segments, summary, onSelect }: { segments: Segment[]; summary: string; onSelect?: (key: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (total === 0) return <p className="text-sm text-muted-foreground">Nothing to show yet.</p>;
  const share = (v: number) => Math.round((v / total) * 100);
  return (
    <figure className="space-y-2">
      <div role="img" aria-label={summary} className="flex h-7 w-full gap-0.5">
        {segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <button
              key={s.key}
              type="button"
              title={`${s.name}: ${s.value} (${share(s.value)}%)`}
              aria-label={`${s.name}: ${s.value}, ${share(s.value)}%`}
              className={cn('flex min-w-1 items-center overflow-hidden rounded px-1.5 text-xs font-medium transition-opacity focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', hover && hover !== s.key && 'opacity-70', !onSelect && 'cursor-default')}
              style={{ width: `${(s.value / total) * 100}%`, background: fill(s.tone), color: ink(s.tone) }}
              onMouseEnter={() => setHover(s.key)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(s.key)}
              onBlur={() => setHover(null)}
              onClick={() => onSelect?.(s.key)}
            >
              {s.value / total >= 0.12 && <span className="tabular-nums">{share(s.value)}%</span>}
            </button>
          ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {segments.map((s) => (
          <li key={s.key} className={cn('flex items-center gap-1.5', hover === s.key && 'text-foreground')}>
            {s.icon ? <Icon name={s.icon} size={14} style={{ color: fill(s.tone) }} /> : <span aria-hidden className="size-2.5 rounded-sm" style={{ background: fill(s.tone) }} />}
            {s.name} <strong className="font-medium text-foreground tabular-nums">{s.value}</strong>
          </li>
        ))}
      </ul>
    </figure>
  );
}
