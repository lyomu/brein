'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  EmptyState,
  Field,
  Heading,
  Input,
  Page,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import {
  dollars,
  getAiLimits,
  getMyAiUsage,
  getTeamAiUsage,
  setAgentLimit,
  setDefaultLimit,
  setPersonLimit,
  type Allowance,
  type FeatureSpend,
} from '@/lib/ai-controls';
import { useData } from '@/lib/use-data';

const SOURCE: Record<Allowance['source'], string> = { default: 'Default', exception: 'Exception', unlimited: 'No limit (exception)', none: '', agent: 'Own limit' };

function Left({ a }: { a: Allowance }) {
  if (a.limitMicros == null) return <span className="text-muted-foreground">No limit</span>;
  const pct = Math.min(100, Math.round((a.usedMicros * 100) / a.limitMicros));
  return <Badge variant={pct >= 100 ? 'danger' : pct >= 80 ? 'warning' : 'neutral'}>{pct >= 100 ? 'Stopped' : `${dollars(a.leftMicros)} left`}</Badge>;
}

function AllowanceCells({ a }: { a: Allowance }) {
  return (
    <>
      <td className="px-3 py-2 tabular-nums">{a.limitMicros == null ? '—' : dollars(a.limitMicros)}</td>
      <td className="px-3 py-2 tabular-nums">{dollars(a.usedMicros)}</td>
      <td className="px-3 py-2"><Left a={a} /></td>
      <td className="px-3 py-2 tabular-nums">{a.requests}</td>
    </>
  );
}

const TH = 'px-3 py-2 text-left text-xs font-medium text-muted-foreground';

/**
 * Administration → AI usage, under the budget: the default limit per person, then people and agents with limit, used and
 * left this month. Choosing a row sets an exception (AC-2).
 */
