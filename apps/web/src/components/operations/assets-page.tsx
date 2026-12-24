'use client';

import { useState } from 'react';
import {
  Button,
  Dropdown,
  EmptyState,
  Field,
  Input,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { assets, budgets, decideExpense, expenses, licences, money, requestExpense } from '@/lib/operations';
import { useData } from '@/lib/use-data';

const arr = <T,>(v: T[] | null) => (Array.isArray(v) ? v : []);

/** Operations → Assets and finance: assets, licence seats, budgets and expense requests. */
export function AssetsPage({ initialTab = 'assets' }: { initialTab?: 'assets' | 'finance' }) {
  const a = useData('assets', () => assets(), []);
  const l = useData('licences', () => licences(), []);
  const b = useData('budgets', () => budgets(), []);
  const e = useData('expenses', () => expenses(), []);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [budgetId, setBudgetId] = useState('');

  async function ask(ev: React.FormEvent) {
    ev.preventDefault();
    try {
      await requestExpense({ budgetId: budgetId || undefined, amountCents: Math.round(Number(amount) * 100), category });
      setAmount('');
      setCategory('');
      void e.reload();
      void b.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  const decide = async (id: string, approve: boolean) => {
    try {
      await decideExpense(id, approve);
      void e.reload();
      void b.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  };

  return (
    <Page title="Assets and finance">
        <Tabs defaultValue={initialTab}>
          <TabsList>
            <TabsTrigger value="assets">Assets and licences</TabsTrigger>
            <TabsTrigger value="finance">Budgets and expenses</TabsTrigger>
          </TabsList>
          <TabsContent value="assets">
            {arr(a.data).length === 0 && arr(l.data).length === 0 && <EmptyState icon="inventory_2" title="Nothing assigned to you" description="Managers record assets and licences; you see what's yours." />}
            <ul className="text-sm text-foreground">{arr(a.data).map((x) => <li key={x.id}>{x.name} ({x.tag}), {x.status.replace('_', ' ')}{x.assignedName ? `, with ${x.assignedName}` : ''}</li>)}</ul>
            <ul className="mt-2 text-sm text-foreground">{arr(l.data).map((x) => <li key={x.id}>{x.name}: {x.seatsUsed} of {x.seats} seats{x.renewsOn ? `, renews ${x.renewsOn}` : ''}</li>)}</ul>
          </TabsContent>
          <TabsContent value="finance">
            <ul className="text-sm text-foreground">
              {arr(b.data).map((x) => <li key={x.id}>{x.name} {x.year}: {money(x.remainingCents)} left of {money(x.amountCents)} (owner {x.ownerName}, {money(x.pendingCents)} pending)</li>)}
            </ul>
            <form onSubmit={ask} className="mt-3 flex flex-wrap items-end gap-4">
              <Field id="exp-amount" label="Amount"><Input id="exp-amount" type="number" min="0.01" step="0.01" value={amount} onChange={(ev) => setAmount(ev.target.value)} /></Field>
              <Field id="exp-cat" label="Category"><Input id="exp-cat" value={category} onChange={(ev) => setCategory(ev.target.value)} /></Field>
              <Field id="exp-budget" label="Budget">
                <Dropdown id="exp-budget" className="w-auto min-w-40" value={budgetId} onChange={(v) => setBudgetId(v)} options={[{ value: '', label: 'None' }, ...arr(b.data).map((x) => ({ value: x.id, label: x.name }))]} />
              </Field>
              <Button type="submit" size="sm" disabled={!amount || !category.trim()}>Request expense</Button>
            </form>
            <ul className="mt-3 divide-y divide-border text-sm">
              {arr(e.data).map((x) => (
                <li key={x.id} className="flex items-center gap-2 py-1">
                  <span className="flex-1 text-foreground">{x.requesterName}: {x.category} {money(x.amountCents)}{x.budgetName ? ` from ${x.budgetName}` : ''}, {x.status}{x.overBudget ? ' (over budget)' : ''}</span>
                  {x.canDecide && <Button size="sm" onClick={() => void decide(x.id, true)}>Approve</Button>}
                  {x.canDecide && <Button size="sm" variant="outline" onClick={() => void decide(x.id, false)}>Decline</Button>}
                </li>
              ))}
            </ul>
          </TabsContent>
        </Tabs>
      </Page>
  );
}
