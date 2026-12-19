'use client';

import { useState } from 'react';
import { Badge, Button, Input, Label, toast } from '@company-brain/design-system';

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
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">AI usage</h1>
        <div className="flex items-center gap-2">
          <Label htmlFor="usage-days">Period</Label>
          <select id="usage-days" className="rounded border border-border bg-background px-2 py-1 text-xs" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option>
          </select>
        </div>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {(usage.error || budget.error) && <p role="alert" className="text-sm text-destructive">{usage.error ?? budget.error}</p>}
        {b && (
          <section aria-label="Monthly budget" className="space-y-2 rounded-md border border-border p-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-foreground">Monthly budget</h2>
              {b.blocked ? <Badge variant="danger">AI paused</Badge> : b.limitMicros ? <Badge variant={b.percent >= b.alertPercent ? 'warning' : 'success'}>{b.percent}% used</Badge> : <Badge variant="neutral">No limit set</Badge>}
            </div>
            <p className="text-xs text-muted-foreground">Spent this month: {dollars(b.spentMicros)}{b.limitMicros ? ` of ${dollars(b.limitMicros)}` : ''}. Only models with a price set in the configuration count towards money.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <div><Label htmlFor="b-limit">Limit in US dollars</Label><Input id="b-limit" inputMode="decimal" value={limit ?? (b.limitMicros ? String(b.limitMicros / 1_000_000) : '')} onChange={(e) => setLimit(e.target.value)} /></div>
              <div><Label htmlFor="b-alert">Warn managers at (%)</Label><Input id="b-alert" inputMode="numeric" value={alert ?? String(b.alertPercent)} onChange={(e) => setAlert(e.target.value)} /></div>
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
      </div>
    </div>
  );
}

function Table({ title, rows }: { title: string; rows: Slice[] }) {
  const list = Array.isArray(rows) ? rows : [];
  return (
    <section aria-label={title} className="rounded-md border border-border p-3">
      <h2 className="mb-1 text-sm font-semibold text-foreground">{title}</h2>
      {list.length === 0 ? <p className="text-xs text-muted-foreground">Nothing yet.</p> : (
        <table className="w-full text-xs">
          <thead><tr className="text-left text-muted-foreground"><th scope="col" className="font-medium">Name</th><th scope="col" className="font-medium">Requests</th><th scope="col" className="font-medium">Tokens</th><th scope="col" className="font-medium">Cost</th></tr></thead>
          <tbody>{list.map((r) => <tr key={r.label}><td>{r.label}</td><td>{r.requests}</td><td>{r.tokens}</td><td>{dollars(r.costMicros)}</td></tr>)}</tbody>
        </table>
      )}
    </section>
  );
}
