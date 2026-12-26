'use client';

import { useId, useState } from 'react';
import { Button, Dropdown, Field, FormRow, Icon, Input, Textarea, toast } from '@company-brain/design-system';

import { FormDialog, FormPart } from '@/components/records/form-dialog';
import { RecordForm } from '@/components/records/record-form';
import { rows } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { addFile, MAX_FILE_BYTES } from '@/lib/files';
import { fromCents, moneyIn, toCents } from '@/lib/money';
import { financeSettings, fxRates, payExpense, requestExpense, resubmitExpense, updateExpense, type Budget, type Expense } from '@/lib/operations';
import { useData } from '@/lib/use-data';

const YEAR = new Date().getFullYear();
const today = () => new Date().toLocaleDateString('en-CA');

interface ClaimLine {
  key: string;
  category: string;
  description: string;
  amount: string;
  tax: string;
}

let lineKey = 0;
const newLine = (over: Partial<ClaimLine> = {}): ClaimLine => ({ key: `ex-${++lineKey}`, category: '', description: '', amount: '', tax: '', ...over });

/** Lines as the API takes them: what each cost, tax included, and the tax within it. */
export const claimLinesBody = (lines: ClaimLine[]) =>
  lines.map((l) => ({ category: l.category.trim(), description: l.description.trim(), amountCents: toCents(l.amount) ?? 0, taxCents: toCents(l.tax) ?? 0 }));

/** A line is ready with a category and an amount, and tax no more than the amount. */
const lineOk = (l: ClaimLine) => {
  const a = toCents(l.amount);
  const t = toCents(l.tax) ?? 0;
  return !!l.category.trim() && a != null && a > 0 && t >= 0 && t <= a;
};

export interface ExpenseDialogProps {
  budgets: Budget[];
  home: string;
  /** Categories used before, offered as you type. */
  categories: string[];
  /** Change this claim while it waits, or (with resubmit) send it again after a decline. */
  expense?: Expense;
  resubmit?: boolean;
  onClose: () => void;
  onSaved: (e: Expense) => Promise<void>;
}

/**
 * An expense claim in a dialog: when and where the money was spent, what on line by line (each with its
 * category and the tax on the receipt), the budget it comes out of, and the receipt. A foreign amount shows
 * its value in the home currency at today's rate.
 */
export function ExpenseDialog({ budgets, home, categories, expense, resubmit, onClose, onSaved }: ExpenseDialogProps) {
  const settings = useData('finance-settings', () => financeSettings(), null);
  const rates = useData('fx-rates', () => fxRates(), []);
  const listId = useId();
  const [spentOn, setSpentOn] = useState(expense?.spentOn ?? today());
  const [merchant, setMerchant] = useState(expense?.merchant ?? '');
  const [currency, setCurrency] = useState(expense?.currency ?? home);
  const [budgetId, setBudgetId] = useState(expense?.budgetId ?? '');
  const [description, setDescription] = useState(expense?.description ?? '');
  const [lines, setLines] = useState<ClaimLine[]>(() =>
    expense?.lines.length ? expense.lines.map((l) => newLine({ category: l.category, description: l.description, amount: fromCents(l.amountCents), tax: l.taxCents ? fromCents(l.taxCents) : '' })) : [newLine()],
  );
  const [receipt, setReceipt] = useState<File | null>(null);

  const currencies = settings.data?.currencies?.length ? settings.data.currencies : [home];
  const rate = currency === home ? null : rows(rates.data).find((r) => r.currency === currency);
  const total = lines.reduce((n, l) => n + (toCents(l.amount) ?? 0), 0);
  const tax = lines.reduce((n, l) => n + (toCents(l.tax) ?? 0), 0);
  const homeCents = currency === home ? total : rate ? Math.round(total * rate.rateToHome) : null;
  const budget = budgets.find((b) => b.id === budgetId);
  // A claim being changed already counts against its budget as waiting.
  const room = budget ? budget.remainingCents + (expense && expense.budgetId === budget.id && expense.status === 'pending' ? expense.homeAmountCents : 0) : 0;
  const over = budget && homeCents != null && homeCents > room;
  const tooBig = receipt && receipt.size > MAX_FILE_BYTES;
  const set = (key: string, change: Partial<ClaimLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));

  const title = expense ? (resubmit ? 'Send the claim again' : 'Edit claim') : 'New expense';
  return (
    <FormDialog
      title={title}
      description={resubmit ? 'Change what was questioned, then send it for a new decision. The earlier decision stays in its history.' : expense ? 'Changing it starts its approvals again.' : "Its budget's owner decides it; larger amounts may need finance too."}
      submitLabel={resubmit ? 'Send again' : expense ? 'Save' : 'Send claim'}
      ready={lines.length > 0 && lines.every(lineOk) && (currency === home || !!rate) && !tooBig}
      onSubmit={async () => {
        const body = { budgetId: budgetId || null, currency, spentOn: spentOn || null, merchant: merchant.trim(), description: description.trim(), lines: claimLinesBody(lines) };
        const made = expense ? await (resubmit ? resubmitExpense(expense.id, body) : updateExpense(expense.id, body)) : await requestExpense(body);
        if (receipt) {
          try {
            await addFile('expense', made.id, receipt);
          } catch (e) {
            // The claim is saved either way; sending it again would make a second one.
            toast.error(`The claim is saved, but the receipt wasn't: ${errorMessage(e)}. Add it on the claim's page.`);
          }
        }
        await onSaved(made);
      }}
      onClose={onClose}
    >
      <FormPart title="Where and when">
        <FormRow>
          <Field id="ex-when" label="Spent on"><Input id="ex-when" type="date" max={today()} value={spentOn} onChange={(e) => setSpentOn(e.target.value)} /></Field>
          <Field id="ex-merchant" label={<>Where <Optional /></>} className="min-w-48 flex-1"><Input id="ex-merchant" autoFocus maxLength={120} placeholder="Shop, airline, restaurant" value={merchant} onChange={(e) => setMerchant(e.target.value)} /></Field>
          <Field id="ex-currency" label="Currency"><Dropdown id="ex-currency" value={currency} onChange={setCurrency} options={currencies.map((c) => ({ value: c, label: c }))} /></Field>
        </FormRow>
      </FormPart>
      <FormPart title="What it was for">
        <datalist id={listId}>{categories.map((c) => <option key={c} value={c} />)}</datalist>
        <ol className="space-y-3">
          {lines.map((l, i) => (
            <li key={l.key} className="rounded-md border border-border p-3">
              <FormRow>
                <Field id={`${l.key}-c`} label="Category" className="w-44"><Input id={`${l.key}-c`} list={listId} required maxLength={40} placeholder="Travel" value={l.category} onChange={(e) => set(l.key, { category: e.target.value })} /></Field>
                <Field id={`${l.key}-d`} label={<>Description <Optional /></>} className="min-w-40 flex-1"><Input id={`${l.key}-d`} maxLength={300} value={l.description} onChange={(e) => set(l.key, { description: e.target.value })} /></Field>
                <Field id={`${l.key}-a`} label="Amount, tax included"><Input id={`${l.key}-a`} type="number" min={0} step="0.01" className="w-32" value={l.amount} onChange={(e) => set(l.key, { amount: e.target.value })} /></Field>
                <Field id={`${l.key}-t`} label={<>Tax in it <Optional /></>} error={(toCents(l.tax) ?? 0) > (toCents(l.amount) ?? 0) ? 'More than the amount' : null}>
                  <Input id={`${l.key}-t`} type="number" min={0} step="0.01" className="w-28" value={l.tax} onChange={(e) => set(l.key, { tax: e.target.value })} />
                </Field>
                <Button type="button" size="icon-sm" variant="ghost" className="self-end" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Icon name="close" size={16} /></Button>
              </FormRow>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button type="button" size="sm" variant="outline" onClick={() => setLines((ls) => [...ls, newLine()])}><Icon name="add" size={16} /> Add line</Button>
          <p className="text-sm tabular-nums" role="status" aria-label="Claim total">
            Total <strong className="text-foreground">{moneyIn(total, currency)}</strong>{tax > 0 && <span className="text-muted-foreground">, of which tax {moneyIn(tax, currency)}</span>}
          </p>
        </div>
        {currency !== home && total > 0 && (
          <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm">
            {rate ? <>About <strong className="text-foreground">{moneyIn(homeCents ?? 0, home)}</strong> <span className="text-muted-foreground">at {rate.rateToHome} ({rate.source === 'override' ? 'set by finance' : 'ECB'}, {shortDate(rate.onDate)})</span></> : <span className="text-destructive">There is no rate for {currency} yet, so this can&apos;t be sent. Ask finance to add one.</span>}
          </p>
        )}
      </FormPart>
      <FormPart title="Budget and receipt">
        <Field id="ex-budget" label="Budget" hint="Its owner decides the claim; without one, a manager does.">
          <Dropdown id="ex-budget" value={budgetId} onChange={setBudgetId} options={[{ value: '', label: 'No budget' }, ...budgets.filter((b) => b.year === YEAR || b.id === expense?.budgetId).map((b) => ({ value: b.id, label: `${b.name}, ${moneyIn(b.remainingCents, home)} left` }))]} />
        </Field>
        {over && <p className="flex items-center gap-1.5 text-sm text-destructive"><Icon name="error" size={16} />This goes over what is left in {budget.name}, so a manager has to agree too.</p>}
        <Field id="ex-receipt" label={<>Receipt <Optional /></>} hint={expense ? 'Adds to the receipts already on the claim.' : 'A photo or PDF, up to 10 MB. You can add more on the claim afterwards.'} error={tooBig ? 'That file is over 10 MB.' : null}>
          <Input id="ex-receipt" type="file" accept="image/*,application/pdf" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} />
        </Field>
        <Field id="ex-desc" label={<>Anything the approver should know <Optional /></>}><Textarea id="ex-desc" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </FormPart>
    </FormDialog>
  );
}

const Optional = () => <span className="font-normal text-muted-foreground">(optional)</span>;

/** Finance records when an approved claim was paid back, and the reference to find it by. */
export function PayExpenseDialog({ expense: x, onClose, onDone }: { expense: Expense; onClose: () => void; onDone: () => Promise<void> }) {
  return (
    <RecordForm
      title={`Pay ${x.requesterName} back`}
      description={`${moneyIn(x.amountCents, x.currency)} for ${x.category}${x.merchant ? ` at ${x.merchant}` : ''}.`}
      submitLabel="Mark paid"
      initial={{ paidOn: today() }}
      fields={[
        { key: 'paidOn', label: 'Paid on', type: 'date', required: true, half: true },
        { key: 'reference', label: 'Reference', maxLength: 100, half: true, placeholder: 'Bank or payroll reference' },
      ]}
      onSubmit={async (v) => { await payExpense(x.id, { paidOn: v.paidOn || null, reference: v.reference ?? '' }); toast('Marked paid.'); await onDone(); }}
      onClose={onClose}
    />
  );
}
