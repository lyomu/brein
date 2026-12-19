'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { cancelSubscription, getBilling, subscribe } from '@/lib/billing';
import { money } from '@/lib/operations';
import { useData } from '@/lib/use-data';

/** Administration → Billing: the plan, seats and invoices (ADR 0034). Only owners change anything. */
export function BillingPage() {
  const b = useData('billing', () => getBilling(), null);
  const [seats, setSeats] = useState('');
  const s = b.data;

  if (b.error) return <EmptyState icon="lock" title="Billing isn't available to you" description="It is for people who manage the workspace." />;
  if (!s) return <p className="p-4 text-xs text-muted-foreground">Loading…</p>;

  const act = async (f: () => Promise<unknown>, done: string) => {
    try { await f(); toast(done); void b.reload(); } catch (e) { toast(errorMessage(e)); }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Billing</h1></header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs text-foreground">
        <p>
          Plan: <strong>{s.plan}</strong> · status: {s.status.replace('_', ' ')} · {s.seatsUsed} people{s.seatsBilled != null ? ` of ${s.seatsBilled} seats` : ''}
          {s.monthlyCents > 0 ? ` · ${money(s.monthlyCents)} a month` : ''}
        </p>
        {s.status === 'past_due' && <p role="alert" className="text-destructive">The last payment didn’t go through. Update your payment details with your provider. Nothing is locked.</p>}
        {!s.configured && <p className="text-muted-foreground">Online billing isn’t set up on this install. Your operator sets the plan.</p>}
        {s.configured && s.canManage && (
          <section aria-label="Change plan" className="space-y-2">
            <ul className="space-y-1">
              {s.plans.map((p) => <li key={p.key}>{p.name}: {p.selfServe ? `${money(p.seatPriceCents)} per seat a month` : 'not self-serve'}. {p.summary}</li>)}
            </ul>
            <div className="flex flex-wrap items-end gap-2">
              <div><Label htmlFor="bill-seats">Seats</Label><Input id="bill-seats" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} /></div>
              {s.plans.filter((p) => p.selfServe).map((p) => (
                <Button key={p.key} size="sm" variant="outline" disabled={!seats} onClick={() => void act(() => subscribe(p.key, Number(seats)), `Switched to ${p.name}.`)}>Choose {p.name}</Button>
              ))}
              {(s.status === 'active' || s.status === 'past_due') && <Button size="sm" variant="danger" onClick={() => void act(() => cancelSubscription(), 'Subscription cancelled.')}>Cancel subscription</Button>}
            </div>
          </section>
        )}
        <section aria-label="Invoices">
          <h2 className="font-medium">Invoices</h2>
          {s.invoices.length === 0 ? <p className="text-muted-foreground">No invoices yet.</p> : <ul>{s.invoices.map((i) => <li key={i.id}>{new Date(i.createdAt).toLocaleDateString()} · {i.description || 'Invoice'} · {money(i.amountCents)} · {i.status}</li>)}</ul>}
        </section>
      </div>
    </div>
  );
}
