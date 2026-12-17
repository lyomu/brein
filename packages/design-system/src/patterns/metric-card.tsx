import * as React from 'react';

import { cn } from '../lib/utils';
import { Card } from '../ui/card';
import { Icon } from '../ui/icon';

const tones = {
  primary: 'bg-primary-subtle text-primary',
  success: 'bg-success-subtle text-success',
  warning: 'bg-warning-subtle text-warning',
  danger: 'bg-destructive-subtle text-destructive',
  info: 'bg-info-subtle text-info',
} as const;

export interface MetricCardProps {
  label: string;
  value: React.ReactNode;
  /** e.g. `+12%`. */
  trend?: string;
  /** Direction of the trend. Whether it is good is `trendPositive`. */
  trendDirection?: 'up' | 'down';
  /** Defaults to `trendDirection === 'up'`. Set false when up is bad (e.g. overdue tasks). */
  trendPositive?: boolean;
  /** Material Symbols name. */
  icon?: string;
  tone?: keyof typeof tones;
  /** Secondary note, e.g. `vs last week`. */
  sub?: string;
  className?: string;
}

export function MetricCard({
  label,
  value,
  trend,
  trendDirection = 'up',
  trendPositive,
  icon,
  tone = 'primary',
  sub,
  className,
}: MetricCardProps) {
  const positive = trendPositive ?? trendDirection === 'up';
  return (
    <Card className={className}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        {icon && (
          <span className={cn('flex size-8 items-center justify-center rounded-lg', tones[tone])}>
            <Icon name={icon} size={18} />
          </span>
        )}
      </div>
      <p className="font-display text-sm font-bold text-foreground">{value}</p>
      {(trend || sub) && (
        <div className="mt-1 flex items-center gap-1.5">
          {trend && (
            <span
              className={cn(
                'inline-flex items-center gap-0.5 text-xs font-medium',
                positive ? 'text-success-subtle-foreground' : 'text-destructive-subtle-foreground',
              )}
            >
              <Icon name={trendDirection === 'up' ? 'trending_up' : 'trending_down'} size={14} />
              <span className="sr-only">{trendDirection === 'up' ? 'Up' : 'Down'}</span>
              {trend}
            </span>
          )}
          {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
        </div>
      )}
    </Card>
  );
}
