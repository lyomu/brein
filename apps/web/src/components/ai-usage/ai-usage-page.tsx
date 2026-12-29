'use client';

import { useState } from 'react';
import { Badge, Button, Card, Dropdown, Field, Heading, Input, Page, Switch, toast } from '@company-brain/design-system';

import { BarChart, ChartCard, ChartTable, type ChartRow } from '@/components/charts';
import { errorMessage } from '@/lib/api';
import { dollars, getBudget, getUsage, setBudget, type Slice } from '@/lib/memory';
import { useData } from '@/lib/use-data';
import { LimitsSection } from './ai-limits';

const FEATURES: Record<string, string> = {
  assistant: 'Assistant',
  briefing: 'Briefings',
  'meetings.summary': 'Meeting summaries',
  'work.plan': 'Work planning',
  'work.summary': 'Work summaries',
  search: 'Search answers',
};
const PREFIXES: Record<string, string> = { 'studio.': 'Studio', 'apps.': 'Apps', 'agents.': 'Agents', 'work.': 'Work', 'wiki.': 'Wiki' };

/** A readable name for a stored feature key ("meetings.summary" → "Meeting summaries"), keeping the key visible as a hint. */
export function featureName(key: string): string {
  if (FEATURES[key]) return FEATURES[key];
  const prefix = Object.keys(PREFIXES).find((p) => key.startsWith(p));
  const rest = (prefix ? key.slice(prefix.length) : key).replace(/[._-]+/g, ' ').trim();
  const nice = rest.charAt(0).toUpperCase() + rest.slice(1);
  return prefix ? `${PREFIXES[prefix]}: ${rest || 'other'}` : nice || key;
}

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
  const [measure, setMeasure] = useState<'cost' | 'requests'>('cost');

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

  const daily = Array.isArray(u?.byDay) ? u.byDay : [];
  const rows: ChartRow[] = daily.map((d) => ({
    x: d.day,
    label: new Date(`${d.day}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }),
    values: { v: measure === 'cost' ? d.costMicros / 1_000_000 : d.requests },
  }));
  const seriesName = measure === 'cost' ? 'Cost (US$)' : 'Requests';
  const series = [{ key: 'v', name: seriesName, slot: 1 }];
  const pct = b?.limitMicros ? Math.min(100, b.percent) : 0;

  return (
    <Page
      title="AI usage"
      description="What the AI cost this workspace, who and what used it, and the monthly budget."
      actions={<Dropdown aria-label="Period" size="sm" className="w-auto min-w-40" value={days} onChange={(v) => setDays(Number(v))} options={[{ value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]} />}
    >
      {(usage.error || budget.error) && <p role="alert" className="text-sm text-destructive">{usage.error ?? budget.error}</p>}
      {b && (
        <Card>
          <section aria-label="Monthly budget" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Heading size="section">Monthly budget</Heading>
              {b.blocked ? <Badge variant="danger">AI paused</Badge> : b.limitMicros ? <Badge variant={b.percent >= b.alertPercent ? 'warning' : 'success'}>{b.percent}% used</Badge> : <Badge variant="neutral">No limit set</Badge>}
            </div>
            <div>
              <p className="text-2xl font-semibold tabular-nums text-foreground">
                {dollars(b.spentMicros)}
                {b.limitMicros ? <span className="text-base font-normal text-muted-foreground"> of {dollars(b.limitMicros)}</span> : null}
              </p>
              {b.limitMicros ? (
                <div className="relative mt-2 h-2 rounded-full bg-muted" role="meter" aria-label="Budget used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                  <div className={b.blocked || b.percent >= 100 ? 'h-2 rounded-full bg-destructive' : b.percent >= b.alertPercent ? 'h-2 rounded-full bg-warning' : 'h-2 rounded-full bg-primary'} style={{ width: `${pct}%` }} />
                  <span className="absolute top-[-3px] h-3.5 w-0.5 bg-foreground/60" style={{ left: `${Math.min(100, b.alertPercent)}%` }} title={`Warning at ${b.alertPercent}%`} />
                </div>
              ) : null}
              <p className="mt-2 text-xs text-muted-foreground">Spent this month. Only models with a price set in the configuration count towards money.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field id="b-limit" label="Limit in US dollars" hint="Leave empty for no limit.">
                <Input id="b-limit" inputMode="decimal" value={limit ?? (b.limitMicros ? String(b.limitMicros / 1_000_000) : '')} onChange={(e) => setLimit(e.target.value)} />
              </Field>
              <Field id="b-alert" label="Warn managers at (%)">
                <Input id="b-alert" inputMode="numeric" value={alert ?? String(b.alertPercent)} onChange={(e) => setAlert(e.target.value)} />
              </Field>
              <div className="flex items-center gap-2 sm:pt-6">
                <Switch id="b-hard" aria-label="Pause AI at the limit" checked={hard ?? b.hardStop} onCheckedChange={(v) => setHard(v)} />
                <label htmlFor="b-hard" className="text-sm text-foreground">Pause AI at the limit</label>
              </div>
            </div>
            <Button size="sm" onClick={() => void save()}>Save budget</Button>
          </section>
        </Card>
      )}
      <LimitsSection />
      {u && (
        <>
          <section aria-label="Totals" className="grid gap-3 sm:grid-cols-4">
            {[
              ['Requests', String(u.total.requests)],
              ['Cost', dollars(u.total.costMicros)],
              ['Blocked by budget', String(u.total.blocked)],
              ['Failed', String(u.total.errors)],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg border border-border bg-card p-3">
                <p className="text-xs text-muted-foreground">{k}</p>
                <p className="text-lg font-semibold tabular-nums text-foreground">{v}</p>
              </div>
            ))}
          </section>
          {u.total.unpricedRequests > 0 && <p className="text-xs text-muted-foreground">{u.total.unpricedRequests} requests used a model with no price, so they count as calls but not as money.</p>}
          <ChartCard
            title={measure === 'cost' ? 'Cost per day' : 'Requests per day'}
            empty={rows.length === 0 ? 'No AI use in this period.' : null}
            action={
              <Dropdown aria-label="Measure" size="sm" className="w-auto" value={measure} onChange={(v) => setMeasure(v as 'cost' | 'requests')}
                options={[{ value: 'cost', label: 'Cost' }, { value: 'requests', label: 'Requests' }]} />
            }
            table={<ChartTable rows={rows} series={series} xName="Day" />}
          >
            <BarChart rows={rows} series={series} unit={measure === 'cost' ? '$' : undefined} summary={`${seriesName} on each of the last ${days} days.`} />
          </ChartCard>
          <div className="grid gap-3 lg:grid-cols-2">
            <SliceTable title="By feature" rows={u.byFeature} name={featureName} />
            <SliceTable title="By model" rows={u.byModel} />
            <SliceTable title="By person" rows={u.byPerson} />
            <SliceTable title="By agent" rows={u.byAgent} />
          </div>
        </>
      )}
    </Page>
  );
}

function SliceTable({ title, rows, name }: { title: string; rows: Slice[]; name?: (label: string) => string }) {
  const list = Array.isArray(rows) ? rows : [];
  const max = Math.max(1, ...list.map((r) => r.requests));
  return (
    <Card padding="none">
      <section aria-label={title} className="p-3">
        <Heading size="section" className="mb-2">{title}</Heading>
        {list.length === 0 ? <p className="text-xs text-muted-foreground">Nothing yet.</p> : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th scope="col" className="pb-1 font-medium">Name</th>
                <th scope="col" className="pb-1 text-right font-medium">Requests</th>
                <th scope="col" className="pb-1 text-right font-medium">Tokens</th>
                <th scope="col" className="pb-1 text-right font-medium">Cost</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.label} className="border-t border-border">
                  <td className="py-1.5 pr-2">
                    <span className="block text-foreground" title={name ? r.label : undefined}>{name ? name(r.label) : r.label}</span>
                    {name && name(r.label) !== r.label && <span className="block text-xs text-muted-foreground">{r.label}</span>}
                    <span className="mt-1 block h-1 rounded-full bg-primary/70" style={{ width: `${(r.requests / max) * 100}%` }} aria-hidden />
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{r.requests}</td>
                  <td className="py-1.5 text-right tabular-nums">{r.tokens.toLocaleString()}</td>
                  <td className="py-1.5 text-right tabular-nums">{dollars(r.costMicros)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </Card>
  );
}
