'use client';

import { useState } from 'react';
import { Badge, Button, Card, EmptyState, Field, Input, Page, Section, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn, toast } from '@company-brain/design-system';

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

const STATUS: Record<string, { label: string; variant: 'success' | 'warning' | 'neutral' | 'info' }> = {
  none: { label: 'Not subscribed', variant: 'neutral' },
  active: { label: 'Active', variant: 'success' },
  past_due: { label: 'Payment overdue', variant: 'warning' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
};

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

  const current = s.plans.find((p) => p.key === s.plan);
  const status = STATUS[s.status] ?? { label: 'Not subscribed', variant: 'neutral' as const };
  const seatPct = s.seatsBilled ? Math.min(100, (s.seatsUsed / s.seatsBilled) * 100) : 0;

  return (
    <Page title="Billing" description="Your plan, seats and invoices. Only owners change the plan.">
      <div className="max-w-4xl space-y-6 text-sm text-foreground">
        {(s.status === 'past_due' || s.paymentStage !== 'none') && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">{latePayment(s.paymentStage, s.paymentDay)}</p>
        )}

        <div className="grid gap-3 md:grid-cols-3">
          <Card className="space-y-2 p-4 md:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">Plan</p>
              <Badge variant={status.variant}>{status.label}</Badge>
            </div>
            <p className="text-2xl font-semibold text-foreground">{current?.name ?? s.plan}</p>
            {current?.summary && <p className="text-muted-foreground">{current.summary}</p>}
            <p className="text-muted-foreground">
              {s.monthlyCents > 0 ? `${money(s.monthlyCents)} a month` : 'No charge at the moment'}
              {s.currentPeriodEnd ? ` · renews ${new Date(s.currentPeriodEnd).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}
            </p>
          </Card>
          <Card className="space-y-2 p-4">
            <p className="text-sm text-muted-foreground">Seats</p>
            <p className="text-2xl font-semibold tabular-nums text-foreground">
              {s.seatsUsed}
              {s.seatsBilled != null && <span className="text-base font-normal text-muted-foreground"> of {s.seatsBilled}</span>}
            </p>
            {s.seatsBilled != null && (
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${s.seatsUsed} of ${s.seatsBilled} seats used`}>
                <div className={cn('h-full rounded-full', seatPct >= 100 ? 'bg-warning' : 'bg-primary')} style={{ width: `${seatPct}%` }} />
              </div>
            )}
            <p className="text-muted-foreground">{s.seatsBilled == null ? 'People in the workspace (guests are free).' : seatPct >= 100 ? 'Full: add seats to invite more people.' : 'Guests don’t use a seat.'}</p>
          </Card>
        </div>

        {!s.configured && <p className="text-muted-foreground">Online billing isn’t set up on this install. Your operator sets the plan.</p>}

        {s.plans.length > 0 && (
          <Section title="Plans">
            <ul className="grid gap-3 md:grid-cols-3">
              {s.plans.map((p) => (
                <li key={p.key}>
                  <Card className={cn('h-full space-y-2 p-4', p.key === s.plan && 'ring-2 ring-primary')}>
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-foreground">{p.name}</p>
                      {p.key === s.plan && <Badge variant="info">Current</Badge>}
                    </div>
                    <p className="text-muted-foreground">{p.selfServe ? `${money(p.seatPriceCents)} per seat a month` : 'Talk to us'}</p>
                    {p.aiAllowanceCents > 0 && <p className="text-xs text-muted-foreground">Includes {money(p.aiAllowanceCents)} of AI a month</p>}
                    <p className="text-xs text-muted-foreground">{p.summary}</p>
                    {s.configured && s.canManage && p.selfServe && p.key !== s.plan && (
                      <Button size="sm" variant="secondary" disabled={!seats} onClick={() => void act(() => subscribe(p.key, Number(seats)), `Switched to ${p.name}.`)}>
                        Choose {p.name}
                      </Button>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
            {s.configured && s.canManage && (
              <div className="flex flex-wrap items-end gap-4">
                <Field id="bill-seats" label="Seats to pay for" hint="Pick a number, then choose a plan.">
                  <Input id="bill-seats" inputMode="numeric" value={seats} onChange={(e) => setSeats(e.target.value)} className="w-32" />
                </Field>
                {(s.status === 'active' || s.status === 'past_due') && (
                  <Button size="sm" variant="danger" onClick={() => void act(() => cancelSubscription(), 'Subscription cancelled.')}>Cancel subscription</Button>
                )}
              </div>
            )}
          </Section>
        )}

        <Section title="Invoices">
          {s.invoices.length === 0 ? (
            <p className="text-muted-foreground">No invoices yet.</p>
          ) : (
            <Card>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.invoices.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell>{new Date(i.createdAt).toLocaleDateString()}</TableCell>
                      <TableCell>{i.description || 'Invoice'}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(i.amountCents)}</TableCell>
                      <TableCell><Badge variant={i.status === 'paid' ? 'success' : i.status === 'open' ? 'warning' : 'neutral'}>{i.status}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </Section>
      </div>
    </Page>
  );
}
