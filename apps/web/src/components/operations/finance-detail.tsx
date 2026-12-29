'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import { Badge, Button, DataList, EmptyState, Icon, Page, Section, StatGroup, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, toast } from '@company-brain/design-system';

import { Facts, RecordLayout, rows, StatusBadge, useAct } from '@/components/records/parts';
import { RecordFiles } from '@/components/records/record-files';
import { shortDate } from '@/lib/dates';
import { moneyIn } from '@/lib/money';
import { budgets, decideExpense, getBudget, getExpense, withdrawExpense, type BudgetDetail, type ExpenseDetail } from '@/lib/operations';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { BudgetMeter, CategoryBars, MonthlySpend } from './budget-charts';
import { ExpenseDialog, PayExpenseDialog } from './expense-dialog';
import { categoriesOf, DeclineExpense } from './finance-page';
import { ApprovalSteps, TwoAmounts, useHomeCurrency } from './ops-parts';

const EXPENSE_STATUS: Record<string, string> = { pending: 'Waiting', rejected: 'Declined' };
const financeCrumb = (label: string, tab: string) => <Link href={`/operations/finance?tab=${tab}`} className="hover:underline">{label}</Link>;

/**
 * One expense: what it was and what it cost (in its own currency and the home one, with the rate), the
 * receipts, and its approval chain step by step with the buttons for whoever decides next.
 */
