'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Button, cn, DataList, EmptyState, Heading, Icon, Page, Segmented, StatGroup, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@company-brain/design-system';

import { ActionMenu, rows, StatusBadge, useAct, useDepartments, usePeople } from '@/components/records/parts';
import { RecordForm } from '@/components/records/record-form';
import { shortDate } from '@/lib/dates';
import { fromCents, moneyIn, toCents } from '@/lib/money';
import { budgets, decideExpense, expenses, EXPENSES_CSV, financeSettings, saveBudget, type Budget, type Expense } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { BudgetMeter } from './budget-charts';
import { ExpenseDialog, PayExpenseDialog } from './expense-dialog';
import { TwoAmounts, useUrlTab } from './ops-parts';

const TABS = ['expenses', 'budgets'] as const;
const YEAR = new Date().getFullYear();
const EXPENSE_STATUS: Record<string, string> = { pending: 'Waiting', rejected: 'Declined' };

/** The categories claimed before, line by line, for the claim form to offer. */
export const categoriesOf = (list: Expense[]) => [...new Set(list.flatMap((x) => x.lines.map((l) => l.category)).filter((c) => c && c !== 'Several'))].sort((a, b) => a.localeCompare(b));

type Open = { what: 'expense' | 'budget' | 'decline' | 'pay'; expense?: Expense; budget?: Budget };

/**
 * Operations → Finance. Expenses with where each one is in its approvals, and budgets as cards that show
 * at a glance what is spent, what is waiting and what is left. Everything is totalled in the home currency.
 */
