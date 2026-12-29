'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import { Badge, Button, cn, EmptyState, Field, Icon, Page, Segmented, Textarea } from '@company-brain/design-system';

import { plural, rows, useAct } from '@/components/records/parts';
import { decideOrder, setInvoiceStatus } from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { moneyIn } from '@/lib/money';
import { approvalsInbox, decideExpense, decideLeave, financeSettings, type ApprovalItem } from '@/lib/operations';
import { useData } from '@/lib/use-data';

import { ApprovalSteps } from './ops-parts';

const KIND: Record<string, { label: string; icon: string }> = {
  leave: { label: 'Leave', icon: 'beach_access' },
  expense: { label: 'Expense', icon: 'receipt_long' },
  order: { label: 'Purchase order', icon: 'shopping_cart' },
  invoice: { label: 'Invoice', icon: 'request_quote' },
};

/** Approves or declines one item with the endpoint that owns it. An invoice declined is marked disputed. */
export function decideItem(item: Pick<ApprovalItem, 'kind' | 'id'>, approve: boolean, note?: string) {
  const why = note?.trim() || undefined;
  switch (item.kind) {
    case 'leave': return decideLeave(item.id, approve, why);
    case 'expense': return decideExpense(item.id, approve, why);
    case 'order': return decideOrder(item.id, approve, why);
    default: return setInvoiceStatus(item.id, approve ? 'approved' : 'disputed', why);
  }
}

/** The amount, in its own currency with the home amount beside it when they differ. */
export function ItemAmount({ item, home }: { item: Pick<ApprovalItem, 'amountCents' | 'currency' | 'homeAmountCents'>; home?: string }) {
  if (item.amountCents == null) return null;
  const foreign = item.currency && home && item.currency !== home && item.homeAmountCents != null;
  return (
    <span className="whitespace-nowrap text-sm font-medium tabular-nums text-foreground">
      {moneyIn(item.amountCents, item.currency)}
      {foreign && <span className="ml-1 font-normal text-muted-foreground">≈ {moneyIn(item.homeAmountCents!, home)}</span>}
    </span>
  );
}

/** One thing waiting for a decision, with Approve and Decline and an optional note. */
export function ApprovalRow({ item, home, onDone }: { item: ApprovalItem; home?: string; onDone: () => Promise<void> }) {
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState('');
  const act = useAct(onDone);
  const k = KIND[item.kind] ?? { label: item.kind, icon: 'help' };
  return (
    <li className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground"><Icon name={k.icon} size={20} /></span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <Link href={item.link} className="font-medium text-foreground hover:underline">{item.title}</Link>
            <Badge variant="neutral">{k.label}</Badge>
          </p>
          <p className="truncate text-sm text-muted-foreground">{item.detail}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>{shortDate(item.at)}</span>
            {item.steps.length > 1 && <ApprovalSteps steps={item.steps} compact />}
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <ItemAmount item={item} home={home} />
          {!declining && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" aria-label={`Decline ${item.title}`} onClick={() => setDeclining(true)}>Decline</Button>
              <Button size="sm" aria-label={`Approve ${item.title}`} onClick={() => void act(() => decideItem(item, true), 'Approved.')}>Approve</Button>
            </div>
          )}
        </div>
      </div>
      {declining && (
        <form className="mt-3 space-y-2 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); void act(() => decideItem(item, false, note), item.kind === 'invoice' ? 'Marked disputed.' : 'Declined.'); }}>
          <Field id={`why-${item.id}`} label="Why? (optional)" hint="The person who asked will see this."><Textarea id={`why-${item.id}`} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setDeclining(false)}>Cancel</Button>
            <Button type="submit" size="sm" variant="danger">{item.kind === 'invoice' ? 'Dispute' : 'Decline'}</Button>
          </div>
        </form>
      )}
    </li>
  );
}

type Filter = 'all' | 'leave' | 'expense' | 'order' | 'invoice';

/** Operations → Approvals: everything waiting for the person's decision in one list, newest first. */
export function ApprovalsPage() {
  const inbox = useData('ops-approvals', () => approvalsInbox(), []);
  const home = useData('finance-settings', () => financeSettings(), null).data?.homeCurrency;
  const [filter, setFilter] = useState<Filter>('all');
  const all = rows(inbox.data);
  const count = (k: Filter) => (k === 'all' ? all.length : all.filter((i) => i.kind === k).length);
  const shown = filter === 'all' ? all : all.filter((i) => i.kind === filter);
  const options = (['all', 'leave', 'expense', 'order', 'invoice'] as const)
    .filter((k) => k === 'all' || count(k) > 0)
    .map((k) => ({ value: k, label: `${k === 'all' ? 'All' : KIND[k]!.label} (${count(k)})` }));
  return (
    <Page title="Approvals" description="Leave, expenses, purchase orders and invoices waiting for your decision.">
      {inbox.error && <p role="alert" className="text-sm text-destructive">{inbox.error}</p>}
      {all.length > 0 && <Segmented label="Show" value={filter} options={options} onChange={setFilter} className="mb-4" />}
      {inbox.data && all.length === 0 && <EmptyState icon="task_alt" title="Nothing waits for you" description="When someone asks for leave, money or an order you approve, it shows up here." />}
      <ul className={cn('space-y-3', shown.length === 0 && 'hidden')} aria-label={`${plural(shown.length, 'approval')} waiting`}>
        {shown.map((i) => <ApprovalRow key={`${i.kind}-${i.id}`} item={i} home={home} onDone={inbox.reload} />)}
      </ul>
    </Page>
  );
}
