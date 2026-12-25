'use client';

import { useEffect, useState } from 'react';
import { Button, DataList, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Dropdown, Field, FormRow, Icon, Input, Section, toast } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { rows, useAct } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import { ledgerUrl } from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { fromCents, moneyIn, toCents } from '@/lib/money';
import { addRateOverride, APPROVER_LABEL, approvalTiers, deleteRateOverride, financeSettings, fxRates, rateOverrides, saveApprovalTiers, setHomeCurrency, type ApprovalTier, type FinanceSettings } from '@/lib/operations';
import { useData } from '@/lib/use-data';

const today = () => new Date().toLocaleDateString('en-CA');

/**
 * The ledger for accounting: invoices received and expenses paid between two days, one CSV with net, tax,
 * gross, the currency and rate, and the home amount, in the layout bookkeeping tools import.
 */
export function LedgerExport({ onClose }: { onClose: () => void }) {
  const [from, setFrom] = useState(() => `${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const ok = from && to && from <= to;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ledger export</DialogTitle>
          <DialogDescription>Invoices received and expenses paid in these days, with tax and currency, as a CSV for your accounting tool. Disputed invoices are left out.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-4 py-2">
          <Field id="lx-from" label="From"><Input id="lx-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field id="lx-to" label="To"><Input id="lx-to" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {ok ? <Button asChild><a href={ledgerUrl(from, to)} download onClick={() => setTimeout(onClose, 0)}><Icon name="download" size={16} /> Download CSV</a></Button> : <Button disabled>Download CSV</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HomeCurrency({ settings, reload }: { settings: FinanceSettings; reload: () => Promise<void> }) {
  const [value, setValue] = useState(settings.homeCurrency);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(settings.homeCurrency), [settings.homeCurrency]);
  const save = async () => {
    try {
      await setHomeCurrency(value);
      setError(null);
      toast(`Home currency is now ${value}.`);
      await reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Section title="Home currency" description="Budgets, spending, approval limits and the ledger are kept in it. It can only change while every record is still in it.">
      <FormRow>
        <Field id="fx-home" label="Currency" className="w-40"><Dropdown id="fx-home" disabled={!settings.canEdit} value={value} onChange={setValue} options={settings.currencies.map((c) => ({ value: c, label: c }))} /></Field>
        {settings.canEdit && <Button variant="secondary" disabled={value === settings.homeCurrency} onClick={() => void save()}>Change</Button>}
      </FormRow>
      <FormError message={error} />
    </Section>
  );
}

function Rates({ settings }: { settings: FinanceSettings }) {
  const home = settings.homeCurrency;
  const rates = useData('fx-rates', () => fxRates(), []);
  const over = useData('fx-overrides', () => rateOverrides(), []);
  const act = useAct(rates.reload, over.reload);
  const [v, setV] = useState({ currency: '', rate: '', fromDate: today() });
  const [error, setError] = useState<string | null>(null);
  const others = settings.currencies.filter((c) => c !== home);
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await addRateOverride({ currency: v.currency, rateToHome: Number(v.rate), fromDate: v.fromDate || null });
      setV({ currency: '', rate: '', fromDate: today() });
      setError(null);
      await Promise.all([rates.reload(), over.reload()]);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Section title="Exchange rates" description={`What one unit of each currency is worth in ${home}. The European Central Bank's daily reference rates are used unless finance sets a rate, which wins from its date on.`}>
      {rates.error && <p role="alert" className="text-sm text-destructive">{rates.error}</p>}
      <DataList
        label="Exchange rates"
        rows={rows(rates.data)}
        rowKey={(r) => r.currency}
        columns={[
          { key: 'currency', header: 'Currency', sort: (r) => r.currency, cell: (r) => <span className="font-medium text-foreground">{r.currency}</span> },
          { key: 'rate', header: `In ${home}`, align: 'right', sort: (r) => r.rateToHome, cell: (r) => <span className="tabular-nums">{r.rateToHome}</span> },
          { key: 'source', header: 'From', sort: (r) => r.source, cell: (r) => (r.source === 'override' ? 'Set by finance' : 'ECB') },
          { key: 'date', header: 'Dated', sort: (r) => r.onDate, cell: (r) => shortDate(r.onDate) },
        ]}
        empty={<p className="text-sm text-muted-foreground">No rates yet. The ECB rates arrive once a day; until then, set any you need below.</p>}
      />
      <div className="space-y-3 pt-2">
        <h3 className="text-sm font-medium text-foreground">Rates set by finance</h3>
        {rows(over.data).length > 0 && (
          <ul className="divide-y divide-border rounded-lg border border-border bg-card text-sm">
            {rows(over.data).map((o) => (
              <li key={o.id} className="flex items-center gap-3 px-3 py-2">
                <span className="w-12 font-medium text-foreground">{o.currency}</span>
                <span className="flex-1 tabular-nums">{o.rateToHome} {home} from {shortDate(o.fromDate)}</span>
                <span className="text-xs text-muted-foreground">{o.createdByName}</span>
                {settings.canEdit && <Button size="icon-sm" variant="ghost" aria-label={`Remove the ${o.currency} rate from ${o.fromDate}`} onClick={() => void act(() => deleteRateOverride(o.id))}><Icon name="delete" size={16} /></Button>}
              </li>
            ))}
          </ul>
        )}
        {settings.canEdit && others.length > 0 && (
          <form onSubmit={add} className="space-y-2">
            <FormRow>
              <Field id="ov-cur" label="Currency" className="w-32"><Dropdown id="ov-cur" value={v.currency} onChange={(c) => setV({ ...v, currency: c })} options={[{ value: '', label: 'Choose…', disabled: true }, ...others.map((c) => ({ value: c, label: c }))]} /></Field>
              <Field id="ov-rate" label={`1 unit in ${home}`} className="w-36"><Input id="ov-rate" type="number" step="any" min={0} value={v.rate} onChange={(e) => setV({ ...v, rate: e.target.value })} /></Field>
              <Field id="ov-from" label="From" className="w-40"><Input id="ov-from" type="date" value={v.fromDate} onChange={(e) => setV({ ...v, fromDate: e.target.value })} /></Field>
              <Button type="submit" variant="secondary" disabled={!v.currency || !(Number(v.rate) > 0)}>Set rate</Button>
            </FormRow>
            <FormError message={error} />
          </form>
        )}
      </div>
    </Section>
  );
}