export function FinancePage({ tab: initial }: { tab?: string } = {}) {
  const me = useMe();
  const router = useRouter();
  const manager = can(me, 'org.manage');
  const [tab, setTab] = useUrlTab(TABS, initial);
  const settings = useData('finance-settings', () => financeSettings(), null);
  const home = settings.data?.homeCurrency ?? 'USD';
  const b = useData('budgets', () => budgets(), []);
  const e = useData('expenses', () => expenses(), []);
  const people = usePeople();
  const departments = useDepartments();
  const [open, setOpen] = useState<Open | null>(null);
  const act = useAct(e.reload, b.reload);
  const reload = async () => { await Promise.all([e.reload(), b.reload()]); };
  const all = rows(e.data);
  const list = rows(b.data);
  const years = [...new Set([YEAR, ...list.map((i) => i.year)])].sort((p, q) => q - p);
  const [year, setYear] = useState(String(YEAR));
  const shownBudgets = list.filter((i) => String(i.year) === year);
  const mine = (x: Expense) => x.requesterId === me.user.membershipId;
  const sum = (l: Expense[]) => moneyIn(l.reduce((n, x) => n + x.homeAmountCents, 0), home);
  const close = () => setOpen(null);
  const budgeted = shownBudgets.reduce((n, x) => n + x.amountCents, 0);
  const spent = shownBudgets.reduce((n, x) => n + x.spentCents, 0);

  return (
    <Page
      title="Finance"
      description="Claim what you spent for work, and see what is left in each budget."
      actions={
        <>
          {tab === 'expenses' && manager && <Button asChild size="sm" variant="outline"><a href={EXPENSES_CSV} download><Icon name="download" size={16} /> Export</a></Button>}
          {tab === 'expenses' && <Button size="sm" onClick={() => setOpen({ what: 'expense' })}><Icon name="add" size={16} /> New expense</Button>}
          {tab === 'budgets' && manager && <Button size="sm" onClick={() => setOpen({ what: 'budget' })}><Icon name="add" size={16} /> New budget</Button>}
        </>
      }
    >
      <Tabs value={tab} onValueChange={(t) => setTab(t as (typeof TABS)[number])}>
        <TabsList>
          <TabsTrigger value="expenses">Expenses</TabsTrigger>
          <TabsTrigger value="budgets">Budgets</TabsTrigger>
        </TabsList>
        <TabsContent value="expenses" className="space-y-6">
          {all.length > 0 && (
            <StatGroup
              stats={[
                { label: 'Waiting for your decision', value: all.filter((i) => i.canDecide).length, sub: sum(all.filter((i) => i.canDecide)) },
                { label: 'Your claims waiting', value: all.filter((i) => mine(i) && i.status === 'pending').length, sub: sum(all.filter((i) => mine(i) && i.status === 'pending')) },
                { label: 'Approved, not paid yet', value: all.filter((i) => i.status === 'approved').length, sub: sum(all.filter((i) => i.status === 'approved')) },
                { label: 'Paid', value: all.filter((i) => i.status === 'paid').length, sub: sum(all.filter((i) => i.status === 'paid')) },
              ]}
            />
          )}
          {e.error && <p role="alert" className="text-sm text-destructive">{e.error}</p>}
          <DataList
            label="Expenses"
            rows={all}
            rowKey={(i) => i.id}
            search={(i) => `${i.category} ${i.merchant} ${i.description} ${i.lines.map((l) => `${l.category} ${l.description}`).join(' ')} ${i.requesterName} ${i.budgetName ?? ''}`}
            filters={[
              { key: 'status', label: 'Status', options: [{ value: 'pending', label: 'Waiting' }, { value: 'approved', label: 'Approved' }, { value: 'paid', label: 'Paid' }, { value: 'rejected', label: 'Declined' }, { value: 'withdrawn', label: 'Withdrawn' }], matches: (i, s) => i.status === s },
              { key: 'who', label: 'Whose', options: [{ value: 'decide', label: 'Waiting for me' }, { value: 'mine', label: 'Mine' }], matches: (i, w) => (w === 'mine' ? mine(i) : i.canDecide) },
            ]}
            columns={[
              { key: 'what', header: 'Expense', className: 'max-w-72', sort: (i) => i.category.toLowerCase(), cell: (i) => <><Link href={`/operations/finance/expenses/${i.id}`} className="block font-medium text-foreground hover:underline">{i.category}</Link>{(i.merchant || i.description) && <span className="block truncate text-xs text-muted-foreground">{[i.merchant, i.lines.length > 1 ? `${i.lines.length} items` : i.description].filter(Boolean).join(' · ')}</span>}</> },
              { key: 'who', header: 'Claimed by', sort: (i) => i.requesterName, cell: (i) => <><span className="block">{i.requesterName}</span><span className="block text-xs text-muted-foreground">{shortDate(i.requestedOn)}</span></> },
              { key: 'budget', header: 'Budget', sort: (i) => i.budgetName ?? null, cell: (i) => (i.budgetId ? <Link href={`/operations/finance/budgets/${i.budgetId}`} className="hover:underline">{i.budgetName}</Link> : '–') },
              {
                key: 'status',
                header: 'Status',
                className: 'max-w-60',
                sort: (i) => i.status,
                cell: (i) => (
                  <>
                    <span className="flex flex-wrap gap-1"><StatusBadge status={i.status} label={EXPENSE_STATUS[i.status]} />{i.overBudget && i.status === 'pending' && <Badge variant="danger">Over budget</Badge>}</span>
                    {i.status === 'pending' && i.waitingOn && <span className="mt-1 block text-xs text-muted-foreground">With {i.waitingOn === 'owner' ? 'the budget owner' : i.waitingOn}</span>}
                  </>
                ),
              },
              { key: 'amount', header: 'Amount', align: 'right', sort: (i) => i.homeAmountCents, cell: (i) => <TwoAmounts cents={i.amountCents} currency={i.currency} homeCents={i.homeAmountCents} home={home} /> },
              {
                key: 'actions',
                header: '',
                align: 'right',
                cell: (i) => (
                  <div className="flex justify-end gap-1">
                    {i.canDecide && <Button size="sm" aria-label={`Approve ${i.category} from ${i.requesterName}`} onClick={() => void act(() => decideExpense(i.id, true), 'Approved.')}>Approve</Button>}
                    {i.canDecide && <Button size="sm" variant="secondary" aria-label={`Decline ${i.category} from ${i.requesterName}`} onClick={() => setOpen({ what: 'decline', expense: i })}>Decline</Button>}
                    {manager && i.status === 'approved' && <Button size="sm" variant="outline" aria-label={`Mark ${i.category} from ${i.requesterName} paid`} onClick={() => setOpen({ what: 'pay', expense: i })}>Mark paid</Button>}
                  </div>
                ),
              },
            ]}
            empty={e.data && <EmptyState icon="receipt_long" title="No expenses yet" description="Paid for something for work? Claim it here and add the receipt." cta={{ label: 'Claim an expense', onClick: () => setOpen({ what: 'expense' }) }} />}
          />
        </TabsContent>
        <TabsContent value="budgets" className="space-y-6">
          {b.error && <p role="alert" className="text-sm text-destructive">{b.error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {years.length > 1 ? <Segmented label="Year" value={year} onChange={setYear} options={years.map((y) => ({ value: String(y), label: String(y) }))} /> : <span />}
            {shownBudgets.length > 0 && <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">{moneyIn(spent, home)}</span> spent of {moneyIn(budgeted, home)} budgeted in {year}</p>}
          </div>
          {b.data && shownBudgets.length === 0 && <EmptyState icon="savings" title={`No budgets for ${year}`} description="A budget's owner decides the claims against it, and hears when it runs low." cta={manager ? { label: 'Add a budget', onClick: () => setOpen({ what: 'budget' }) } : undefined} />}
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {[...shownBudgets].sort((p, q) => q.spentCents / Math.max(1, q.amountCents) - p.spentCents / Math.max(1, p.amountCents)).map((i) => (
              <li key={i.id} className={cn('flex flex-col gap-3 rounded-lg border bg-card p-4', i.remainingCents < 0 ? 'border-destructive/50' : 'border-border')}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Heading as="h2" size="card" className="truncate"><Link href={`/operations/finance/budgets/${i.id}`} className="hover:underline">{i.name}</Link></Heading>
                    <p className="truncate text-xs text-muted-foreground">{[i.ownerName, departments.find((d) => d.value === i.departmentId)?.label].filter(Boolean).join(' · ')}</p>
                  </div>
                  <ActionMenu label={`Actions for ${i.name}`} actions={[{ label: 'Edit', icon: 'edit', hidden: !manager, onSelect: () => setOpen({ what: 'budget', budget: i }) }]} />
                </div>
                <div>
                  <p className={cn('font-display text-section font-semibold', i.remainingCents < 0 ? 'text-destructive' : 'text-foreground')}>{moneyIn(Math.abs(i.remainingCents), home)}</p>
                  <p className="text-xs text-muted-foreground">{i.remainingCents < 0 ? 'over' : 'left'} of {moneyIn(i.amountCents, home)}</p>
                </div>
                <BudgetMeter budget={i} currency={home} />
              </li>
            ))}
          </ul>
        </TabsContent>
      </Tabs>
      {open?.what === 'expense' && <ExpenseDialog budgets={list} home={home} categories={categoriesOf(all)} onClose={close} onSaved={async (x) => { toast('Claim sent.'); await reload(); router.push(`/operations/finance/expenses/${x.id}`); }} />}
      {open?.what === 'pay' && open.expense && <PayExpenseDialog expense={open.expense} onClose={close} onDone={reload} />}
      {open?.what === 'budget' && (
        <RecordForm
          title={open.budget ? 'Edit budget' : 'New budget'}
          description={`In ${home}.`}
          submitLabel={open.budget ? 'Save' : 'Add budget'}
          initial={open.budget ? { name: open.budget.name, year: String(open.budget.year), amount: fromCents(open.budget.amountCents), ownerId: open.budget.ownerId, departmentId: open.budget.departmentId ?? '' } : { year: year, ownerId: me.user.membershipId }}
          fields={[
            { key: 'name', label: 'Name', required: true, maxLength: 120 },
            { key: 'year', label: 'Year', type: 'number', required: true, min: 2000, max: 2200, half: true },
            { key: 'amount', label: 'Amount', type: 'money', required: true, half: true },
            { key: 'ownerId', label: 'Owner', type: 'person', required: true, people: people.pickable },
            { key: 'departmentId', label: 'Department', type: 'select', options: [{ value: '', label: 'No department' }, ...departments] },
          ]}
          onSubmit={async (v) => { await saveBudget(open.budget?.id ?? null, { name: v.name, year: Number(v.year), amountCents: toCents(v.amount) ?? 0, ownerId: v.ownerId, departmentId: v.departmentId || null }); await b.reload(); }}
          onClose={close}
        />
      )}
      {open?.what === 'decline' && open.expense && <DeclineExpense expense={open.expense} onClose={close} onDone={reload} />}
    </Page>
  );
}

/** Declining needs a reason, which the person who claimed it reads. */
export function DeclineExpense({ expense: x, onClose, onDone }: { expense: Expense; onClose: () => void; onDone: () => Promise<void> }) {
  return (
    <RecordForm
      title={`Decline ${moneyIn(x.amountCents, x.currency)} for ${x.category}`}
      description={`Claimed by ${x.requesterName}${x.budgetName ? ` from ${x.budgetName}` : ''}. They'll see your reason.`}
      submitLabel="Decline"
      fields={[{ key: 'note', label: 'Why not?', type: 'textarea', required: true, maxLength: 1000 }]}
      onSubmit={async (v) => { await decideExpense(x.id, false, v.note); await onDone(); }}
      onClose={onClose}
    />
  );
}

