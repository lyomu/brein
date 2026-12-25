'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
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

import { FormattedText } from '@/components/formatted-text';
import { rows, StatusBadge, useAct } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import {
  acceptQuote,
  declineQuote,
  deleteQuote,
  lineMoney,
  products,
  quote,
  quoteNumber,
  quoteTotals,
  reviseQuote,
  sendQuote,
  updateQuote,
  type Quote,
} from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { fromCents, money, toCents } from '@/lib/money';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { quoteHref } from './quotes-table';

const OPEN = ['prospecting', 'proposal', 'negotiation'];

/* Printing shows the quote document alone, without the app around it. */
const PRINT_CSS = `@media print {
  body * { visibility: hidden !important; }
  .quote-print, .quote-print * { visibility: visible !important; }
  .quote-print { position: absolute; inset: 0 auto auto 0; width: 100%; padding: 0; }
}`;

const percent = (bp: number) => `${(bp / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
const toBp = (text: string) => {
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const qty = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** One quote: an editor while it is a draft, then a document to print or save as PDF, with what can happen next. */
export function QuotePage({ id }: { id: string }) {
  const router = useRouter();
  const me = useMe();
  const q = useData(`quote-${id}`, () => quote(id), null as Quote | null);
  const [accepting, setAccepting] = useState(false);
  const act = useAct(q.reload);
  const d = q.data;

  const crumb = <Link href="/operations/customers?tab=quotes" className="hover:underline">Quotes</Link>;
  if (!d) return <Page title={q.error ? 'Quote' : 'Loading…'} breadcrumb={crumb}>{q.error && <p role="alert" className="text-sm text-destructive">{q.error}</p>}</Page>;

  const open = OPEN.includes(d.opportunityStage);
  const revise = () => act(async () => router.push(quoteHref((await reviseQuote(d.id)).id)), 'A new draft is ready to change.');

  return (
    <Page
      title={`${quoteNumber(d.number)} · ${d.title}`}
      breadcrumb={<>{crumb} · <Link href={`/operations/customers/${d.customerId}`} className="hover:underline">{d.customerName}</Link></>}
      description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={d.status} /> {d.opportunityName}</span>}
      actions={
        <>
          {d.status === 'sent' && <Button size="sm" onClick={() => setAccepting(true)}><Icon name="check" size={16} /> Accepted</Button>}
          {(d.status === 'sent' || d.status === 'expired') && <Button size="sm" variant="outline" onClick={() => void act(() => declineQuote(d.id), 'Marked as declined.')}>Declined</Button>}
          {d.status !== 'draft' && open && <Button size="sm" variant="outline" onClick={() => void revise()}><Icon name="content_copy" size={16} /> Revise</Button>}
          <Button size="sm" variant="outline" onClick={() => window.print()}><Icon name="print" size={16} /> Print or save as PDF</Button>
        </>
      }
    >
      <style>{PRINT_CSS}</style>
      {d.status === 'draft' && (
        <QuoteEditor key={`${d.id}-${d.lines.length}-${d.totalCents}`} quote={d} onSaved={q.reload} onDeleted={() => router.push(`/operations/customers/${d.customerId}`)} />
      )}
      {d.status === 'expired' && <p className="text-sm text-muted-foreground">This quote passed its valid-until date. Revise it to send a new one.</p>}
      <div className={d.status === 'draft' ? 'hidden print:block' : undefined}>
        <QuoteDocument quote={d} from={me.tenant.name} />
      </div>
      {accepting && <AcceptDialog quote={d} onClose={() => setAccepting(false)} onDone={q.reload} />}
    </Page>
  );
}

/** The quote as the customer sees it. */
export function QuoteDocument({ quote: d, from }: { quote: Quote; from: string }) {
  return (
    <article className="quote-print mx-auto max-w-3xl space-y-6 rounded-lg border border-border bg-card p-8 text-sm text-foreground print:border-0">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Quote</p>
          <h2 className="text-xl font-semibold">{quoteNumber(d.number)}</h2>
          <p>{d.title}</p>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-right">
          <dt className="text-muted-foreground">From</dt><dd>{from}</dd>
          <dt className="text-muted-foreground">Date</dt><dd>{shortDate(d.sentAt ?? d.createdOn)}</dd>
          <dt className="text-muted-foreground">Valid until</dt><dd>{shortDate(d.validUntil) || '–'}</dd>
        </dl>
      </header>
      <section>
        <p className="text-xs uppercase tracking-wide text-muted-foreground">For</p>
        <p className="font-medium">{d.customerName}</p>
        {d.recipient && <p className="text-muted-foreground">{[d.recipient.name, d.recipient.jobTitle, d.recipient.email].filter(Boolean).join(' · ')}</p>}
      </section>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead className="text-right">Quantity</TableHead>
            <TableHead className="text-right">Unit price</TableHead>
            <TableHead className="text-right">Discount</TableHead>
            <TableHead className="text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {d.lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell className="whitespace-normal">{l.description}</TableCell>
              <TableCell className="text-right tabular-nums">{qty(l.quantity)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(l.unitPriceCents)}</TableCell>
              <TableCell className="text-right tabular-nums">{l.discountBp ? percent(l.discountBp) : '–'}</TableCell>
              <TableCell className="text-right tabular-nums">{money(l.totalCents)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Totals subtotal={d.subtotalCents} discount={d.discountCents} tax={d.taxCents} taxRateBp={d.taxRateBp} total={d.totalCents} />
      {d.notes && <section><p className="text-xs uppercase tracking-wide text-muted-foreground">Notes</p><FormattedText text={d.notes} /></section>}
      {d.terms && <section><p className="text-xs uppercase tracking-wide text-muted-foreground">Terms</p><FormattedText text={d.terms} /></section>}
    </article>
  );
}

function Totals({ subtotal, discount, tax, taxRateBp, total }: { subtotal: number; discount: number; tax: number; taxRateBp: number; total: number }) {
  return (
    <dl className="ml-auto grid w-64 grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
      <dt className="text-muted-foreground">Subtotal</dt><dd className="text-right">{money(subtotal)}</dd>
      {discount > 0 && <><dt className="text-muted-foreground">Discount</dt><dd className="text-right">−{money(discount)}</dd></>}
      {taxRateBp > 0 && <><dt className="text-muted-foreground">Tax ({percent(taxRateBp)})</dt><dd className="text-right">{money(tax)}</dd></>}
      <dt className="border-t border-border pt-1 font-medium">Total</dt><dd className="border-t border-border pt-1 text-right font-semibold">{money(total)}</dd>
    </dl>
  );
}

interface LineDraft {
  key: string;
  productId: string;
  description: string;
  quantity: string;
  price: string;
  discount: string;
}

let lineKey = 0;
const nextKey = () => `l${++lineKey}`;

/** Editing a draft: lines from the product list or typed in, with totals worked out as you type. */
export function QuoteEditor({ quote: d, onSaved, onDeleted }: { quote: Quote; onSaved: () => Promise<void>; onDeleted: () => void }) {
  const catalogue = useData('crm-products', () => products(), []);
  const [title, setTitle] = useState(d.title);
  const [validUntil, setValidUntil] = useState(d.validUntil ?? '');
  const [tax, setTax] = useState(d.taxRateBp ? String(d.taxRateBp / 100) : '');
  const [notes, setNotes] = useState(d.notes);
  const [terms, setTerms] = useState(d.terms);
  const [lines, setLines] = useState<LineDraft[]>(() =>
    d.lines.map((l) => ({ key: nextKey(), productId: l.productId ?? '', description: l.description, quantity: String(l.quantity), price: fromCents(l.unitPriceCents), discount: l.discountBp ? String(l.discountBp / 100) : '' })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const all = rows(catalogue.data);
  const offered = all.filter((p) => p.active || lines.some((l) => l.productId === p.id));

  const parsed = lines.map((l) => ({ quantity: Number.parseFloat(l.quantity) || 0, unitPriceCents: toCents(l.price) ?? 0, discountBp: toBp(l.discount) }));
  const totals = quoteTotals(parsed, toBp(tax));

  const set = (key: string, change: Partial<LineDraft>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const pick = (key: string, productId: string) => {
    const p = all.find((x) => x.id === productId);
    set(key, p ? { productId, description: p.name, price: fromCents(p.unitPriceCents) } : { productId: '' });
  };
  const add = () => setLines((ls) => [...ls, { key: nextKey(), productId: '', description: '', quantity: '1', price: '', discount: '' }]);

  const body = () => ({
    title,
    validUntil: validUntil || null,
    taxRateBp: toBp(tax),
    notes,
    terms,
    lines: lines.map((l, i) => ({ productId: l.productId || null, description: l.description, quantity: Number.parseFloat(l.quantity) || 0, unitPriceCents: parsed[i]!.unitPriceCents, discountBp: parsed[i]!.discountBp })),
  });

  async function run(change: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError(null);
    try {
      await change();
      toast(done);
      await onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-6 print:hidden" onSubmit={(e) => { e.preventDefault(); void run(() => updateQuote(d.id, body()), 'Quote saved.'); }}>
      <Section title="Details" size="card">
        <FormRow>
          <Field id="q-title" label="Title" className="min-w-64 flex-1"><Input id="q-title" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field id="q-valid" label="Valid until"><Input id="q-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></Field>
          <Field id="q-tax" label="Tax rate (%)"><Input id="q-tax" type="number" min={0} max={100} step="0.01" className="w-28" value={tax} onChange={(e) => setTax(e.target.value)} /></Field>
        </FormRow>
      </Section>
      <Section title="Lines" size="card" actions={<Button type="button" size="sm" variant="ghost" onClick={add}><Icon name="add" size={16} /> Add line</Button>}>
        {lines.length === 0 && <p className="text-sm text-muted-foreground">Add what you are offering, from your products or typed in.</p>}
        <ol className="space-y-3">
          {lines.map((l, i) => (
            <li key={l.key} className="space-y-3 rounded-md border border-border p-3">
              <FormRow>
                <Field id={`q-p-${l.key}`} label="Product" className="w-56">
                  <Dropdown id={`q-p-${l.key}`} value={l.productId} onChange={(v) => pick(l.key, v)} options={[{ value: '', label: 'Typed in' }, ...offered.map((p) => ({ value: p.id, label: `${p.name} · ${money(p.unitPriceCents)}` }))]} />
                </Field>
                <Field id={`q-d-${l.key}`} label="Description" className="min-w-56 flex-1"><Input id={`q-d-${l.key}`} maxLength={300} value={l.description} onChange={(e) => set(l.key, { description: e.target.value })} /></Field>
              </FormRow>
              <FormRow>
                <Field id={`q-q-${l.key}`} label="Quantity"><Input id={`q-q-${l.key}`} type="number" min={0.01} step="0.01" className="w-28" value={l.quantity} onChange={(e) => set(l.key, { quantity: e.target.value })} /></Field>
                <Field id={`q-u-${l.key}`} label="Unit price"><Input id={`q-u-${l.key}`} type="number" min={0} step="0.01" className="w-32" value={l.price} onChange={(e) => set(l.key, { price: e.target.value })} /></Field>
                <Field id={`q-x-${l.key}`} label="Discount (%)"><Input id={`q-x-${l.key}`} type="number" min={0} max={100} step="0.01" className="w-28" value={l.discount} onChange={(e) => set(l.key, { discount: e.target.value })} /></Field>
                <p className="ml-auto self-end pb-2 text-sm font-medium tabular-nums" aria-label={`Amount for line ${i + 1}`}>
                  {money(lineMoney(parsed[i]!.quantity, parsed[i]!.unitPriceCents, parsed[i]!.discountBp).total)}
                </p>
                <Button type="button" size="icon-sm" variant="ghost" className="self-end" aria-label={`Remove line ${i + 1}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Icon name="close" size={16} /></Button>
              </FormRow>
            </li>
          ))}
        </ol>
        <Totals subtotal={totals.subtotal} discount={totals.discount} tax={totals.tax} taxRateBp={toBp(tax)} total={totals.total} />
      </Section>
      <Section title="Notes and terms" size="card">
        <Field id="q-notes" label="Notes for the customer"><Textarea id="q-notes" rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Field id="q-terms" label="Terms"><Textarea id="q-terms" rows={3} maxLength={5000} placeholder="Payment within 30 days of invoice." value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
      </Section>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !title.trim()}>Save draft</Button>
        <Button type="button" variant="outline" disabled={busy || lines.length === 0} onClick={() => void run(async () => { await updateQuote(d.id, body()); await sendQuote(d.id); }, 'Marked as sent. Print it or save it as a PDF to send.')}>
          <Icon name="send" size={16} /> Save and mark sent
        </Button>
        <Button type="button" variant="ghost" className="ml-auto" disabled={busy} onClick={() => { if (window.confirm('Delete this draft?')) void deleteQuote(d.id).then(onDeleted, (e) => setError(errorMessage(e))); }}>
          <Icon name="delete" size={16} /> Delete draft
        </Button>
      </div>
    </form>
  );
}

function AcceptDialog({ quote: d, onClose, onDone }: { quote: Quote; onClose: () => void; onDone: () => Promise<void> }) {
  const [won, setWon] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function accept() {
    setBusy(true);
    try {
      await acceptQuote(d.id, won);
      toast(won ? 'Accepted and won. Its contract is drafted.' : 'Accepted. The deal now carries this total.');
      await onDone();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>The customer accepted {quoteNumber(d.number)}</DialogTitle>
          <DialogDescription>{d.opportunityName} becomes worth {money(d.totalCents)}. Other quotes still waiting on this deal are marked declined.</DialogDescription>
        </DialogHeader>
        <label htmlFor="accept-won" className="flex items-center gap-3 py-2 text-sm">
          <Checkbox id="accept-won" checked={won} onCheckedChange={(v) => setWon(v === true)} />
          Mark the deal won too, which drafts its contract and starts onboarding
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={busy} onClick={() => void accept()}>Mark accepted</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
