'use client';

import { useState } from 'react';
import { Button, cn, DataList, Dropdown, EmptyState, FormRow, Icon, Section, StatGroup } from '@company-brain/design-system';

import { exportUrl, spending, type Spending } from '@/lib/business';
import { useHomeCurrency } from '@/components/operations/ops-parts';
import { moneyIn } from '@/lib/money';
import { useData } from '@/lib/use-data';

type Line = Spending['byVendor'][number];
const THIS_YEAR = new Date().getFullYear();
const YEARS = [THIS_YEAR + 1, THIS_YEAR, THIS_YEAR - 1, THIS_YEAR - 2].map((y) => ({ value: y, label: String(y) }));
const monthName = (m: number) => new Date(2000, m - 1, 1).toLocaleDateString('en-GB', { month: 'short' });

/** How much of a budget is ordered. The text says it too, so the bar is only a picture of it. */
function BudgetUse({ line }: { line: Line }) {
  const home = useHomeCurrency();
  if (!line.budgetCents) return <span className="text-muted-foreground">No budget</span>;
  const percent = Math.round((line.orderedCents / line.budgetCents) * 100);
  return (
    <div className="min-w-32 space-y-1">
      <span className={cn('text-xs', percent > 100 ? 'font-medium text-destructive' : 'text-muted-foreground')}>{percent}% of {moneyIn(line.budgetCents, home)}</span>
      <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-secondary">
        <div className={cn('h-full rounded-full', percent > 100 ? 'bg-destructive' : percent >= 80 ? 'bg-warning' : 'bg-primary')} style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
    </div>
  );
}

function Lines({ title, label, lines, budget }: { title: string; label: string; lines: Line[]; budget?: boolean }) {
  const home = useHomeCurrency();
  return (
    <Section title={title}>
      <DataList
        label={title}
        rows={lines}
        rowKey={(l) => l.id ?? l.name}
        columns={[
          { key: 'name', header: label, sort: (l) => l.name.toLowerCase(), cell: (l) => <span className="font-medium text-foreground">{l.name}</span> },
          ...(budget ? [{ key: 'budget', header: 'Budget ordered', sort: (l: Line) => (l.budgetCents ? l.orderedCents / l.budgetCents : null), cell: (l: Line) => <BudgetUse line={l} /> }] : []),
          { key: 'ordered', header: 'Ordered', align: 'right', sort: (l) => l.orderedCents, cell: (l) => moneyIn(l.orderedCents, home) },
          { key: 'invoiced', header: 'Invoiced', align: 'right', sort: (l) => l.invoicedCents, cell: (l) => moneyIn(l.invoicedCents, home) },
          { key: 'paid', header: 'Paid', align: 'right', sort: (l) => l.paidCents, cell: (l) => moneyIn(l.paidCents, home) },
        ]}
        empty={<p className="text-sm text-muted-foreground">Nothing this year.</p>}
      />
    </Section>
  );
}

/** Procurement → Spending: orders and invoices of one year by cost centre, department, vendor and month. */
export function SpendingView() {
  const home = useHomeCurrency();
  const [year, setYear] = useState(THIS_YEAR);
  const s = useData(`spending-${year}`, () => spending(year), null as Spending | null);
  const d = s.data?.year === year ? s.data : null;
  return (
    <div className="space-y-6">
      <FormRow>
        <Dropdown aria-label="Year" className="w-28" value={year} onChange={(y) => setYear(Number(y))} options={YEARS} />
        <p className="flex-1 self-center text-sm text-muted-foreground">From approved orders and the invoices received. Expense claims are under Finance.</p>
        <Button asChild size="sm" variant="outline"><a href={exportUrl('spending', year)} download><Icon name="download" size={16} /> Export</a></Button>
      </FormRow>
      {s.error && <p role="alert" className="text-sm text-destructive">{s.error}</p>}
      {d && d.orderedCents === 0 && d.invoicedCents === 0 && <EmptyState icon="payments" title={`Nothing spent in ${year}`} description="Approved orders and invoices show up here." />}
      {d && (d.orderedCents > 0 || d.invoicedCents > 0) && (
        <>
          <StatGroup stats={[{ label: 'Ordered', value: moneyIn(d.orderedCents, home) }, { label: 'Invoiced', value: moneyIn(d.invoicedCents, home) }, { label: 'Paid', value: moneyIn(d.paidCents, home) }, { label: 'Still to pay', value: moneyIn(d.invoicedCents - d.paidCents, home) }]} />
          <Lines title="By cost centre" label="Cost centre" lines={d.byCostCentre} budget />
          <Lines title="By department" label="Department" lines={d.byDepartment} budget />
          <Lines title="By vendor" label="Vendor" lines={d.byVendor} />
          <Section title="By month">
            <DataList
              label="By month"
              rows={d.byMonth.filter((m) => m.invoicedCents > 0)}
              rowKey={(m) => String(m.month)}
              columns={[
                { key: 'month', header: 'Month', cell: (m) => <span className="font-medium text-foreground">{monthName(m.month)}</span> },
                { key: 'invoiced', header: 'Invoiced', align: 'right', cell: (m) => moneyIn(m.invoicedCents, home) },
                { key: 'paid', header: 'Paid', align: 'right', cell: (m) => moneyIn(m.paidCents, home) },
              ]}
              empty={<p className="text-sm text-muted-foreground">No invoices this year.</p>}
            />
          </Section>
        </>
      )}
    </div>
  );
}
