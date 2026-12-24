import * as React from 'react';

import { cn } from '../lib/utils';

/** Rows in a bordered surface with a line between them. */
function List({ className, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul data-slot="list" className={cn('divide-y divide-border overflow-hidden rounded-lg border border-border bg-card text-sm', className)} {...props} />
  );
}

export interface ListRowProps extends Omit<React.ComponentProps<'li'>, 'title'> {
  /** An icon, avatar or checkbox before the text. */
  leading?: React.ReactNode;
  /** The main line. Leave out `title` and pass children for a custom row with the same spacing. */
  title?: React.ReactNode;
  /** The quieter second line. */
  detail?: React.ReactNode;
  /** Status, date or figure at the right. */
  meta?: React.ReactNode;
  /** Buttons at the far right. */
  actions?: React.ReactNode;
}

/** One row. Its height, padding and gaps are the same on every screen. */
function ListRow({ leading, title, detail, meta, actions, className, children, ...props }: ListRowProps) {
  return (
    <li data-slot="list-row" className={cn('flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5', className)} {...props}>
      {leading && <span className="flex shrink-0 items-center">{leading}</span>}
      {title !== undefined && (
        <div className="min-w-0 flex-1 basis-40">
          <div className="truncate text-foreground">{title}</div>
          {detail && <div className="truncate text-xs text-muted-foreground">{detail}</div>}
        </div>
      )}
      {children}
      {meta && <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">{meta}</div>}
      {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </li>
  );
}

export interface Stat {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
}

/** A row of figures, each with its label. */
function StatGroup({ stats, className, ...props }: Omit<React.ComponentProps<'dl'>, 'children'> & { stats: readonly Stat[] }) {
  return (
    <dl data-slot="stat-group" className={cn('grid grid-cols-2 gap-3 md:grid-cols-4', className)} {...props}>
      {stats.map((s) => (
        <div key={s.label} className="flex flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
          <dt className="text-xs text-muted-foreground">{s.label}</dt>
          <dd className="m-0 font-display text-section font-semibold tabular-nums text-foreground">{s.value}</dd>
          {s.sub && <dd className="m-0 text-xs text-muted-foreground">{s.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

export { List, ListRow, StatGroup };
