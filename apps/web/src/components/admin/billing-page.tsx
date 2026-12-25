'use client';

import { useState } from 'react';
import { Button, EmptyState, Field, Heading, Input, Page, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { cancelSubscription, getBilling, subscribe } from '@/lib/billing';
import { money } from '@/lib/money';
import { useData } from '@/lib/use-data';

/** What a late payment means today (ADR 0041): reminders for a week, then read-only, then suspended from day 22. */
function latePayment(stage: string, day: number | null | undefined) {
  const start = 'The last payment didn’t go through. Update your payment details with your provider.';
  if (stage === 'read_only') return `${start} Until it is settled the workspace is read-only: everyone can still sign in, read and export, but not change anything. It is suspended from day 22.`;
  const left = day == null ? null : Math.max(0, 8 - day);
  return `${start} Nothing is locked yet${left != null ? `; the workspace becomes read-only in ${left === 1 ? '1 day' : `${left} days`}` : ''}.`;
}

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
    <Page title="Billing"><div className="space-y-6 text-sm text-foreground">
        <p>
          Plan: <strong>{s.plan}</strong> · status: {s.status.replace('_', ' ')} · {s.seatsUsed} people{s.seatsBilled != null ? ` of ${s.seatsBilled} seats` : ''}
          {s.monthlyCents > 0 ? ` · ${money(s.monthlyCents)} a month` : ''}
        </p>
        {(s.status === 'past_due' || s.paymentStage !== 'none') && <p role="alert" className="text-destructive">{latePayment(s.paymentStage, s.paymentDay)}</p>}
        {!s.configured && <p className="text-muted-foreground">Online billing isn’t set up on this install. Your operator sets the plan.</p>}
        {s.configured && s.canManage && (
          <section aria-label="Change plan" className="space-y-5">
            <ul className="space-y-1">
              {s.plans.map((p) => <li key={p.key}>{p.name}: {p.selfServe ? `${money(p.seatPriceCents)} per seat a month` : 'not self-serve'}. {p.summary}</li>)}
            </ul>
            <div className="flex flex-wrap items-end gap-4">
              <Field id="bill-seats" label="Seats"><Input id="bill-seats" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} /></Field>
              {s.plans.filter((p) => p.selfServe).map((p) => (
                <Button key={p.key} size="sm" variant="outline" disabled={!seats} onClick={() => void act(() => subscribe(p.key, Number(seats)), `Switched to ${p.name}.`)}>Choose {p.name}</Button>
              ))}
              {(s.status === 'active' || s.status === 'past_due') && <Button size="sm" variant="danger" onClick={() => void act(() => cancelSubscription(), 'Subscription cancelled.')}>Cancel subscription</Button>}
            </div>
          </section>
        )}
        <section aria-label="Invoices">
          <Heading size="section">Invoices</Heading>
          {s.invoices.length === 0 ? <p className="text-muted-foreground">No invoices yet.</p> : <ul>{s.invoices.map((i) => <li key={i.id}>{new Date(i.createdAt).toLocaleDateString()} · {i.description || 'Invoice'} · {money(i.amountCents)} · {i.status}</li>)}</ul>}
        </section>
      </div>
    </Page>
  );
}
