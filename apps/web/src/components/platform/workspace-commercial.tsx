'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Dropdown,
  EmptyState,
  Field,
  FormRow,
  Input,
  List,
  ListRow,
  Section,
  StatGroup,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@company-brain/design-system';

import { shortDate } from '@/lib/dates';
import {
  cents,
  money,
  platform,
  sourceNames,
  stageNames,
  type LimitKind,
  type LimitState,
  type OverrideRow,
  type WorkspaceDetail,
} from '@/lib/platform';

import type { StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { useLoad } from './use-load';

type Then = (done: string, run: (reason: string) => Promise<unknown>) => (reason: string) => Promise<void>;
type Props = { ws: WorkspaceDetail; ask: (a: StaffAction) => void; then: Then };

const bytes = (n: number) => (n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
const limitNames: Record<string, string> = { seats: 'Seats', storage: 'Storage', ai: 'AI this month' };
const kindNames: Record<string, string> = { seats: 'Seats', storage_gb: 'Storage', ai_allowance_micros: 'AI allowance', feature: 'Feature' };

function figure(kind: string, n: number) {
  if (kind === 'storage') return bytes(n);
  if (kind === 'ai') return money(n);
  return String(n);
}

/** "3 of 10", with how full it is: warns at 80%, and at 100% the limit acts. */
function LimitRow({ l }: { l: LimitState }) {
  const share = l.limit ? l.used / l.limit : 0;
  return (
    <ListRow
      title={limitNames[l.kind] ?? l.kind}
      detail={l.limit == null ? `${figure(l.kind, l.used)} used · no limit` : `${figure(l.kind, l.used)} of ${figure(l.kind, l.limit)}`}
      meta={
        <>
          {l.limit != null && share >= 1 && <Badge variant="danger">Full</Badge>}
          {l.limit != null && share >= 0.8 && share < 1 && <Badge variant="warning">{Math.round(share * 100)}%</Badge>}
          <Badge variant="neutral">{sourceNames[l.source] ?? l.source}</Badge>
        </>
      }
    />
  );
}

function describeOverride(o: OverrideRow) {
  if (o.kind === 'feature') return `${o.feature} ${o.enabled ? 'on' : 'off'}`;
  if (o.kind === 'storage_gb') return `Storage ${o.amount} GB`;
  if (o.kind === 'ai_allowance_micros') return `AI allowance ${money(o.amount ?? 0)} a month`;
  return `${o.amount} seats`;
}

/** Overrides of one sort, newest first, with an End button for those still running. */
function Overrides({ ws, rows, canEnd, ask, then }: Props & { rows: OverrideRow[]; canEnd: boolean }) {
  if (rows.length === 0) return <EmptyState title="No overrides" description="This workspace follows its plan." />;
  return (
    <List aria-label="Overrides">
      {rows.map((o) => (
        <ListRow
          key={o.id}
          title={describeOverride(o)}
          detail={`${o.reason} · ${o.createdBy}, ${shortDate(o.createdAt)}`}
          meta={
            o.active ? (
              <Badge variant="info">{o.endsAt ? `Ends ${shortDate(o.endsAt)}` : 'No end date'}</Badge>
            ) : (
              <Badge variant="neutral">Ended {shortDate(o.endedAt ?? o.endsAt ?? o.createdAt)}</Badge>
            )
          }
          actions={
            canEnd &&
            o.active && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  ask({
                    title: `End this override`,
                    description: `${describeOverride(o)} stops now, and ${ws.name} goes back to what its plan gives.`,
                    confirmLabel: 'End override',
                    run: then('Override ended.', (reason) => platform.endOverride(ws.id, o, reason)),
                  })
                }
              >
                End
              </Button>
            )
          }
        />
      ))}
    </List>
  );
}

const endOfDay = (d: string) => (d ? `${d}T23:59:59Z` : null);

// ---- Plan and seats ---------------------------------------------------------------------------------

