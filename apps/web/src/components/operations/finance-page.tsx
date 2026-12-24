'use client';

import { useState } from 'react';
import { Badge, Button, cn, DataList, EmptyState, Icon, Page, StatGroup, Tabs, TabsContent, TabsList, TabsTrigger } from '@company-brain/design-system';

import { ActionMenu, rows, StatusBadge, useAct, useDepartments, usePeople, useTab } from '@/components/records/parts';
import { FilesDialog } from '@/components/records/record-files';
import { RecordForm } from '@/components/records/record-form';
import { shortDate } from '@/lib/dates';
import { fromCents, money, toCents } from '@/lib/money';
import { budgets, decideExpense, expenses, EXPENSES_CSV, payExpense, requestExpense, saveBudget, type Budget, type Expense } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const TABS = ['expenses', 'budgets'] as const;
const YEAR = new Date().getFullYear();
const sum = (list: Expense[]) => money(list.reduce((n, e) => n + e.amountCents, 0));

/** Spent and waiting, against the budget. The words beside it say the same. */
function BudgetBar({ budget: b }: { budget: Budget }) {
  const share = (cents: number) => (b.amountCents ? Math.min(100, (cents / b.amountCents) * 100) : 0);
  const over = b.spentCents > b.amountCents;
  return (
    <div className="min-w-40 space-y-1">
      <span className={cn('text-xs', over ? 'font-medium text-destructive' : 'text-muted-foreground')}>
        {money(b.spentCents)} spent{b.pendingCents > 0 && `, ${money(b.pendingCents)} waiting`}
      </span>
      <div aria-hidden="true" className="flex h-1.5 overflow-hidden rounded-full bg-secondary">
        <div className={over ? 'bg-destructive' : 'bg-primary'} style={{ width: `${share(b.spentCents)}%` }} />
        <div className="bg-warning" style={{ width: `${Math.min(100 - share(b.spentCents), share(b.pendingCents))}%` }} />
      </div>
    </div>
  );
}

type Open = { what: 'expense' | 'budget' | 'decide' | 'receipts'; expense?: Expense; budget?: Budget; approve?: boolean };

