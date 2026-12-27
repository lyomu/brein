'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  FormRow,
  Icon,
  Input,
  Page,
  Section,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import {
  PROVIDER_NAME,
  cancelSubscription,
  changeSeats,
  checkout,
  getBilling,
  manageLink,
  saveContact,
  type BillingContact,
  type BillingInterval,
  type BillingStatus,
  type PlanInfo,
} from '@/lib/billing';
import { shortDate } from '@/lib/dates';
import { moneyIn } from '@/lib/money';
import { useData } from '@/lib/use-data';

/** What a late payment means today (ADR 0041): reminders for a week, then read-only, then suspended from day 22. */
function latePayment(stage: string, day: number | null | undefined) {
  const start = 'The last payment didn’t go through. Update the card or mobile-money number with your payment provider.';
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

const longDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/** Seat price for an interval: a year costs yearlyMonths months. */
const priceFor = (p: PlanInfo, interval: BillingInterval, yearlyMonths: number) => p.seatPriceCents * (interval === 'year' ? yearlyMonths : 1);

function Plans({ s, onDone }: { s: BillingStatus; onDone: () => void }) {
  const subscribed = s.status === 'active' || s.status === 'past_due';
  const [interval, setInterval] = useState<BillingInterval>(s.interval);
  const [seats, setSeats] = useState(String(Math.max(1, s.seatsUsed)));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const n = Number(seats);
  const okSeats = Number.isInteger(n) && n >= Math.max(1, s.seatsUsed);
  const saving = s.yearlyMonths < 12 ? `${12 - s.yearlyMonths} ${12 - s.yearlyMonths === 1 ? 'month' : 'months'} free` : null;

  const choose = async (p: PlanInfo) => {
    setBusy(p.key);
    setError(null);
    try {
      const r = await checkout(p.key, n, interval);
      if (r.url) {
        window.location.assign(r.url);
        return;
      }
      toast(`Switched to ${p.name}.`);
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section title="Plans" description={s.configured ? `Prices are per person a month, in ${s.currency}. You pay on ${PROVIDER_NAME[s.provider ?? 'rest']}'s secure page.` : undefined}>
      {s.configured && s.canManage && !subscribed && (
        <FormRow>
          <Field id="bill-seats" label="People to pay for" hint={`At least the ${s.seatsUsed} active now. Guests are free.`} className="w-48">
            <Input id="bill-seats" type="number" min={Math.max(1, s.seatsUsed)} value={seats} onChange={(e) => setSeats(e.target.value)} />
          </Field>
          <fieldset className="space-y-1.5">
            <legend className="text-sm font-medium text-foreground">Billed</legend>
            <div className="flex gap-1">
              {(['month', 'year'] as const).map((i) => (
                <Button key={i} size="sm" variant={interval === i ? 'primary' : 'secondary'} aria-pressed={interval === i} onClick={() => setInterval(i)}>
                  {i === 'month' ? 'Monthly' : 'Yearly'}
                </Button>
              ))}
            </div>
            {saving && <p className="text-xs text-muted-foreground">Yearly: {saving}.</p>}
          </fieldset>
        </FormRow>
      )}
      <ul className="grid gap-3 md:grid-cols-3">
        {s.plans.map((p) => {
          const current = p.key === s.plan && subscribed;
          const price = priceFor(p, interval, s.yearlyMonths);
          return (
            <li key={p.key}>
              <Card className={cn('flex h-full flex-col gap-2 p-4', current && 'ring-2 ring-primary')}>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-foreground">{p.name}</p>
                  {current && <Badge variant="info">Current</Badge>}
                </div>
                <p className="text-muted-foreground">
                  {p.selfServe ? `${moneyIn(price, s.currency)} per person ${interval === 'year' ? 'a year' : 'a month'}` : 'Talk to us'}
                </p>
                {p.selfServe && okSeats && !subscribed && (
                  <p className="text-xs text-muted-foreground">{moneyIn(price * n, s.currency)} {interval === 'year' ? 'a year' : 'a month'} for {n}</p>
                )}
                {p.aiAllowanceCents > 0 && <p className="text-xs text-muted-foreground">Includes {moneyIn(p.aiAllowanceCents, 'USD')} of AI a month</p>}
                <p className="flex-1 text-xs text-muted-foreground">{p.summary}</p>
                {s.configured && s.canManage && p.selfServe && !subscribed && (
                  <Button size="sm" disabled={!okSeats} loading={busy === p.key} onClick={() => void choose(p)}>
                    Choose {p.name}
                  </Button>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      {subscribed && s.canManage && <p className="text-xs text-muted-foreground">To move to another plan, cancel this one; it keeps working to the end of the paid period. Or talk to us and we’ll switch it.</p>}
      <FormError message={error} />
    </Section>
  );
}

function SeatsDialog({ s, onClose, onDone }: { s: BillingStatus; onClose: () => void; onDone: () => void }) {
  const [seats, setSeats] = useState(String(s.seatsBilled ?? s.seatsUsed));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = Number(seats);
  const more = s.seatsBilled != null && n > s.seatsBilled;
  const save = async () => {
    setBusy(true);
    try {
      await changeSeats(n);
      toast(more ? 'Seats added. The extra ones are charged for the rest of this period.' : 'Seats changed. The new number applies from the next payment.');
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change seats</DialogTitle>
          <DialogDescription>
            More seats are charged now, for what is left of this period, to the card or account on file. Fewer apply from the next payment. You need at least {s.seatsUsed}, one for each active person.
          </DialogDescription>
        </DialogHeader>
        <Field id="seat-count" label="Seats">
          <Input id="seat-count" type="number" min={Math.max(1, s.seatsUsed)} value={seats} onChange={(e) => setSeats(e.target.value)} className="w-32" />
        </Field>
        <FormError message={error} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!Number.isInteger(n) || n < Math.max(1, s.seatsUsed) || n === s.seatsBilled} loading={busy} onClick={() => void save()}>Change seats</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Contact({ s, onDone }: { s: BillingStatus; onDone: () => void }) {
  const [c, setC] = useState<BillingContact>(s.contact);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setC(s.contact), [s.contact]);
  const set = (k: keyof BillingContact, v: string) => setC((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(c) !== JSON.stringify(s.contact);
  const save = async () => {
    setBusy(true);
    try {
      await saveContact(c);
      setError(null);
      toast('Billing details saved.');
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Billing details" description="Who receipts go to, and the company name, address and tax number printed on them.">
      <Card className="space-y-4 p-4">
        <FormRow>
          <Field id="bc-name" label="Company name" className="min-w-48 flex-1"><Input id="bc-name" value={c.name ?? ''} maxLength={200} disabled={!s.canManage} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field id="bc-email" label="Billing email" className="min-w-48 flex-1"><Input id="bc-email" type="email" value={c.email ?? ''} disabled={!s.canManage} onChange={(e) => set('email', e.target.value)} /></Field>
        </FormRow>
        <Field id="bc-address" label="Address"><Textarea id="bc-address" rows={2} value={c.address ?? ''} maxLength={1000} disabled={!s.canManage} onChange={(e) => set('address', e.target.value)} /></Field>
        <FormRow>
          <Field id="bc-country" label="Country" hint="Two letters, e.g. KE" className="w-36"><Input id="bc-country" value={c.country ?? ''} maxLength={2} disabled={!s.canManage} onChange={(e) => set('country', e.target.value.toUpperCase())} /></Field>
          <Field id="bc-tax" label="Tax number (VAT or KRA PIN)" className="min-w-48 flex-1"><Input id="bc-tax" value={c.taxId ?? ''} maxLength={60} disabled={!s.canManage} onChange={(e) => set('taxId', e.target.value)} /></Field>
        </FormRow>
        {s.canManage && <div><Button variant="secondary" disabled={!dirty} loading={busy} onClick={() => void save()}>Save details</Button></div>}
        <FormError message={error} />
      </Card>
    </Section>
  );
}

/** Administration → Billing: the plan, seats, payment method, billing details and invoices (ADR 0034, ADR 0049). Only owners change anything. */
export function BillingPage() {
  const b = useData('billing', () => getBilling(), null);
  const back = useSearchParams()?.get('checkout') ?? null;
  const [seatsOpen, setSeatsOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [busy, setBusy] = useState(false);
  const s = b.data;

  // Back from the provider's page: the plan changes when its signed event arrives, usually within seconds.
  useEffect(() => {
    if (back !== 'done') return;
    toast('Payment received. Your plan updates in a moment.');
    let tries = 0;
    const t = window.setInterval(() => {
      tries += 1;
      void b.reload();
      if (tries >= 6) window.clearInterval(t);
    }, 3000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [back]);

  if (b.error) return <EmptyState icon="lock" title="Billing isn't available to you" description="It is for people who manage the workspace." />;
  if (!s) return <p className="p-4 text-xs text-muted-foreground">Loading…</p>;

  const reload = () => void b.reload();
  const current = s.plans.find((p) => p.key === s.plan);
  const status = STATUS[s.status] ?? STATUS.none!;
  const subscribed = s.status === 'active' || s.status === 'past_due';
  const seatPct = s.seatsBilled ? Math.min(100, (s.seatsUsed / s.seatsBilled) * 100) : 0;
  const provider = PROVIDER_NAME[s.provider ?? 'rest'];

  const manage = async () => {
    setBusy(true);
    try {
      window.location.assign((await manageLink()).url);
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  };

  const cancel = async () => {
    try {
      const r = await cancelSubscription();
      setCancelling(false);
      toast(r.cancelAtPeriodEnd && r.currentPeriodEnd ? `Cancelled. Everything keeps working until ${longDate(r.currentPeriodEnd)}.` : 'Subscription cancelled.');
      reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <Page title="Billing" description="Your plan, seats, payment method and invoices. Only owners change them.">
      <div className="max-w-4xl space-y-6 text-sm text-foreground">
        {(s.status === 'past_due' || s.paymentStage !== 'none') && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-destructive">{latePayment(s.paymentStage, s.paymentDay)}</p>
        )}
        {back === 'cancelled' && !subscribed && <p className="rounded-md bg-muted px-3 py-2 text-muted-foreground">The payment was cancelled. Nothing was charged.</p>}
        {s.pendingPlan && !subscribed && back === 'done' && <p className="rounded-md bg-muted px-3 py-2 text-muted-foreground">Waiting for {provider} to confirm the payment…</p>}

        <div className="grid gap-3 md:grid-cols-3">
          <Card className="space-y-2 p-4 md:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">Plan</p>
              <Badge variant={status.variant}>{s.cancelAtPeriodEnd ? 'Ends soon' : status.label}</Badge>
            </div>
            <p className="text-2xl font-semibold text-foreground">{current?.name ?? s.plan}</p>
            {current?.summary && <p className="text-muted-foreground">{current.summary}</p>}
            <p className="text-muted-foreground">
              {s.monthlyCents > 0 ? `${moneyIn(s.interval === 'year' ? s.monthlyCents * s.yearlyMonths : s.monthlyCents, s.currency)} ${s.interval === 'year' ? 'a year' : 'a month'}` : 'No charge at the moment'}
              {s.currentPeriodEnd && subscribed ? ` · ${s.cancelAtPeriodEnd ? 'ends' : 'renews'} ${longDate(s.currentPeriodEnd)}` : ''}
            </p>
            {current && current.aiAllowanceCents > 0 && <p className="text-xs text-muted-foreground">Includes {moneyIn(current.aiAllowanceCents, 'USD')} of AI a month (AI is priced in US dollars).</p>}
            {subscribed && s.canManage && !s.cancelAtPeriodEnd && (
              <div className="pt-1">
                <Button size="sm" variant="ghost" onClick={() => setCancelling(true)}>Cancel subscription</Button>
              </div>
            )}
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
            {subscribed && s.canManage && <Button size="sm" variant="secondary" onClick={() => setSeatsOpen(true)}>Change seats</Button>}
          </Card>
        </div>

        {subscribed && (
          <Section title="Payment method">
            <Card className="flex flex-wrap items-center gap-3 p-4">
              <Icon name="credit_card" size={20} className="text-muted-foreground" />
              <p className="min-w-0 flex-1">{s.paymentMethod ?? `Kept by ${provider}`}<span className="block text-xs text-muted-foreground">Payments are handled by {provider}; card details never reach Company Brain.</span></p>
              {s.canManage && s.provider !== 'rest' && <Button size="sm" variant="secondary" loading={busy} onClick={() => void manage()}>Manage with {provider}</Button>}
            </Card>
          </Section>
        )}

        {!s.configured && <p className="text-muted-foreground">Online billing isn’t set up on this install. Your operator sets the plan.</p>}

        {s.plans.length > 0 && <Plans s={s} onDone={reload} />}

        {(s.configured || s.contact.email) && <Contact s={s} onDone={reload} />}

        <Section title="Invoices">
          {s.invoices.length === 0 ? (
            <p className="text-muted-foreground">No invoices yet.</p>
          ) : (
            <Card>
              <Table stack>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead><span className="sr-only">Receipt</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.invoices.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell>{shortDate(i.createdAt)}</TableCell>
                      <TableCell>{i.description || 'Invoice'}</TableCell>
                      <TableCell className="text-right tabular-nums">{moneyIn(i.amountCents, i.currency)}</TableCell>
                      <TableCell><Badge variant={i.status === 'paid' ? 'success' : i.status === 'open' ? 'warning' : 'neutral'}>{i.status}</Badge></TableCell>
                      <TableCell>{i.invoiceUrl && <a href={i.invoiceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">View</a>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </Section>
      </div>

      {seatsOpen && <SeatsDialog s={s} onClose={() => setSeatsOpen(false)} onDone={() => { setSeatsOpen(false); reload(); }} />}
      <Dialog open={cancelling} onOpenChange={setCancelling}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel the subscription?</DialogTitle>
            <DialogDescription>
              {s.currentPeriodEnd && s.status === 'active'
                ? `It won’t renew. Everything keeps working until ${longDate(s.currentPeriodEnd)}, then the workspace goes back to the free trial limits.`
                : 'It ends now, and the workspace goes back to the free trial limits.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelling(false)}>Keep it</Button>
            <Button variant="danger" onClick={() => void cancel()}>Cancel subscription</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