export function PlanTab({ ws, ask, then }: Props) {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => Promise.all([platform.entitlements(ws.id), platform.plans()]), [ws]);
  const [plan, setPlan] = useState(ws.plan);
  const [seats, setSeats] = useState(ws.seatLimit == null ? '' : String(ws.seatLimit));
  const [until, setUntil] = useState(ws.licenceExpiresAt?.slice(0, 10) ?? '');
  const [kind, setKind] = useState<LimitKind>('seats');
  const [amount, setAmount] = useState('');
  const [ends, setEnds] = useState('');
  if (!data) return <LoadState error={error} retry={reload} />;
  const [ent, plans] = data;
  const billing = may('BILLING_MANAGE');
  const after = (done: string, run: (reason: string) => Promise<unknown>) =>
    then(done, async (reason) => {
      await run(reason);
      await reload();
    });
  const choices = plans.filter((p) => !p.archived || p.key === ws.plan).map((p) => ({ value: p.key, label: p.archived ? `${p.name} (archived)` : p.name }));
  const amountValue = kind === 'ai_allowance_micros' ? Math.round(Number(amount) * 1_000_000) : Number(amount);
  const amountLabel = kind === 'seats' ? 'Seats' : kind === 'storage_gb' ? 'Storage (GB)' : 'AI a month ($)';

  return (
    <div className="space-y-8">
      {billing ? (
        <Section title="Plan and seats" description="Moving a workspace onto a plan takes the plan’s price today. The workspace sees the change in its own audit log.">
          <FormRow>
            <Field id="ws-plan" label="Plan" className="w-44">
              <Dropdown id="ws-plan" value={plan} options={choices} onChange={setPlan} />
            </Field>
            <Field id="ws-seats" label="Seats bought" className="w-28">
              <Input id="ws-seats" inputMode="numeric" placeholder="Plan’s" value={seats} onChange={(e) => setSeats(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field id="ws-until" label="Licence ends" className="w-44">
              <Input id="ws-until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
            </Field>
            <Button
              variant="secondary"
              onClick={() =>
                ask({
                  title: `Change ${ws.name}’s plan`,
                  description: `Plan ${plan}, ${seats ? `${seats} seats` : 'the plan’s seats'}, ${until ? `licence ends ${shortDate(until)}` : 'no end date'}.`,
                  confirmLabel: 'Save plan',
                  run: after(`${ws.name} updated.`, (reason) =>
                    platform.setPlan(ws.id, { plan, seatLimit: seats ? Number(seats) : null, licenceExpiresAt: endOfDay(until), reason }),
                  ),
                })
              }
            >
              Save plan
            </Button>
          </FormRow>
        </Section>
      ) : (
        <StatGroup
          stats={[
            { label: 'Plan', value: plans.find((p) => p.key === ws.plan)?.name ?? ws.plan },
            { label: 'Seats bought', value: ws.seatLimit == null ? 'Plan’s' : ws.seatLimit },
            { label: 'Licence ends', value: ws.licenceExpiresAt ? shortDate(ws.licenceExpiresAt) : 'No end date' },
          ]}
        />
      )}

      <Section title="Limits" description="Owners hear at 80% and at 100%. At 100% no one new joins, nothing new uploads and AI pauses; nothing stored is removed.">
        <List aria-label="Limits">
          {ent.limits.map((l) => (
            <LimitRow key={l.kind} l={l} />
          ))}
        </List>
      </Section>

      <Section title="Limit overrides" description="A higher limit for this workspace only. It ends by itself on its end date.">
        {billing && (
          <FormRow>
            <Field id="ov-kind" label="Limit" className="w-40">
              <Dropdown
                id="ov-kind"
                value={kind}
                options={[
                  { value: 'seats', label: 'Seats' },
                  { value: 'storage_gb', label: 'Storage' },
                  { value: 'ai_allowance_micros', label: 'AI allowance' },
                ]}
                onChange={(v) => setKind(v as LimitKind)}
              />
            </Field>
            <Field id="ov-amount" label={amountLabel} className="w-32">
              <Input id="ov-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
            </Field>
            <Field id="ov-ends" label="Ends (optional)" className="w-44">
              <Input id="ov-ends" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />
            </Field>
            <Button
              variant="secondary"
              disabled={!amount}
              onClick={() =>
                ask({
                  title: `Raise a limit for ${ws.name}`,
                  description: `${kindNames[kind]}: ${amount}${kind === 'storage_gb' ? ' GB' : ''}, ${ends ? `until ${shortDate(ends)}` : 'with no end date'}.`,
                  confirmLabel: 'Add override',
                  run: after('Override added.', async (reason) => {
                    await platform.overrideLimit(ws.id, kind, amountValue, endOfDay(ends), reason);
                    setAmount('');
                    setEnds('');
                  }),
                })
              }
            >
              Add override
            </Button>
          </FormRow>
        )}
        <Overrides ws={ws} ask={ask} then={after} rows={ent.overrides.filter((o) => o.kind !== 'feature')} canEnd={billing} />
      </Section>
    </div>
  );
}

// ---- Features ---------------------------------------------------------------------------------------

export function FeaturesTab({ ws, ask, then }: Props) {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => platform.entitlements(ws.id), [ws]);
  const [ends, setEnds] = useState('');
  if (!data) return <LoadState error={error} retry={reload} />;
  const editable = may('FLAGS_MANAGE');
  const after = (done: string, run: (reason: string) => Promise<unknown>) =>
    then(done, async (reason) => {
      await run(reason);
      await reload();
    });
  return (
    <div className="space-y-8">
      <Section
        title="Features"
        description="What this workspace can use, and what decided it: a switch for everyone, an override, a feature flag or the plan."
        actions={
          editable && (
            <Field id="ft-ends" label="Overrides end (optional)" className="w-48">
              <Input id="ft-ends" type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />
            </Field>
          )
        }
      >
        <List aria-label="Features">
          {data.features.map((f) => (
            <ListRow
              key={f.key}
              title={f.key}
              detail={f.description}
              meta={
                <>
                  <Badge variant={f.enabled ? 'success' : 'warning'} dot>
                    {f.enabled ? 'On' : 'Off'}
                  </Badge>
                  <Badge variant="neutral">{sourceNames[f.source] ?? f.source}</Badge>
                </>
              }
              actions={
                editable &&
                f.source !== 'kill' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      ask({
                        title: `Turn ${f.key} ${f.enabled ? 'off' : 'on'} for ${ws.name}`,
                        description: `This applies at once, for everyone in the workspace, ${ends ? `until ${shortDate(ends)}` : 'until someone ends it'}.`,
                        confirmLabel: f.enabled ? 'Turn off' : 'Turn on',
                        run: after(`${f.key} turned ${f.enabled ? 'off' : 'on'}.`, (reason) =>
                          platform.overrideFeature(ws.id, f.key, !f.enabled, endOfDay(ends), reason),
                        ),
                      })
                    }
                  >
                    Turn {f.enabled ? 'off' : 'on'}
                  </Button>
                )
              }
            />
          ))}
        </List>
      </Section>
      <Section title="Feature overrides">
        <Overrides ws={ws} ask={ask} then={after} rows={data.overrides.filter((o) => o.kind === 'feature')} canEnd={editable} />
      </Section>
    </div>
  );
}