/** Operations → Finance: expense claims with their receipts, and the budgets they come out of. */
export function FinancePage({ tab: initial }: { tab?: string } = {}) {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const [tab, setTab] = useTab(TABS, initial);
  const b = useData('budgets', () => budgets(), []);
  const e = useData('expenses', () => expenses(), []);
  const people = usePeople();
  const departments = useDepartments();
  const [open, setOpen] = useState<Open | null>(null);
  const act = useAct(e.reload, b.reload);
  const reload = async () => { await Promise.all([e.reload(), b.reload()]); };
  const all = rows(e.data);
  const list = rows(b.data);
  const mine = (x: Expense) => x.requesterId === me.user.membershipId;
  const close = () => setOpen(null);
  const x = open?.expense;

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
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="expenses">Expenses</TabsTrigger>
          <TabsTrigger value="budgets">Budgets</TabsTrigger>
        </TabsList>
        <TabsContent value="expenses">
          {e.error && <p role="alert" className="text-sm text-destructive">{e.error}</p>}
          <DataList
            label="Expenses"
            rows={all}
            rowKey={(i) => i.id}
            search={(i) => `${i.category} ${i.description} ${i.requesterName} ${i.budgetName ?? ''}`}
            filters={[{ key: 'status', label: 'Status', options: [{ value: 'pending', label: 'Waiting' }, { value: 'approved', label: 'Approved' }, { value: 'paid', label: 'Paid' }, { value: 'rejected', label: 'Declined' }], matches: (i, s) => i.status === s }]}
            columns={[
              { key: 'what', header: 'Expense', className: 'max-w-72', sort: (i) => i.category.toLowerCase(), cell: (i) => <><span className="block font-medium text-foreground">{i.category}</span>{i.description && <span className="block truncate text-xs text-muted-foreground">{i.description}</span>}</> },
              { key: 'who', header: 'Claimed by', sort: (i) => i.requesterName, cell: (i) => <><span className="block">{i.requesterName}</span><span className="block text-xs text-muted-foreground">{shortDate(i.requestedOn)}</span></> },
              { key: 'budget', header: 'Budget', sort: (i) => i.budgetName ?? null, cell: (i) => i.budgetName ?? '–' },
              {
                key: 'status',
                header: 'Status',
                className: 'max-w-60',
                sort: (i) => i.status,
                cell: (i) => (
                  <>
                    <span className="flex flex-wrap gap-1"><StatusBadge status={i.status} label={i.status === 'pending' ? 'Waiting' : i.status === 'rejected' ? 'Declined' : undefined} />{i.overBudget && i.status === 'pending' && <Badge variant="danger">Over budget</Badge>}</span>
                    {i.decisionNote && <span className="mt-1 block whitespace-normal text-xs text-muted-foreground">{i.decidedByName}: {i.decisionNote}</span>}
                  </>
                ),
              },
              { key: 'amount', header: 'Amount', align: 'right', sort: (i) => i.amountCents, cell: (i) => money(i.amountCents) },
              {
                key: 'actions',
                header: '',
                align: 'right',
                cell: (i) => (
                  <div className="flex justify-end gap-1">
                    {i.canDecide && <Button size="sm" aria-label={`Approve ${i.category} from ${i.requesterName}`} onClick={() => setOpen({ what: 'decide', expense: i, approve: true })}>Approve</Button>}
                    {i.canDecide && <Button size="sm" variant="outline" aria-label={`Decline ${i.category} from ${i.requesterName}`} onClick={() => setOpen({ what: 'decide', expense: i, approve: false })}>Decline</Button>}
                    {manager && i.status === 'approved' && <Button size="sm" variant="outline" aria-label={`Mark ${i.category} from ${i.requesterName} paid`} onClick={() => void act(() => payExpense(i.id))}>Mark paid</Button>}
                    <Button size="icon-sm" variant="ghost" aria-label={`Receipts for ${i.category} from ${i.requesterName}`} onClick={() => setOpen({ what: 'receipts', expense: i })}><Icon name="receipt_long" size={18} /></Button>
                  </div>
                ),
              },
            ]}
            empty={e.data && <EmptyState icon="receipt_long" title="No expenses yet" description="Paid for something for work? Claim it here and add the receipt." cta={{ label: 'Claim an expense', onClick: () => setOpen({ what: 'expense' }) }} />}
          />
        </TabsContent>
        <TabsContent value="budgets">
          {b.error && <p role="alert" className="text-sm text-destructive">{b.error}</p>}
          <DataList
            label="Budgets"
            rows={list}
            rowKey={(i) => i.id}
            search={(i) => `${i.name} ${i.ownerName}`}
            filters={[{ key: 'year', label: 'Year', options: [...new Set(list.map((i) => i.year))].sort((p, q) => q - p).map((y) => ({ value: String(y), label: String(y) })), matches: (i, y) => String(i.year) === y }]}
            columns={[
              { key: 'name', header: 'Budget', sort: (i) => i.name.toLowerCase(), cell: (i) => <><span className="block font-medium text-foreground">{i.name}</span><span className="block text-xs text-muted-foreground">{[i.year, departments.find((d) => d.value === i.departmentId)?.label].filter(Boolean).join(' · ')}</span></> },
              { key: 'owner', header: 'Owner', sort: (i) => i.ownerName, cell: (i) => i.ownerName },
              { key: 'use', header: 'Used', sort: (i) => (i.amountCents ? i.spentCents / i.amountCents : null), cell: (i) => <BudgetBar budget={i} /> },
              { key: 'amount', header: 'Budget', align: 'right', sort: (i) => i.amountCents, cell: (i) => money(i.amountCents) },
              { key: 'left', header: 'Left', align: 'right', sort: (i) => i.remainingCents, cell: (i) => <span className={i.remainingCents < 0 ? 'font-medium text-destructive' : 'font-medium text-foreground'}>{money(i.remainingCents)}</span> },
              { key: 'actions', header: '', align: 'right', cell: (i) => <ActionMenu label={`Actions for ${i.name}`} actions={[{ label: 'Edit', icon: 'edit', hidden: !manager, onSelect: () => setOpen({ what: 'budget', budget: i }) }]} /> },
            ]}
            empty={b.data && <EmptyState icon="savings" title="No budgets yet" description="A budget's owner decides the claims against it, and hears when it runs low." cta={manager ? { label: 'Add your first budget', onClick: () => setOpen({ what: 'budget' }) } : undefined} />}
          />
        </TabsContent>
      </Tabs>
      {open?.what === 'expense' && (
        <RecordForm
          title="New expense"
          description="Add the receipt from the list once it is sent."
          submitLabel="Send claim"
          fields={[
            { key: 'category', label: 'Category', required: true, maxLength: 40, half: true, placeholder: 'Travel' },
            { key: 'amount', label: 'Amount', type: 'money', required: true, half: true },
            { key: 'budgetId', label: 'Budget', type: 'select', options: [{ value: '', label: 'No budget' }, ...list.filter((i) => i.year === YEAR).map((i) => ({ value: i.id, label: `${i.name}, ${money(i.remainingCents)} left` }))], hint: 'Its owner decides the claim; without one, a manager does.' },
            { key: 'description', label: 'What was it for?', type: 'textarea', maxLength: 1000 },
          ]}
          onSubmit={async (v) => { await requestExpense({ budgetId: v.budgetId || null, amountCents: toCents(v.amount) ?? 0, category: v.category, description: v.description }); await reload(); }}
          onClose={close}
        />
      )}
      {open?.what === 'budget' && (
        <RecordForm
          title={open.budget ? 'Edit budget' : 'New budget'}
          submitLabel={open.budget ? 'Save' : 'Add budget'}
          initial={open.budget ? { name: open.budget.name, year: String(open.budget.year), amount: fromCents(open.budget.amountCents), ownerId: open.budget.ownerId, departmentId: open.budget.departmentId ?? '' } : { year: String(YEAR), ownerId: me.user.membershipId }}
          fields={[
            { key: 'name', label: 'Name', required: true, maxLength: 120 },
            { key: 'year', label: 'Year', type: 'number', required: true, min: 2000, max: 2200, half: true },
            { key: 'amount', label: 'Amount', type: 'money', required: true, half: true },
            { key: 'ownerId', label: 'Owner', type: 'select', required: true, options: people.options },
            { key: 'departmentId', label: 'Department', type: 'select', options: [{ value: '', label: 'No department' }, ...departments] },
          ]}
          onSubmit={async (v) => { await saveBudget(open.budget?.id ?? null, { name: v.name, year: Number(v.year), amountCents: toCents(v.amount) ?? 0, ownerId: v.ownerId, departmentId: v.departmentId || null }); await b.reload(); }}
          onClose={close}
        />
      )}
      {open?.what === 'decide' && x && (
        <RecordForm
          title={`${open.approve ? 'Approve' : 'Decline'} ${money(x.amountCents)} for ${x.category}`}
          description={`Claimed by ${x.requesterName}${x.budgetName ? ` from ${x.budgetName}` : ''}.${x.overBudget ? ' This goes over the budget.' : ''}`}
          submitLabel={open.approve ? 'Approve' : 'Decline'}
          fields={[{ key: 'note', label: open.approve ? 'Note' : 'Why not?', type: 'textarea', required: !open.approve, maxLength: 1000 }]}
          onSubmit={async (v) => { await decideExpense(x.id, !!open.approve, v.note); await reload(); }}
          onClose={close}
        />
      )}
      {open?.what === 'receipts' && x && <FilesDialog name={`Receipts for ${x.category}`} type="expense" id={x.id} canEdit={manager || (mine(x) && x.status === 'pending')} onClose={close} />}
    </Page>
  );
}
