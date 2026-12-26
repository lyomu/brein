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
  Field,
  FormRow,
  Icon,
  Input,
  Page,
  Section,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { useHomeCurrency } from '@/components/operations/ops-parts';
import { rows, StatusBadge, useAct } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import {
  acceptQuote,
  createCrmInvoice,
  crmInvoiceHref,
  declineQuote,
  deleteQuote,
  products,
  quote,
  quoteNumber,
  reviseQuote,
  sendQuote,
  updateQuote,
  type Quote,
} from '@/lib/business';
import { quoteDocument } from '@/lib/documents/business-docs';
import { money, percentFromBp } from '@/lib/money';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { DocumentButtons } from './document-buttons';
import { DocumentView } from './document-view';
import { draftFrom, LineItems, LineTotals, linesTotals, salesLinesBody, type LineDraft } from './line-items';
import { quoteHref } from './quotes-table';

const OPEN = ['prospecting', 'proposal', 'negotiation'];

const toBp = (text: string) => {
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/** One quote: an editor while it is a draft, then the document to download or print, with what can happen next. */
export function QuotePage({ id }: { id: string }) {
  const router = useRouter();
  const me = useMe();
  const currency = useHomeCurrency();
  const q = useData(`quote-${id}`, () => quote(id), null as Quote | null);
  const [accepting, setAccepting] = useState(false);
  const act = useAct(q.reload);
  const d = q.data;

  const crumb = <Link href="/operations/crm?tab=quotes" className="hover:underline">Quotes</Link>;
  if (!d) return <Page title={q.error ? 'Quote' : 'Loading…'} breadcrumb={crumb}>{q.error && <p role="alert" className="text-sm text-destructive">{q.error}</p>}</Page>;

  const open = OPEN.includes(d.opportunityStage);
  const revise = () => act(async () => router.push(quoteHref((await reviseQuote(d.id)).id)), 'A new draft is ready to change.');
  const invoiceIt = () => act(async () => router.push(crmInvoiceHref((await createCrmInvoice({ quoteId: d.id })).id)), 'An invoice is drafted from this quote.');
  const doc = () => quoteDocument(d, me.tenant.name, currency);

  return (
    <Page
      title={`${quoteNumber(d.number)} · ${d.title}`}
      breadcrumb={<>{crumb} · <Link href={`/operations/crm/${d.customerId}`} className="hover:underline">{d.customerName}</Link></>}
      description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={d.status} /> <Link href={`/operations/crm/opportunities/${d.opportunityId}`} className="hover:underline">{d.opportunityName}</Link></span>}
      actions={
        <>
          {d.status === 'sent' && <Button size="sm" onClick={() => setAccepting(true)}><Icon name="check" size={16} /> Accepted</Button>}
          {(d.status === 'sent' || d.status === 'expired') && <Button size="sm" variant="outline" onClick={() => void act(() => declineQuote(d.id), 'Marked as declined.')}>Declined</Button>}
          {d.status === 'accepted' && <Button size="sm" onClick={() => void invoiceIt()}><Icon name="receipt_long" size={16} /> Create invoice</Button>}
          {d.status !== 'draft' && open && <Button size="sm" variant="outline" onClick={() => void revise()}><Icon name="content_copy" size={16} /> Revise</Button>}
          <DocumentButtons build={doc} />
        </>
      }
    >
      {d.status === 'draft' && (
        <QuoteEditor key={`${d.id}-${d.lines.length}-${d.totalCents}`} quote={d} currency={currency} onSaved={q.reload} onDeleted={() => router.push(`/operations/crm/${d.customerId}`)} />
      )}
      {d.status === 'expired' && <p className="text-sm text-muted-foreground">This quote passed its valid-until date. Revise it to send a new one.</p>}
      {d.status !== 'draft' && <DocumentView doc={doc()} />}
      {accepting && <AcceptDialog quote={d} onClose={() => setAccepting(false)} onDone={q.reload} />}
    </Page>
  );
}

/** Editing a draft: lines from the product list or typed in, with totals worked out as you type. */
function QuoteEditor({ quote: d, currency, onSaved, onDeleted }: { quote: Quote; currency: string; onSaved: () => Promise<void>; onDeleted: () => void }) {
  const catalogue = useData('crm-products', () => products(), []);
  const [title, setTitle] = useState(d.title);
  const [validUntil, setValidUntil] = useState(d.validUntil ?? '');
  const [tax, setTax] = useState(percentFromBp(d.taxRateBp));
  const [notes, setNotes] = useState(d.notes);
  const [terms, setTerms] = useState(d.terms);
  const [lines, setLines] = useState<LineDraft[]>(() => d.lines.map(draftFrom));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const totals = linesTotals('sales', lines, toBp(tax));

  const body = () => ({ title, validUntil: validUntil || null, taxRateBp: toBp(tax), notes, terms, lines: salesLinesBody(lines) });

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
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void run(() => updateQuote(d.id, body()), 'Quote saved.'); }}>
      <Section title="Details" size="card">
        <FormRow>
          <Field id="q-title" label="Title" className="min-w-64 flex-1"><Input id="q-title" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field id="q-valid" label="Valid until"><Input id="q-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></Field>
          <Field id="q-tax" label="Tax rate (%)"><Input id="q-tax" type="number" min={0} max={100} step="0.01" className="w-28" value={tax} onChange={(e) => setTax(e.target.value)} /></Field>
        </FormRow>
      </Section>
      <Section title="Lines" size="card">
        <LineItems kind="sales" idPrefix="q" lines={lines} onChange={setLines} currency={currency} products={rows(catalogue.data)} onProductTax={(bp) => setTax((t) => t || percentFromBp(bp))} />
        <LineTotals totals={totals} currency={currency} taxRateBp={toBp(tax)} />
      </Section>
      <Section title="Notes and terms" size="card">
        <Field id="q-notes" label="Notes for the customer"><Textarea id="q-notes" rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Field id="q-terms" label="Terms"><Textarea id="q-terms" rows={3} maxLength={5000} placeholder="Payment within 30 days of invoice." value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
      </Section>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !title.trim()}>Save draft</Button>
        <Button type="button" variant="outline" disabled={busy || lines.length === 0} onClick={() => void run(async () => { await updateQuote(d.id, body()); await sendQuote(d.id); }, 'Marked as sent. Download the PDF to send it.')}>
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