export function ExpensePage({ id }: { id: string }) {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const home = useHomeCurrency();
  const d = useData(`expense-${id}`, () => getExpense(id), null as ExpenseDetail | null);
  const act = useAct(d.reload);
  const [open, setOpen] = useState<'decline' | 'edit' | 'resubmit' | 'pay' | null>(null);
  const b = useData(open === 'edit' || open === 'resubmit' ? 'budgets' : null, () => budgets(), []);
  const crumb = financeCrumb('Expenses', 'expenses');
  if (!d.data) return <Page title={d.error ? 'Expense' : 'Loading…'} breadcrumb={crumb}>{d.error && <p role="alert" className="text-sm text-destructive">{d.error}</p>}</Page>;
  const x = d.data.expense;
  const mine = x.requesterId === me.user.membershipId;
  const foreign = x.currency !== home;

  return (
    <Page
      title={`${x.merchant || x.category}, ${moneyIn(x.amountCents, x.currency)}`}
      breadcrumb={crumb}
      description={<span className="flex flex-wrap items-center gap-2">Claimed by {x.requesterName} on {shortDate(x.requestedOn)}<StatusBadge status={x.status} label={EXPENSE_STATUS[x.status]} />{x.overBudget && x.status === 'pending' && <Badge variant="danger">Over budget</Badge>}</span>}
      actions={
        <div className="flex gap-2">
          {x.canDecide && <Button size="sm" variant="secondary" onClick={() => setOpen('decline')}>Decline</Button>}
          {x.canDecide && <Button size="sm" onClick={() => void act(() => decideExpense(id, true), 'Approved.')}>Approve</Button>}
          {manager && x.status === 'approved' && <Button size="sm" variant="outline" onClick={() => setOpen('pay')}>Mark paid</Button>}
          {x.canResubmit && <Button size="sm" onClick={() => setOpen('resubmit')}><Icon name="send" size={16} /> Change and send again</Button>}
          {x.canEdit && <Button size="sm" variant="outline" onClick={() => setOpen('edit')}><Icon name="edit" size={16} /> Edit</Button>}
          {x.canEdit && <Button size="sm" variant="ghost" onClick={() => { if (window.confirm('Withdraw this claim? It stays on record but won\'t be decided or paid.')) void act(() => withdrawExpense(id), 'Claim withdrawn.'); }}>Withdraw</Button>}
        </div>
      }
    >
      <RecordLayout
        aside={
          <>
            <Section title="Approvals" size="card">
              {d.data.steps.length ? <ApprovalSteps steps={d.data.steps} /> : <p className="text-sm text-muted-foreground">{x.decidedByName ? `${x.status === 'rejected' ? 'Declined' : 'Approved'} by ${x.decidedByName}.` : 'No approvals recorded.'}</p>}
              {x.decisionNote && <p className="mt-3 rounded-md bg-secondary px-3 py-2 text-sm"><span className="text-xs text-muted-foreground">{x.decidedByName ?? 'Note'}</span><br />{x.decisionNote}</p>}
            </Section>
            {x.paidAt && <Section title="Paid" size="card"><p className="text-sm text-foreground">{shortDate(x.paidAt)}{x.paymentReference && <span className="block text-muted-foreground">Reference {x.paymentReference}</span>}</p></Section>}
          </>
        }
      >
        <Section title="Details">
          <Facts
            items={[
              ...(x.spentOn ? [{ label: 'Spent on', value: shortDate(x.spentOn) }] : []),
              ...(x.merchant ? [{ label: 'Where', value: x.merchant }] : []),
              { label: 'Amount', value: <TwoAmounts cents={x.amountCents} currency={x.currency} homeCents={x.homeAmountCents} home={home} /> },
              ...(x.taxCents > 0 ? [{ label: 'Tax included', value: moneyIn(x.taxCents, x.currency) }] : []),
              ...(foreign ? [{ label: 'Rate', value: `1 ${x.currency} = ${x.fxRate} ${home}, when it was claimed` }] : []),
              { label: 'Budget', value: x.budgetId ? <Link href={`/operations/finance/budgets/${x.budgetId}`} className="hover:underline">{x.budgetName}</Link> : 'No budget' },
              ...(x.description ? [{ label: 'Note', value: <span className="whitespace-pre-wrap">{x.description}</span> }] : []),
            ]}
          />
        </Section>
        <Section title="What it was for">
          <Table stack>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Tax in it</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {x.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>{l.category}</TableCell>
                  <TableCell className="whitespace-normal">{l.description || '–'}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.taxCents ? moneyIn(l.taxCents, x.currency) : '–'}</TableCell>
                  <TableCell className="text-right tabular-nums">{moneyIn(l.amountCents, x.currency)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
        <RecordFiles type="expense" id={id} title="Receipts" canEdit={manager || (mine && (x.canEdit || x.canResubmit))} />
      </RecordLayout>
      {open === 'decline' && <DeclineExpense expense={x} onClose={() => setOpen(null)} onDone={d.reload} />}
      {open === 'pay' && <PayExpenseDialog expense={x} onClose={() => setOpen(null)} onDone={d.reload} />}
      {(open === 'edit' || open === 'resubmit') && (
        <ExpenseDialog expense={x} resubmit={open === 'resubmit'} budgets={rows(b.data)} home={home} categories={categoriesOf([x])} onClose={() => setOpen(null)} onSaved={async () => { toast(open === 'resubmit' ? 'Sent again for a decision.' : 'Saved. Its approvals start again.'); await d.reload(); }} />
      )}
    </Page>
  );
}

/** One budget: the figures, a meter, spending month by month against the even pace, by category, and its expenses. */
export function BudgetPage({ id }: { id: string }) {
  const home = useHomeCurrency();
  const d = useData(`budget-${id}`, () => getBudget(id), null as BudgetDetail | null);
  const crumb = financeCrumb('Budgets', 'budgets');
  if (!d.data) return <Page title={d.error ? 'Budget' : 'Loading…'} breadcrumb={crumb}>{d.error && <p role="alert" className="text-sm text-destructive">{d.error}</p>}</Page>;
  const b = d.data.budget;
  const list = rows(d.data.expenses);
  return (
    <Page title={b.name} breadcrumb={crumb} description={`${b.year} · owned by ${b.ownerName} · in ${home}`}>
      <div className="space-y-8">
        <StatGroup
          stats={[
            { label: 'Budget', value: moneyIn(b.amountCents, home) },
            { label: 'Spent', value: moneyIn(b.spentCents, home), sub: b.amountCents ? `${Math.round((b.spentCents / b.amountCents) * 100)}% of the budget` : undefined },
            { label: 'Waiting for approval', value: moneyIn(b.pendingCents, home) },
            { label: b.remainingCents < 0 ? 'Over' : 'Left', value: <span className={b.remainingCents < 0 ? 'text-destructive' : undefined}>{moneyIn(Math.abs(b.remainingCents), home)}</span> },
          ]}
        />
        <BudgetMeter budget={b} currency={home} />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Section title={`By month, ${b.year}`}><MonthlySpend detail={d.data} currency={home} /></Section>
          <Section title="By category"><CategoryBars detail={d.data} currency={home} /></Section>
        </div>
        <Section title="Expenses">
          <DataList
            label="Expenses"
            rows={list}
            rowKey={(x) => x.id}
            search={(x) => `${x.category} ${x.description} ${x.requesterName}`}
            columns={[
              { key: 'what', header: 'Expense', className: 'max-w-72', sort: (x) => x.category.toLowerCase(), cell: (x) => <><Link href={`/operations/finance/expenses/${x.id}`} className="block font-medium text-foreground hover:underline">{x.category}</Link>{x.description && <span className="block truncate text-xs text-muted-foreground">{x.description}</span>}</> },
              { key: 'who', header: 'Claimed by', sort: (x) => x.requesterName, cell: (x) => x.requesterName },
              { key: 'when', header: 'Date', sort: (x) => x.requestedOn, cell: (x) => shortDate(x.requestedOn) },
              { key: 'status', header: 'Status', sort: (x) => x.status, cell: (x) => <StatusBadge status={x.status} label={EXPENSE_STATUS[x.status]} /> },
              { key: 'amount', header: 'Amount', align: 'right', sort: (x) => x.homeAmountCents, cell: (x) => <TwoAmounts cents={x.amountCents} currency={x.currency} homeCents={x.homeAmountCents} home={home} /> },
            ]}
            empty={<EmptyState icon="receipt_long" title="Nothing claimed yet" description="Expenses claimed against this budget show up here." />}
          />
        </Section>
      </div>
    </Page>
  );
}
