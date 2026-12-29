'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import {
  Badge,
  Button,
  CheckField,
  Checkbox,
  Dropdown,
  EmptyState,
  Field,
  FormRow,
  Input,
  List,
  ListRow,
  Page,
  Section,
  StatGroup,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { shortDate } from '@/lib/dates';
import { cents, money, platform, stageNames, type FlagRow, type PlanBody, type PlanRow } from '@/lib/platform';

import { ActionDialog, type StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { useLoad } from './use-load';

/** Runs a change, says so, and loads the page again. */
function useChange(reload: () => Promise<void>) {
  return (done: string, run: (reason: string) => Promise<unknown>) => async (reason: string) => {
    await run(reason);
    toast.success(done);
    await reload();
  };
}

const dollars = (s: string) => (s.trim() === '' ? null : Math.round(Number(s) * 100));
const whole = (s: string) => (s.trim() === '' ? null : Number(s));

// ---- Plans ------------------------------------------------------------------------------------------

type Draft = { key: string; name: string; summary: string; price: string; seats: string; storage: string; ai: string; selfServe: boolean; archived: boolean; features: Record<string, string> };

const draftOf = (p: PlanRow | null): Draft => ({
  key: p?.key ?? '',
  name: p?.name ?? '',
  summary: p?.summary ?? '',
  price: p ? (p.seatPriceCents / 100).toFixed(2) : '0',
  seats: p?.seatLimit == null ? '' : String(p.seatLimit),
  storage: p?.storageGb == null ? '' : String(p.storageGb),
  ai: p?.aiAllowanceMicros == null ? '' : (p.aiAllowanceMicros / 1_000_000).toFixed(2),
  selfServe: p?.selfServe ?? false,
  archived: p?.archived ?? false,
  features: Object.fromEntries(Object.entries(p?.features ?? {}).map(([k, v]) => [k, v ? 'on' : 'off'])),
});

const bodyOf = (d: Draft, position: number): PlanBody => ({
  name: d.name.trim(),
  summary: d.summary.trim(),
  seatPriceCents: dollars(d.price) ?? 0,
  seatLimit: whole(d.seats),
  storageGb: whole(d.storage),
  aiAllowanceMicros: d.ai.trim() === '' ? null : Math.round(Number(d.ai) * 1_000_000),
  selfServe: d.selfServe,
  archived: d.archived,
  position,
  features: Object.fromEntries(Object.entries(d.features).filter(([, v]) => v !== 'plan').map(([k, v]) => [k, v === 'on'])),
});

/** The plan catalogue. A price change reaches a workspace only when it is next put on the plan. */
export function PlansPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => Promise.all([platform.plans(), platform.features()]));
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(draftOf(null));
  const [action, setAction] = useState<StaffAction | null>(null);
  const change = useChange(reload);
  const editable = may('BILLING_MANAGE');

  if (!data) {
    return (
      <Page title="Plans">
        <LoadState error={error} retry={reload} />
      </Page>
    );
  }
  const [plans, features] = data;
  const open = (p: PlanRow | null) => {
    setEditing(p ? p.key : '');
    setDraft(draftOf(p));
  };
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const isNew = editing === '';
  const current = plans.find((p) => p.key === editing);

  return (
    <Page
      title="Plans"
      description="What each plan costs and includes. Changing a price doesn’t affect workspaces already on the plan until you move them."
      actions={
        editable && (
          <Button variant="secondary" onClick={() => open(null)}>
            New plan
          </Button>
        )
      }
    >
      {error && <LoadState error={error} retry={reload} />}
      {plans.length === 0 ? (
        <EmptyState title="No plans" description="Add the first plan to start." />
      ) : (
        <Table stack>
          <TableHeader>
            <TableRow>
              <TableHead>Plan</TableHead>
              <TableHead className="text-right">Seat price</TableHead>
              <TableHead className="text-right">Seats</TableHead>
              <TableHead className="text-right">Storage</TableHead>
              <TableHead className="text-right">AI a month</TableHead>
              <TableHead>Features off</TableHead>
              <TableHead className="text-right">Workspaces</TableHead>
              {editable && <TableHead className="sr-only">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {plans.map((p) => (
              <TableRow key={p.key}>
                <TableCell>
                  <span className="font-medium">{p.name}</span> <span className="text-muted-foreground">{p.key}</span>{' '}
                  {p.archived && <Badge variant="neutral">Archived</Badge>} {p.selfServe && <Badge variant="info">Self-serve</Badge>}
                </TableCell>
                <TableCell className="text-right tabular-nums">{cents(p.seatPriceCents)}</TableCell>
                <TableCell className="text-right tabular-nums">{p.seatLimit ?? 'No limit'}</TableCell>
                <TableCell className="text-right tabular-nums">{p.storageGb == null ? 'No limit' : `${p.storageGb} GB`}</TableCell>
                <TableCell className="text-right tabular-nums">{p.aiAllowanceMicros == null ? 'No limit' : money(p.aiAllowanceMicros)}</TableCell>
                <TableCell>{Object.entries(p.features).filter(([, on]) => !on).map(([k]) => k).join(', ') || '–'}</TableCell>
                <TableCell className="text-right tabular-nums">{p.workspaces}</TableCell>
                {editable && (
                  <TableCell className="text-right">
                    <Button size="sm" variant="secondary" onClick={() => open(p)} aria-label={`Edit ${p.name}`}>
                      Edit
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {editable && editing !== null && (
        <Section title={isNew ? 'New plan' : `Edit ${current?.name ?? editing}`} className="mt-8">
          <FormRow>
            {isNew && (
              <Field id="plan-key" label="Key" hint="Lowercase, such as growth" className="w-40">
                <Input id="plan-key" value={draft.key} aria-describedby="plan-key-hint" onChange={(e) => set({ key: e.target.value.toLowerCase() })} />
              </Field>
            )}
            <Field id="plan-name" label="Name" className="w-48">
              <Input id="plan-name" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field id="plan-price" label="Seat price ($ a month)" className="w-44">
              <Input id="plan-price" inputMode="decimal" value={draft.price} onChange={(e) => set({ price: e.target.value.replace(/[^\d.]/g, '') })} />
            </Field>
          </FormRow>
          <FormRow>
            <Field id="plan-seats" label="Seats" className="w-32">
              <Input id="plan-seats" inputMode="numeric" placeholder="No limit" value={draft.seats} onChange={(e) => set({ seats: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <Field id="plan-storage" label="Storage (GB)" className="w-32">
              <Input id="plan-storage" inputMode="numeric" placeholder="No limit" value={draft.storage} onChange={(e) => set({ storage: e.target.value.replace(/\D/g, '') })} />
            </Field>
            <Field id="plan-ai" label="AI a month ($)" className="w-36">
              <Input id="plan-ai" inputMode="decimal" placeholder="No limit" value={draft.ai} onChange={(e) => set({ ai: e.target.value.replace(/[^\d.]/g, '') })} />
            </Field>
          </FormRow>
          <Field id="plan-summary" label="Summary" hint="Shown to owners choosing a plan.">
            <Textarea id="plan-summary" rows={2} maxLength={300} aria-describedby="plan-summary-hint" value={draft.summary} onChange={(e) => set({ summary: e.target.value })} />
          </Field>
          <FormRow>
            {features.map((f) => (
              <Field key={f.key} id={`plan-f-${f.key}`} label={f.key} className="w-40">
                <Dropdown
                  id={`plan-f-${f.key}`}
                  value={draft.features[f.key] ?? 'plan'}
                  options={[
                    { value: 'plan', label: 'Not set (on)' },
                    { value: 'on', label: 'On' },
                    { value: 'off', label: 'Off' },
                  ]}
                  onChange={(v) => set({ features: { ...draft.features, [f.key]: v } })}
                />
              </Field>
            ))}
          </FormRow>
          <CheckField id="plan-self" label="Owners can choose it themselves" hint="Needs a payment provider.">
            <Checkbox id="plan-self" checked={draft.selfServe} onCheckedChange={(v) => set({ selfServe: v === true })} />
          </CheckField>
          {!isNew && (
            <CheckField id="plan-archived" label="Archived" hint="No new workspace can be put on it. Workspaces already on it stay.">
              <Checkbox id="plan-archived" checked={draft.archived} onCheckedChange={(v) => set({ archived: v === true })} />
            </CheckField>
          )}
          <div className="flex gap-2">
            <Button
              disabled={!draft.name.trim() || (isNew && !draft.key.trim())}
              onClick={() =>
                setAction({
                  title: isNew ? `Add the ${draft.name} plan` : `Save ${draft.name}`,
                  description: isNew
                    ? `${cents(dollars(draft.price) ?? 0)} a seat. Workspaces can be put on it straight away.`
                    : 'Workspaces already on this plan keep the price they pay until they are moved onto it again. Limits and features apply within ten seconds.',
                  confirmLabel: isNew ? 'Add plan' : 'Save plan',
                  run: change(isNew ? 'Plan added.' : 'Plan saved.', async (reason) => {
                    const body = bodyOf(draft, current?.position ?? 50);
                    if (isNew) await platform.createPlan(draft.key.trim(), body, reason);
                    else await platform.updatePlan(editing, body, reason);
                    setEditing(null);
                  }),
                })
              }
            >
              {isNew ? 'Add plan' : 'Save plan'}
            </Button>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </Section>
      )}
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}

// ---- Flags and kill switches -----------------------------------------------------------------------

function describeFlag(f: FlagRow) {
  if (f.everyone) return 'On for everyone';
  const parts = [];
  if (f.plans.length) parts.push(`plans: ${f.plans.join(', ')}`);
  if (f.workspaces.length) parts.push(f.workspaces.length === 1 ? '1 chosen workspace' : `${f.workspaces.length} chosen workspaces`);
  if (f.percent) parts.push(`${f.percent}% of workspaces`);
  return parts.length ? `On for ${parts.join(' · ')}` : 'Off for everyone';
}

/** Feature flags beat plans; a kill switch beats everything, for every workspace, without a release. */
export function FlagsPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => Promise.all([platform.features(), platform.flags(), platform.killSwitches(), platform.plans()]));
  const [action, setAction] = useState<StaffAction | null>(null);
  const [feature, setFeature] = useState('');
  const [everyone, setEveryone] = useState(false);
  const [plansOn, setPlansOn] = useState<string[]>([]);
  const [percent, setPercent] = useState('0');
  const [target, setTarget] = useState('');
  const [model, setModel] = useState('');
  const change = useChange(reload);
  const editable = may('FLAGS_MANAGE');

  if (!data) {
    return (
      <Page title="Flags and switches">
        <LoadState error={error} retry={reload} />
      </Page>
    );
  }
  const [features, flags, kills, plans] = data;
  const flagOf = (key: string) => flags.find((f) => f.key === key);
  const edit = (key: string) => {
    const f = flagOf(key);
    setFeature(key);
    setEveryone(f?.everyone ?? false);
    setPlansOn(f?.plans ?? []);
    setPercent(String(f?.percent ?? 0));
  };
  const killTarget = target === 'model' ? `model:${model.trim()}` : target ? `feature:${target}` : '';

  return (
    <Page title="Flags and switches" description="Every change applies to every workspace within ten seconds, and is kept in the audit log.">
      {error && <LoadState error={error} retry={reload} />}
      <div className="space-y-8">
        <Section title="Switched off everywhere" description="For an incident: a feature or an AI model goes off for every workspace until it is switched back on.">
          {editable && (
            <FormRow>
              <Field id="kill-target" label="Switch off" className="w-48">
                <Dropdown
                  id="kill-target"
                  value={target}
                  options={[{ value: '', label: 'Choose…' }, ...features.map((f) => ({ value: f.key, label: f.key })), { value: 'model', label: 'An AI model…' }]}
                  onChange={setTarget}
                />
              </Field>
              {target === 'model' && (
                <Field id="kill-model" label="Provider and model" hint="provider:model" className="w-64">
                  <Input id="kill-model" placeholder="anthropic:claude-model" aria-describedby="kill-model-hint" value={model} onChange={(e) => setModel(e.target.value)} />
                </Field>
              )}
              <Button
                variant="danger"
                disabled={!killTarget || killTarget === 'model:'}
                onClick={() =>
                  setAction({
                    title: `Switch off ${killTarget.replace(/^feature:/, '')} everywhere`,
                    description: 'Every workspace loses it within ten seconds, whatever its plan, flags or overrides say.',
                    confirmLabel: 'Switch off everywhere',
                    danger: true,
                    run: change('Switched off everywhere.', async (reason) => {
                      await platform.kill(killTarget, reason);
                      setTarget('');
                      setModel('');
                    }),
                  })
                }
              >
                Switch off
              </Button>
            </FormRow>
          )}
          {kills.length === 0 ? (
            <EmptyState title="Nothing is switched off" description="Every feature and model follows plans, flags and overrides." />
          ) : (
            <List aria-label="Switched off everywhere">
              {kills.map((k) => (
                <ListRow
                  key={k.target}
                  title={k.target}
                  detail={`${k.reason} · ${k.createdBy}, ${shortDate(k.createdAt)}`}
                  meta={<Badge variant="danger">Off everywhere</Badge>}
                  actions={
                    editable && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          setAction({
                            title: `Switch ${k.target} back on`,
                            description: 'Each workspace goes back to what its plan, flags and overrides give it.',
                            confirmLabel: 'Switch back on',
                            run: change('Switched back on.', (reason) => platform.unkill(k.target, reason)),
                          })
                        }
                      >
                        Switch back on
                      </Button>
                    )
                  }
                />
              ))}
            </List>
          )}
        </Section>

        <Section title="Feature flags" description="A flag decides its feature for every workspace instead of the plans. A workspace keeps its place as a percentage grows.">
          <List aria-label="Feature flags">
            {features.map((f) => {
              const flag = flagOf(f.key);
              return (
                <ListRow
                  key={f.key}
                  title={f.key}
                  detail={flag ? describeFlag(flag) : `${f.description} · decided by plans`}
                  meta={flag && <Badge variant="info">Flag</Badge>}
                  actions={
                    editable && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => edit(f.key)} aria-label={`Edit the ${f.key} flag`}>
                          {flag ? 'Edit' : 'Add flag'}
                        </Button>
                        {flag && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setAction({
                                title: `Remove the ${f.key} flag`,
                                description: 'Plans decide this feature again.',
                                confirmLabel: 'Remove flag',
                                run: change('Flag removed.', (reason) => platform.removeFlag(f.key, reason)),
                              })
                            }
                          >
                            Remove
                          </Button>
                        )}
                      </>
                    )
                  }
                />
              );
            })}
          </List>
          {editable && feature && (
            <Section title={`The ${feature} flag`} size="card" className="rounded-lg border border-border p-4">
              <CheckField id="flag-everyone" label="On for everyone">
                <Checkbox id="flag-everyone" checked={everyone} onCheckedChange={(v) => setEveryone(v === true)} />
              </CheckField>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">On for these plans</legend>
                {plans.filter((p) => !p.archived).map((p) => (
                  <CheckField key={p.key} id={`flag-plan-${p.key}`} label={p.name}>
                    <Checkbox
                      id={`flag-plan-${p.key}`}
                      checked={plansOn.includes(p.key)}
                      onCheckedChange={(v) => setPlansOn((s) => (v === true ? [...s, p.key] : s.filter((k) => k !== p.key)))}
                    />
                  </CheckField>
                ))}
              </fieldset>
              <Field id="flag-percent" label="And this share of all other workspaces (%)" className="w-72">
                <Input id="flag-percent" inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value.replace(/\D/g, '').slice(0, 3))} />
              </Field>
              {(flagOf(feature)?.workspaces.length ?? 0) > 0 && (
                <p className="text-sm text-muted-foreground">Also on for {flagOf(feature)?.workspaces.length} chosen workspaces, kept as they are.</p>
              )}
              <div className="flex gap-2">
                <Button
                  onClick={() =>
                    setAction({
                      title: `Save the ${feature} flag`,
                      description: 'Every workspace follows this flag for this feature instead of its plan, within ten seconds. Overrides still win.',
                      confirmLabel: 'Save flag',
                      run: change('Flag saved.', async (reason) => {
                        await platform.putFlag(feature, { everyone, plans: plansOn, workspaces: flagOf(feature)?.workspaces ?? [], percent: Number(percent) || 0 }, reason);
                        setFeature('');
                      }),
                    })
                  }
                >
                  Save flag
                </Button>
                <Button variant="secondary" onClick={() => setFeature('')}>
                  Cancel
                </Button>
              </div>
            </Section>
          )}
        </Section>
      </div>
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}

// ---- Billing ----------------------------------------------------------------------------------------

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Subscriptions, late payments and credits across every workspace, and AI cost against each plan’s allowance. */
export function BillingPage() {
  const today = new Date();
  const [from, setFrom] = useState(isoDay(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))));
  const [to, setTo] = useState(isoDay(today));
  const summary = useLoad(() => platform.billing());
  const cost = useLoad(() => platform.aiCost(from, to), [from, to]);

  return (
    <Page title="Billing" description="Subscriptions, late payments, credits and AI cost. Changes to one workspace are on its Billing tab.">
      {!summary.data ? (
        <LoadState error={summary.error} retry={summary.reload} />
      ) : (
        <div className="space-y-8">
          <StatGroup
            stats={[
              { label: 'Subscriptions', value: summary.data.subscriptions },
              { label: 'Past due', value: summary.data.pastDue },
              { label: 'A month', value: cents(summary.data.monthlyCents), sub: 'Seats billed × the price each pays' },
              { label: 'Late payments', value: summary.data.late.length },
            ]}
          />
          <Section title="Late payments" description="Reminders for 7 days, then read-only, then suspended from day 22.">
            {summary.data.late.length === 0 ? (
              <EmptyState title="No late payments" description="Every workspace with a subscription is paid up." />
            ) : (
              <List aria-label="Late payments">
                {summary.data.late.map((l) => (
                  <ListRow
                    key={l.workspaceId}
                    title={<Link href={`/workspaces/${l.workspaceId}/billing`}>{l.name}</Link>}
                    detail={`${l.slug} · ${l.plan} · failed ${shortDate(l.failedAt)}${l.graceDays ? `, ${l.graceDays} days added` : ''}`}
                    meta={
                      <Badge variant={l.stage === 'reminders' ? 'warning' : 'danger'}>
                        {stageNames[l.stage] ?? l.stage}
                        {l.day != null ? `, day ${l.day}` : ''}
                      </Badge>
                    }
                  />
                ))}
              </List>
            )}
          </Section>
          <Section title="Recent credits">
            {summary.data.credits.length === 0 ? (
              <EmptyState title="No credits" description="Credits given to a workspace appear here." />
            ) : (
              <List aria-label="Recent credits">
                {summary.data.credits.map((c) => (
                  <ListRow
                    key={c.id}
                    title={`${cents(c.amountCents)} to ${c.workspaceName}`}
                    detail={c.reason}
                    meta={`${c.createdBy}, ${shortDate(c.createdAt)}`}
                  />
                ))}
              </List>
            )}
          </Section>
        </div>
      )}

      <Section
        className="mt-8"
        title="AI cost"
        description="By workspace, against its plan’s allowance, then by model, feature and agent."
        actions={
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => e.preventDefault()}>
            <Field id="cost-from" label="From" className="w-40">
              <Input id="cost-from" type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
            </Field>
            <Field id="cost-to" label="To" className="w-40">
              <Input id="cost-to" type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
            </Field>
            <Button asChild variant="secondary">
              <a href={platform.aiCostCsvUrl(from, to)} download>
                Download CSV
              </a>
            </Button>
          </form>
        }
      >
        {!cost.data ? (
          <LoadState error={cost.error} retry={cost.reload} />
        ) : cost.data.workspaces.length === 0 ? (
          <EmptyState title="No AI use in these dates" description="Choose other dates." />
        ) : (
          <div className="space-y-6">
            <p className="text-sm text-muted-foreground">
              {money(cost.data.totalMicros)} from {shortDate(cost.data.from)} to {shortDate(cost.data.to)}.
            </p>
            <Table stack>
              <TableHeader>
                <TableRow>
                  <TableHead>Workspace</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead className="text-right">Allowance a month</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cost.data.workspaces.map((w) => (
                  <TableRow key={w.workspaceId}>
                    <TableCell>
                      <Link href={`/workspaces/${w.workspaceId}`}>{w.workspaceName}</Link>
                    </TableCell>
                    <TableCell>{w.plan}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(w.costMicros)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {w.allowanceMicros == null ? 'No limit' : money(w.allowanceMicros)}{' '}
                      {w.allowanceMicros != null && w.costMicros >= w.allowanceMicros && <Badge variant="danger">Used up</Badge>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Table stack>
              <TableHeader>
                <TableRow>
                  <TableHead>Workspace</TableHead>
                  <TableHead>Month</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Feature</TableHead>
                  <TableHead>Agent</TableHead>
                  <TableHead className="text-right">Calls</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cost.data.rows.slice(0, 100).map((r, i) => (
                  <TableRow key={i}>
                    <TableCell>{r.workspaceName}</TableCell>
                    <TableCell>{r.month.slice(0, 7)}</TableCell>
                    <TableCell>{r.model}</TableCell>
                    <TableCell>{r.feature}</TableCell>
                    <TableCell>{r.agentName ?? '–'}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.calls}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.costMicros)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {cost.data.rows.length > 100 && <p className="text-sm text-muted-foreground">The first 100 rows. The CSV has them all.</p>}
          </div>
        )}
      </Section>
    </Page>
  );
}