const KIND_LABEL = { order: 'Purchase orders', expense: 'Expense claims' } as const;
const FIRST: Record<'order' | 'expense', string> = { order: 'the cost centre owner', expense: 'the budget owner (or a manager, without a budget)' };

/** Who approves by amount: from zero the owner; above each line one more approver joins, in order. */
function Tiers({ kind, home, canEdit }: { kind: 'order' | 'expense'; home: string; canEdit: boolean }) {
  const t = useData(`tiers-${kind}`, () => approvalTiers(kind), []);
  const [list, setList] = useState<{ min: string; approver: ApprovalTier['approver'] }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = list ?? rows(t.data).map((x) => ({ min: fromCents(x.minCents), approver: x.approver }));
  const set = (i: number, patch: Partial<(typeof shown)[number]>) => setList(shown.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const unused = (['owner', 'finance', 'manager'] as const).filter((a) => !shown.some((x) => x.approver === a));
  const save = async () => {
    try {
      await saveApprovalTiers(kind, shown.map((x, i) => ({ minCents: i === 0 ? 0 : toCents(x.min) ?? 0, approver: x.approver })));
      setList(null);
      setError(null);
      toast('Approval limits saved. They apply to new requests.');
      await t.reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <h3 className="font-medium text-foreground">{KIND_LABEL[kind]}</h3>
      <ol className="space-y-2 text-sm">
        {shown.map((x, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <span className="w-28 text-muted-foreground">{i === 0 ? 'Any amount' : 'From'}</span>
            {i > 0 && <Input aria-label={`Amount from which ${APPROVER_LABEL[x.approver]} approves too, in ${home}`} className="w-32" type="number" step="0.01" min={0} disabled={!canEdit} value={x.min} onChange={(e) => set(i, { min: e.target.value })} />}
            {i > 0 && <span className="text-muted-foreground">{home}</span>}
            <span className="text-muted-foreground">{i === 0 ? 'needs' : 'also needs'}</span>
            <Dropdown aria-label={`Approver ${i + 1}`} size="sm" className="w-36" disabled={!canEdit} value={x.approver} onChange={(a) => set(i, { approver: a as ApprovalTier['approver'] })} options={(['owner', 'finance', 'manager'] as const).filter((a) => a === x.approver || !shown.some((y) => y.approver === a)).map((a) => ({ value: a, label: APPROVER_LABEL[a] ?? a }))} />
            {canEdit && i > 0 && <Button size="icon-sm" variant="ghost" aria-label={`Remove the step from ${x.min || 0} ${home}`} onClick={() => setList(shown.filter((_, j) => j !== i))}><Icon name="close" size={16} /></Button>}
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground">The owner here is {FIRST[kind]}. Steps go in order; nobody approves twice, and nobody approves their own request.{kind === 'expense' ? ' An expense over its budget also needs a manager.' : ''}</p>
      {shown.length > 1 && <p className="text-xs text-muted-foreground">For example, {moneyIn(Math.max(0, (toCents(shown[shown.length - 1]!.min) ?? 0) + 100), home)} needs {shown.map((x) => APPROVER_LABEL[x.approver]?.toLowerCase()).join(', then ')}.</p>}
      <FormError message={error} />
      {canEdit && (
        <div className="flex gap-2">
          {shown.length < 3 && unused.length > 0 && <Button size="sm" variant="ghost" onClick={() => setList([...shown, { min: '', approver: unused[0]! }])}><Icon name="add" size={16} /> Add a step</Button>}
          {list && <Button size="sm" variant="secondary" onClick={() => void save()}>Save</Button>}
          {list && <Button size="sm" variant="ghost" onClick={() => { setList(null); setError(null); }}>Cancel</Button>}
        </div>
      )}
    </div>
  );
}

/** Procurement → Settings (finance): the home currency, exchange rates, and approval limits by amount. */
export function ProcurementSettings() {
  const s = useData('finance-settings', () => financeSettings(), null);
  if (s.error) return <p role="alert" className="text-sm text-destructive">{s.error}</p>;
  if (!s.data) return <p className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-8">
      <HomeCurrency settings={s.data} reload={s.reload} />
      <Rates settings={s.data} />
      <Section title="Approval limits" description={`Who has to agree, by amount in ${s.data.homeCurrency}. A request keeps the steps it started with.`}>
        <div className="grid gap-4 lg:grid-cols-2">
          <Tiers kind="order" home={s.data.homeCurrency} canEdit={s.data.canEdit} />
          <Tiers kind="expense" home={s.data.homeCurrency} canEdit={s.data.canEdit} />
        </div>
      </Section>
    </div>
  );
}
