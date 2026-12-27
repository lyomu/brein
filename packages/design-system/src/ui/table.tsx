'use client';

import * as React from 'react';

import { cn } from '../lib/utils';

/**
 * Gives every body cell the text of its column heading as `data-label`, so a stacked table can show
 * "Status: Open" on a phone. Follows rows as they are added, removed or re-rendered.
 */
function useStackLabels(ref: React.RefObject<HTMLTableElement | null>, on: boolean) {
  React.useLayoutEffect(() => {
    const table = ref.current;
    if (!on || !table) return;
    const label = () => {
      const heads = [...table.querySelectorAll(':scope > thead > tr:last-child > th')].map((th) => th.textContent?.trim() ?? '');
      for (const row of table.querySelectorAll(':scope > tbody > tr')) {
        let col = 0;
        for (const cell of row.children) {
          const text = heads[col] ?? '';
          if (!cell.hasAttribute('data-label') || cell.getAttribute('data-label-auto') === '1') {
            cell.setAttribute('data-label', text);
            cell.setAttribute('data-label-auto', '1');
          }
          col += Number((cell as HTMLTableCellElement).colSpan) || 1;
        }
      }
    };
    label();
    if (typeof MutationObserver === 'undefined') return;
    const watch = new MutationObserver(label);
    watch.observe(table, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [ref, on]);
}

/**
 * A data table. With `stack`, each row becomes a card on a phone: the first cell is the title, the rest read
 * "Heading: value" (labels come from the column headings; set `data-label` on a cell to override, or `""` to
 * hide one). Wide tables without `stack` scroll sideways.
 */
function Table({ className, stack = false, ...props }: React.ComponentProps<'table'> & { stack?: boolean }) {
  const ref = React.useRef<HTMLTableElement>(null);
  useStackLabels(ref, stack);
  return (
    <div data-slot="table-container" className="relative w-full overflow-x-auto">
      <table ref={ref} data-slot="table" data-stack={stack ? '' : undefined} className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return <thead data-slot="table-header" className={cn('[&_tr]:border-b', className)} {...props} />;
}

function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return <tbody data-slot="table-body" className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn('border-t bg-muted font-medium [&>tr]:last:border-b-0', className)}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return (
    <tr
      data-slot="table-row"
      className={cn('border-b border-border transition-colors hover:bg-muted data-[state=selected]:bg-primary-subtle', className)}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        'h-10 whitespace-nowrap px-3 text-left align-middle text-xs font-medium text-muted-foreground [&:has([role=checkbox])]:pr-0',
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return (
    <td
      data-slot="table-cell"
      className={cn('whitespace-nowrap px-3 py-2.5 align-middle text-body [&:has([role=checkbox])]:pr-0', className)}
      {...props}
    />
  );
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return <caption data-slot="table-caption" className={cn('mt-4 text-sm text-muted-foreground', className)} {...props} />;
}

export { useStackLabels };
export { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow };
