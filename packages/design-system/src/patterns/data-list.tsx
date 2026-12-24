'use client';

import * as React from 'react';

import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { Dropdown, type DropdownOption } from '../ui/dropdown';
import { Icon } from '../ui/icon';
import { Input } from '../ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';

export interface DataColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  /** What to sort by. Leave out for a column that cannot be sorted. */
  sort?: (row: T) => string | number | null;
  align?: 'left' | 'right';
  className?: string;
}

export interface DataFilter<T> {
  key: string;
  label: string;
  options: readonly DropdownOption[];
  matches: (row: T, value: string) => boolean;
}

export interface DataListProps<T> {
  /** Names the table for screen readers. */
  label: string;
  rows: readonly T[];
  rowKey: (row: T) => string;
  columns: readonly DataColumn<T>[];
  /** The words a search looks through. Leave out to have no search box. */
  search?: (row: T) => string;
  searchPlaceholder?: string;
  filters?: readonly DataFilter<T>[];
  initialSort?: { key: string; desc?: boolean };
  /** Shown when there are no rows at all. */
  empty?: React.ReactNode;
  className?: string;
}

/** A table with search, filters and sortable columns, for lists already in memory. */
function DataList<T>({ label, rows, rowKey, columns, search, searchPlaceholder = 'Search', filters = [], initialSort, empty, className }: DataListProps<T>) {
  const [q, setQ] = React.useState('');
  const [chosen, setChosen] = React.useState<Record<string, string>>({});
  const [sort, setSort] = React.useState<{ key: string; desc: boolean } | null>(initialSort ? { key: initialSort.key, desc: !!initialSort.desc } : null);

  if (rows.length === 0) return <>{empty}</>;

  const words = q.trim().toLowerCase();
  let shown = rows.filter(
    (r) => (!words || !search || search(r).toLowerCase().includes(words)) && filters.every((f) => !chosen[f.key] || f.matches(r, chosen[f.key]!)),
  );
  const by = sort && columns.find((c) => c.key === sort.key)?.sort;
  if (by) {
    shown = [...shown].sort((a, b) => {
      const x = by(a);
      const y = by(b);
      if (x === y) return 0;
      if (x === null) return 1; // empty values last, whichever way it is sorted
      if (y === null) return -1;
      const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.desc ? -order : order;
    });
  }
  const filtered = !!words || Object.values(chosen).some(Boolean);

  return (
    <div data-slot="data-list" className={cn('space-y-3', className)}>
      {(search || filters.length > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {search && (
            <div className="relative w-full sm:w-64">
              <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" aria-label={`Search ${label.toLowerCase()}`} placeholder={searchPlaceholder} className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
          {filters.map((f) => (
            <Dropdown
              key={f.key}
              aria-label={f.label}
              className="w-auto min-w-40"
              value={chosen[f.key] ?? ''}
              options={[{ value: '', label: `${f.label}: all` }, ...f.options]}
              onChange={(v) => setChosen((c) => ({ ...c, [f.key]: v }))}
            />
          ))}
          <span role="status" className="ml-auto text-xs text-muted-foreground">
            {filtered ? `${shown.length} of ${rows.length}` : `${rows.length} in total`}
          </span>
        </div>
      )}
      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-border px-4 py-10 text-center text-muted-foreground">
          <p>Nothing matches.</p>
          <Button size="sm" variant="secondary" onClick={() => { setQ(''); setChosen({}); }}>Clear search and filters</Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <Table aria-label={label}>
            <TableHeader>
              <TableRow>
                {columns.map((c) => {
                  const active = sort?.key === c.key;
                  return (
                    <TableHead key={c.key} scope="col" className={cn('px-4', c.align === 'right' && 'text-right', c.className)} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}>
                      {c.sort ? (
                        <button
                          type="button"
                          className="inline-flex cursor-pointer items-center gap-1 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={() => setSort(active ? { key: c.key, desc: !sort.desc } : { key: c.key, desc: false })}
                        >
                          {c.header}
                          {active && <Icon name={sort.desc ? 'arrow_downward' : 'arrow_upward'} size={14} />}
                        </button>
                      ) : (
                        c.header
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => (
                <TableRow key={rowKey(r)}>
                  {columns.map((c) => (
                    <TableCell key={c.key} className={cn('px-4', c.align === 'right' && 'text-right tabular-nums', c.className)}>
                      {c.cell(r)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

export { DataList };
