'use client';

import { useState } from 'react';
import { Badge, Button, Dropdown, Field, Heading, Input, Label, Page, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { dollars, getBudget, getUsage, setBudget, type Slice } from '@/lib/memory';
import { useData } from '@/lib/use-data';

/** Admin → AI usage: what the AI cost, who and what used it, and the monthly budget with its alert and hard stop. */
export function AiUsagePage() {
  const [days, setDays] = useState(30);
  const usage = useData(`ai-usage:${days}`, () => getUsage(days), undefined);
  const budget = useData('ai-budget', () => getBudget(), undefined);
  const u = usage.data;
  const b = budget.data;
  const [limit, setLimit] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [hard, setHard] = useState<boolean | null>(null);

  const save = async () => {
    if (!b) return;
    try {
      const raw = limit ?? (b.limitMicros ? String(b.limitMicros / 1_000_000) : '');
      await setBudget(raw.trim() === '' ? null : Number(raw), Number(alert ?? b.alertPercent), hard ?? b.hardStop);
      toast('Budget saved.');
      setLimit(null); setAlert(null); setHard(null);
      void budget.reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  };

  return (
    <Page title="AI usage"
      actions={<Dropdown aria-label="Period" size="sm" className="w-auto min-w-40" value={days} onChange={(v) => setDays(Number(v))} options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} />}>
        {(usage.error || budget.error) && <p role="alert" className="text-sm text-destructive">{usage.error ?? budget.error}</p>}
        {b && (
          <section aria-label="Monthly budget" className="space-y-5 rounded-md border border-border p-3">
            <div className="flex items-center justify-between">
              <Heading size="section">Monthly budget</Heading>
              {b.blocked ? <Badge variant="danger">AI paused</Badge> : b.limitMicros ? <Badge variant={b.percent >= b.alertPercent ? 'warning' : 'success'}>{b.percent}% used</Badge> : <Badge variant="neutral">No limit set</Badge>}
            </div>
            <p className="text-xs text-muted-foreground">Spent this month: {dollars(b.spentMicros)}{b.limitMicros ? ` of ${dollars(b.limitMicros)}` : ''}. Only models with a price set in the configuration count towards money.</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="b-limit" label="Limit in US dollars"><Input id="b-limit" inputMode="decimal" value={limit ?? (b.limitMicros ? String(b.limitMicros / 1_000_000) : '')} onChange={(e) => setLimit(e.target.value)} /></Field>
              <Field id="b-alert" label="Warn managers at (%)"><Input id="b-alert" inputMode="numeric" value={alert ?? String(b.alertPercent)} onChange={(e) => setAlert(e.target.value)} /></Field>
              <div className="flex items-end gap-2">
                <input id="b-hard" type="checkbox" checked={hard ?? b.hardStop} onChange={(e) => setHard(e.target.checked)} />
                <Label htmlFor="b-hard">Pause AI at the limit</Label>
              </div>
            </div>
            <Button size="sm" onClick={() => void save()}>Save budget</Button>
          </section>
        )}
        {u && (
          <>
            <section aria-label="Totals" className="grid gap-2 sm:grid-cols-4">
              {[['Requests', String(u.total.requests)], ['Cost', dollars(u.total.costMicros)], ['Blocked by budget', String(u.total.blocked)], ['Failed', String(u.total.errors)]].map(([k, v]) => (
                <div key={k} className="rounded-md border border-border p-3"><p className="text-xs text-muted-foreground">{k}</p><p className="text-sm font-semibold text-foreground">{v}</p></div>
              ))}
            </section>
            {u.total.unpricedRequests > 0 && <p className="text-xs text-muted-foreground">{u.total.unpricedRequests} requests used a model with no price, so they count as calls but not as money.</p>}
            <div className="grid gap-3 lg:grid-cols-2">
              <Table title="By feature" rows={u.byFeature} />
              <Table title="By model" rows={u.byModel} />
              <Table title="By person" rows={u.byPerson} />
              <Table title="By agent" rows={u.byAgent} />
            </div>
          </>
        )}
      </Page>
  );
}

function Table({ title, rows }: { title: string; rows: Slice[] }) {
  const list = Array.isArray(rows) ? rows : [];
  return (
    <section aria-label={title} className="rounded-md border border-border p-3">
      <Heading size="section" className="mb-1">{title}</Heading>
      {list.length === 0 ? <p className="text-xs text-muted-foreground">Nothing yet.</p> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-muted-foreground"><th scope="col" className="font-medium">Name</th><th scope="col" className="font-medium">Requests</th><th scope="col" className="font-medium">Tokens</th><th scope="col" className="font-medium">Cost</th></tr></thead>
          <tbody>{list.map((r) => <tr key={r.label}><td>{r.label}</td><td>{r.requests}</td><td>{r.tokens}</td><td>{dollars(r.costMicros)}</td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}