export function LimitsSection() {
  const loaded = useData('ai-limits', getAiLimits, null);
  const v = loaded.data;
  const [def, setDef] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ kind: 'person' | 'agent'; id: string; name: string; current: Allowance } | null>(null);

  if (!v) return loaded.error ? <p role="alert" className="text-sm text-destructive">{loaded.error}</p> : null;

  const saveDefault = async () => {
    const raw = (def ?? '').trim();
    try {
      await setDefaultLimit(raw === '' ? null : Number(raw));
      toast('Default limit saved.');
      setDef(null);
      void loaded.reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  };

  return (
    <Card>
      <section aria-label="Limits per person and agent" className="space-y-4">
        <div>
          <Heading size="section">Limits per person and agent</Heading>
          <p className="text-sm text-muted-foreground">
            Monthly, in US dollars, reset on {v.resetsOn}. At 80% the person, or an agent’s owner, gets one notice; at 100% their AI stops until the
            next month or until someone here raises the limit. The default covers guests too.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field id="limit-default" label="Default limit per person" hint="Leave empty for no default limit.">
            <Input id="limit-default" inputMode="decimal" className="w-40" value={def ?? (v.defaultLimitMicros ? String(v.defaultLimitMicros / 1_000_000) : '')}
              onChange={(e) => setDef(e.target.value)} />
          </Field>
          <Button size="sm" disabled={def === null} onClick={() => void saveDefault()}>Save default</Button>
        </div>
        {v.unpricedRequests > 0 && (
          <p className="text-xs text-muted-foreground">
            {v.unpricedRequests} requests this month used a model with no price, so they don’t count towards any limit.
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">People</caption>
            <thead><tr><th className={TH}>Person</th><th className={TH}>Limit</th><th className={TH}>Used</th><th className={TH}>Left</th><th className={TH}>Requests</th><th className={TH}><span className="sr-only">Change</span></th></tr></thead>
            <tbody>
              {v.people.map((p) => (
                <tr key={p.membershipId} className="border-t border-border">
                  <td className="px-3 py-2">{p.name} {p.guest && <Badge variant="neutral">Guest</Badge>} <span className="text-xs text-muted-foreground">{SOURCE[p.allowance.source]}</span></td>
                  <AllowanceCells a={p.allowance} />
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: 'person', id: p.membershipId, name: p.name, current: p.allowance })}>Change</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {v.agents.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Agents</caption>
              <thead><tr><th className={TH}>Agent</th><th className={TH}>Limit</th><th className={TH}>Used</th><th className={TH}>Left</th><th className={TH}>Requests</th><th className={TH}><span className="sr-only">Change</span></th></tr></thead>
              <tbody>
                {v.agents.map((a) => (
                  <tr key={a.agentId} className="border-t border-border">
                    <td className="px-3 py-2">{a.name} <span className="text-xs text-muted-foreground">Owner: {a.ownerName}</span></td>
                    <AllowanceCells a={a.allowance} />
                    <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="ghost" onClick={() => setEditing({ kind: 'agent', id: a.agentId, name: a.name, current: a.allowance })}>Change</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {editing && <LimitDialog target={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void loaded.reload(); }} />}
    </Card>
  );
}

function LimitDialog({ target, onClose, onSaved }: {
  target: { kind: 'person' | 'agent'; id: string; name: string; current: Allowance };
  onClose: () => void;
  onSaved: () => void;
}) {
  const person = target.kind === 'person';
  const [mode, setMode] = useState<'default' | 'amount' | 'none'>(
    target.current.source === 'exception' ? 'amount' : target.current.source === 'unlimited' ? 'none' : person ? 'default' : 'amount');
  const [amount, setAmount] = useState(target.current.limitMicros ? String(target.current.limitMicros / 1_000_000) : '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      if (person) await setPersonLimit(target.id, mode, mode === 'amount' ? Number(amount) : undefined);
      else await setAgentLimit(target.id, amount.trim() === '' ? null : Number(amount));
      toast('Limit saved.');
      onSaved();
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
          <DialogTitle>AI limit for {target.name}</DialogTitle>
          <DialogDescription>
            {person ? 'An exception replaces the default limit for this person.' : 'The agent stops for everyone who uses it once it reaches this. Leave empty for no limit.'}
          </DialogDescription>
        </DialogHeader>
        {person && (
          <Field id="limit-mode" label="Limit">
            <Dropdown id="limit-mode" aria-label="Limit" value={mode} onChange={(v) => setMode(v as typeof mode)}
              options={[{ value: 'default', label: 'Follow the default' }, { value: 'amount', label: 'Their own amount' }, { value: 'none', label: 'No limit' }]} />
          </Field>
        )}
        {(!person || mode === 'amount') && (
          <Field id="limit-amount" label="Monthly limit in US dollars">
            <Input id="limit-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
        )}
        <FormError message={error} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={person && mode === 'amount' && !(Number(amount) > 0)} onClick={() => void save()}>Save limit</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Features({ rows }: { rows: FeatureSpend[] }) {
  if (rows.length === 0) return <span className="text-muted-foreground">None yet</span>;
  return <>{rows.map((f) => `${f.feature} (${dollars(f.costMicros)})`).join(', ')}</>;
}

/** A person's own AI this month: limit, used and left, and where it went. Says that their manager can see these figures (AC-2). */
export function MyAiUsageCard() {
  const loaded = useData('my-ai-usage', getMyAiUsage, null);
  const m = loaded.data;
  if (!m) return loaded.error ? <p role="alert" className="text-sm text-destructive">{loaded.error}</p> : null;
  const a = m.allowance;
  return (
    <Card>
      <section aria-label="Your AI this month" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Heading size="section">Your AI this month</Heading>
          <Left a={a} />
        </div>
        <p className="text-2xl font-semibold tabular-nums text-foreground">
          {dollars(a.usedMicros)}
          {a.limitMicros != null && <span className="text-base font-normal text-muted-foreground"> of {dollars(a.limitMicros)}</span>}
        </p>
        <p className="text-sm text-muted-foreground">
          {a.requests} requests. {a.limitMicros != null ? `Your limit resets on ${m.resetsOn}.` : 'No limit applies to you.'}
        </p>
        <p className="text-sm"><span className="text-muted-foreground">Went on: </span><Features rows={m.byFeature} /></p>
        <p className="text-xs text-muted-foreground">
          {m.managerCanSee
            ? 'Your manager, team lead or department head can see these figures: the amounts and which features they went on, never your questions or the answers.'
            : 'People who manage AI in this workspace can see these figures, never your questions or the answers.'}
        </p>
      </section>
    </Card>
  );
}

/** Company AI → Team AI usage: read-only figures for the people the signed-in person manages in the people records. */
export function TeamAiUsagePage() {
  const loaded = useData('team-ai-usage', getTeamAiUsage, null);
  const t = loaded.data;
  return (
    <Page title="Team AI usage" description="AI used this month by the people you manage. Amounts and features only, never what they asked.">
      {loaded.error && <p role="alert" className="text-sm text-destructive">{loaded.error}</p>}
      {t && t.people.length === 0 && (
        <EmptyState icon="group" title="Nobody reports to you"
          description="This shows the people whose manager you are, or who are in a team you lead or a department you head, in the people records." />
      )}
      {t && t.people.length > 0 && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Your team’s AI this month, reset on {t.resetsOn}</caption>
              <thead><tr><th className={TH}>Person</th><th className={TH}>Limit</th><th className={TH}>Used</th><th className={TH}>Left</th><th className={TH}>Requests</th><th className={TH}>Features</th></tr></thead>
              <tbody>
                {t.people.map((p) => (
                  <tr key={p.membershipId} className="border-t border-border">
                    <td className="px-3 py-2">{p.name}</td>
                    <AllowanceCells a={p.allowance} />
                    <td className="px-3 py-2"><Features rows={p.byFeature} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">To raise someone’s limit, ask a person who manages AI. Limits reset on {t.resetsOn}.</p>
        </Card>
      )}
    </Page>
  );
}