// ---- Billing ----------------------------------------------------------------------------------------

export function BillingTab({ ws, ask, then }: Props) {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => platform.workspaceBilling(ws.id), [ws]);
  const [days, setDays] = useState('7');
  const [amount, setAmount] = useState('');
  if (!data) return <LoadState error={error} retry={reload} />;
  const billing = may('BILLING_MANAGE');
  const after = (done: string, run: (reason: string) => Promise<unknown>) =>
    then(done, async (reason) => {
      await run(reason);
      await reload();
    });
  const p = data.payment;
  const sub = data.subscription;
  return (
    <div className="space-y-8">
      <StatGroup
        stats={[
          { label: 'Seat price', value: data.seatPriceCents == null ? '–' : cents(data.seatPriceCents), sub: 'What this workspace pays a seat' },
          { label: 'Subscription', value: sub ? sub.status.replace('_', ' ') : 'None', sub: sub?.currentPeriodEnd ? `Renews ${shortDate(sub.currentPeriodEnd)}` : undefined },
          { label: 'Payment', value: stageNames[p.stage] ?? p.stage, sub: p.day != null ? `Day ${p.day} since it failed` : undefined },
          { label: 'Credits', value: cents(data.creditCents) },
        ]}
      />

      {p.stage !== 'none' && (
        <Section
          title="Late payment"
          description="Days 0 to 7: reminders. Days 8 to 21: read-only, so people can read, pay and export. From day 22: suspended. Paying restores full access at once."
        >
          <p className="text-sm text-muted-foreground">
            Failed {p.failedAt ? shortDate(p.failedAt) : '–'}
            {p.graceDays > 0 ? `, pushed back ${p.graceDays} ${p.graceDays === 1 ? "day" : "days"} by staff` : ''}.
          </p>
          {billing && (
            <FormRow>
              <Field id="pay-days" label="Push every step back by (days)" className="w-56">
                <Input id="pay-days" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
              </Field>
              <Button
                variant="secondary"
                disabled={!days}
                onClick={() =>
                  ask({
                    title: `Give ${ws.name} more time`,
                    description: `Every step moves ${days} days later. A workspace that is read-only or suspended for this payment may get full access back at once.`,
                    confirmLabel: 'Extend',
                    run: after('Extended.', (reason) => platform.extendPayment(ws.id, Number(days), reason)),
                  })
                }
              >
                Extend
              </Button>
            </FormRow>
          )}
        </Section>
      )}

      <Section title="Invoices">
        {data.invoices.length === 0 ? (
          <EmptyState title="No invoices" description="Paid invoices from the payment provider appear here." />
        ) : (
          <Table stack>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.invoices.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>{shortDate(i.createdAt)}</TableCell>
                  <TableCell>{i.description || '–'}</TableCell>
                  <TableCell className="capitalize">{i.status}</TableCell>
                  <TableCell className="text-right tabular-nums">{cents(i.amountCents)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section title="Credits" description="Goodwill credits towards the next invoices. They need a reason and can’t be changed once given.">
        {billing && (
          <FormRow>
            <Field id="credit-amount" label="Amount ($)" className="w-32">
              <Input id="credit-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
            </Field>
            <Button
              variant="secondary"
              disabled={!amount || Number(amount) <= 0}
              onClick={() =>
                ask({
                  title: `Give ${ws.name} a credit`,
                  description: `A credit of $${Number(amount).toFixed(2)}.`,
                  confirmLabel: 'Give credit',
                  run: after('Credit given.', async (reason) => {
                    await platform.credit(ws.id, Math.round(Number(amount) * 100), reason);
                    setAmount('');
                  }),
                })
              }
            >
              Give credit
            </Button>
          </FormRow>
        )}
        {data.credits.length === 0 ? (
          <EmptyState title="No credits" description="Credits given by the platform team appear here." />
        ) : (
          <List aria-label="Credits">
            {data.credits.map((c) => (
              <ListRow key={c.id} title={cents(c.amountCents)} detail={c.reason} meta={`${c.createdBy}, ${shortDate(c.createdAt)}`} />
            ))}
          </List>
        )}
      </Section>
    </div>
  );
}
