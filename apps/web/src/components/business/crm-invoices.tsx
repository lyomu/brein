'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Button, DataList, Field, FormRow, Icon, Input, Page, Section, Textarea, toast, type DataColumn } from '@company-brain/design-system';

import { ActionMenu, rows, StatusBadge, useAct, words } from '@/components/records/parts';
import { RecordForm } from '@/components/records/record-form';
import { errorMessage } from '@/lib/api';
import {
  createCrmInvoice,
  crmInvoice,
  crmInvoiceHref,
  crmInvoiceNumber,
  deleteCrmInvoice,
  issueCrmInvoice,
  payCrmInvoice,
  products,
  quoteNumber,
  updateCrmInvoice,
  voidCrmInvoice,
  type CrmInvoice,
  type CrmInvoiceSummary,
  type Customer,
} from '@/lib/business';
import { crmInvoiceDocument } from '@/lib/documents/business-docs';
import { shortDate } from '@/lib/dates';
import { moneyIn, percentFromBp } from '@/lib/money';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { contractHref } from './contracts-table';
import { DocumentButtons } from './document-buttons';
import { DocumentView } from './document-view';
import { draftFrom, LineItems, LineTotals, linesReady, linesTotals, salesLinesBody, type LineDraft } from './line-items';
import { quoteHref } from './quotes-table';

const STATUSES = ['draft', 'issued', 'paid', 'void'].map((s) => ({ value: s, label: words(s) }));
const toBp = (text: string) => {
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const today = () => new Date().toLocaleDateString('en-CA');

/** Invoices to customers, newest first. On a customer's own page the customer column is left out. */
export function CrmInvoicesTable({ invoices, showCustomer = false, empty }: { invoices: CrmInvoiceSummary[]; showCustomer?: boolean; empty?: React.ReactNode }) {
  const columns: DataColumn<CrmInvoiceSummary>[] = [
    { key: 'number', header: 'Invoice', sort: (i) => i.number, cell: (i) => <Link href={crmInvoiceHref(i.id)} className="font-medium text-foreground hover:underline">{crmInvoiceNumber(i.number)}</Link> },
    {
      key: 'title',
      header: 'For',
      sort: (i) => i.title.toLowerCase(),
      cell: (i) => (
        <>
          {i.title}
          {(i.quoteNumber || i.contractTitle) && <span className="block text-xs text-muted-foreground">{i.quoteNumber ? `From ${quoteNumber(i.quoteNumber)}` : `From ${i.contractTitle}`}</span>}
        </>
      ),
    },
    ...(showCustomer ? [{ key: 'customer', header: 'Customer', sort: (i: CrmInvoiceSummary) => i.customerName.toLowerCase(), cell: (i: CrmInvoiceSummary) => <Link href={`/operations/crm/${i.customerId}`} className="hover:underline">{i.customerName}</Link> }] : []),
    { key: 'status', header: 'Status', sort: (i) => i.status, cell: (i) => <span className="flex flex-wrap gap-1"><StatusBadge status={i.status} />{i.overdue && <Badge variant="danger">Overdue</Badge>}</span> },
    { key: 'issued', header: 'Issued', sort: (i) => i.issuedOn ?? null, cell: (i) => shortDate(i.issuedOn) || '–' },
    { key: 'due', header: 'Due', sort: (i) => i.dueOn ?? null, cell: (i) => (i.dueOn ? <span className={i.overdue ? 'font-medium text-destructive' : undefined}>{shortDate(i.dueOn)}</span> : '–') },
    { key: 'total', header: 'Total', align: 'right', sort: (i) => i.totalCents, cell: (i) => moneyIn(i.totalCents, i.currency) },
  ];
  return (
    <DataList
      label="Invoices"
      rows={invoices}
      rowKey={(i) => i.id}
      columns={columns}
      initialSort={{ key: 'number', desc: true }}
      search={showCustomer ? (i) => `${crmInvoiceNumber(i.number)} ${i.title} ${i.customerName}` : undefined}
      filters={showCustomer ? [{ key: 'status', label: 'Status', options: [...STATUSES, { value: 'overdue', label: 'Overdue' }], matches: (i, v) => (v === 'overdue' ? i.overdue : i.status === v) }] : undefined}
      empty={empty}
    />
  );
}

/** A blank invoice for a customer; one from a quote or a contract starts on that page. */
export function NewCrmInvoiceForm({ customers, customerId, onClose }: { customers: Customer[]; customerId?: string; onClose: () => void }) {
  const router = useRouter();
  return (
    <RecordForm
      title="New invoice"
      description="It starts as a draft you can change. To invoice an accepted quote or a contract, use Create invoice on it, which copies its lines."
      submitLabel="Write invoice"
      initial={{ customerId: customerId ?? '' }}
      fields={customerId ? [] : [{ key: 'customerId', label: 'Customer', type: 'select', required: true, options: customers.map((c) => ({ value: c.id, label: c.name })) }]}
      onSubmit={async (v) => router.push(crmInvoiceHref((await createCrmInvoice({ customerId: customerId ?? v.customerId })).id))}
      onClose={onClose}
    />
  );
}

/** One invoice to a customer: an editor while it is a draft, then the document, paid or voided. */
export function CrmInvoicePage({ id }: { id: string }) {
  const router = useRouter();
  const me = useMe();
  const inv = useData(`crm-invoice-${id}`, () => crmInvoice(id), null as CrmInvoice | null);
  const act = useAct(inv.reload);
  const [paying, setPaying] = useState(false);
  const d = inv.data;
  const crumb = <Link href="/operations/crm?tab=invoices" className="hover:underline">Invoices</Link>;
  if (!d) return <Page title={inv.error ? 'Invoice' : 'Loading…'} breadcrumb={crumb}>{inv.error && <p role="alert" className="text-sm text-destructive">{inv.error}</p>}</Page>;
  const doc = () => crmInvoiceDocument(d, me.tenant.name);
  const source = d.quoteId ? <Link href={quoteHref(d.quoteId)} className="hover:underline">From {quoteNumber(d.quoteNumber ?? 0)}</Link> : d.contractId ? <Link href={contractHref(d.contractId)} className="hover:underline">From {d.contractTitle}</Link> : null;

  return (
    <Page
      title={`${crmInvoiceNumber(d.number)} · ${d.title}`}
      breadcrumb={<>{crumb} · <Link href={`/operations/crm/${d.customerId}`} className="hover:underline">{d.customerName}</Link></>}
      description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={d.status} />{d.overdue && <Badge variant="danger">Overdue</Badge>} {source}</span>}
      actions={
        <>
          {d.status === 'issued' && <Button size="sm" onClick={() => setPaying(true)}><Icon name="payments" size={16} /> Record payment</Button>}
          <DocumentButtons build={doc} />
          {d.status === 'issued' && (
            <ActionMenu
              label="Invoice actions"
              actions={[{ label: 'Void', icon: 'block', onSelect: () => { if (window.confirm(`Void ${crmInvoiceNumber(d.number)}? It stays on record but no longer counts as owed.`)) void act(() => voidCrmInvoice(d.id), 'Invoice voided.'); } }]}
            />
          )}
        </>
      }
    >
      {d.status === 'draft' ? (
        <InvoiceEditor key={`${d.id}-${d.lines.length}-${d.totalCents}`} invoice={d} onSaved={inv.reload} onDeleted={() => router.push(`/operations/crm/${d.customerId}`)} />
      ) : (
        <>
          {d.status === 'paid' && <p role="status" className="text-sm text-muted-foreground">Paid {shortDate(d.paidOn)}{d.paymentReference && `, reference ${d.paymentReference}`}.</p>}
          {d.status === 'void' && <p role="status" className="text-sm text-muted-foreground">This invoice is void. It is kept on record and is not owed.</p>}
          <DocumentView doc={doc()} />
        </>
      )}
      {paying && (
        <RecordForm
          title={`Payment for ${crmInvoiceNumber(d.number)}`}
          description={`${moneyIn(d.totalCents, d.currency)} from ${d.customerName}.`}
          submitLabel="Record payment"
          initial={{ paidOn: today() }}
          fields={[
            { key: 'paidOn', label: 'Paid on', type: 'date', required: true, half: true },
            { key: 'reference', label: 'Reference', maxLength: 100, half: true, placeholder: 'From the bank statement' },
          ]}
          onSubmit={async (v) => { await payCrmInvoice(d.id, { paidOn: v.paidOn || null, reference: v.reference ?? '' }); toast('Marked as paid.'); await inv.reload(); }}
          onClose={() => setPaying(false)}
        />
      )}
    </Page>
  );
}

function InvoiceEditor({ invoice: d, onSaved, onDeleted }: { invoice: CrmInvoice; onSaved: () => Promise<void>; onDeleted: () => void }) {
  const catalogue = useData('crm-products', () => products(), []);
  const [title, setTitle] = useState(d.title);
  const [issuedOn, setIssuedOn] = useState(d.issuedOn ?? '');
  const [dueOn, setDueOn] = useState(d.dueOn ?? '');
  const [tax, setTax] = useState(percentFromBp(d.taxRateBp));
  const [notes, setNotes] = useState(d.notes);
  const [terms, setTerms] = useState(d.terms);
  const [lines, setLines] = useState<LineDraft[]>(() => d.lines.map(draftFrom));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const totals = linesTotals('sales', lines, toBp(tax));
  const body = () => ({ title, issuedOn: issuedOn || null, dueOn: dueOn || null, currency: d.currency, taxRateBp: toBp(tax), notes, terms, lines: salesLinesBody(lines) });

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
    <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void run(() => updateCrmInvoice(d.id, body()), 'Invoice saved.'); }}>
      <Section title="Details" size="card" description={`To ${d.billTo.name || d.customerName}${d.billTo.contactName ? `, for ${d.billTo.contactName}` : ''}. Add a billing address on the customer to have it printed.`}>
        <FormRow>
          <Field id="ci-title" label="Title" className="min-w-64 flex-1"><Input id="ci-title" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field id="ci-tax" label="Tax rate (%)"><Input id="ci-tax" type="number" min={0} max={100} step="0.01" className="w-28" value={tax} onChange={(e) => setTax(e.target.value)} /></Field>
        </FormRow>
        <FormRow>
          <Field id="ci-issued" label="Issue date" hint="Today when issued, if left empty."><Input id="ci-issued" type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} /></Field>
          <Field id="ci-due" label="Due" hint="30 days after issue, if left empty."><Input id="ci-due" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} /></Field>
        </FormRow>
      </Section>
      <Section title="Lines" size="card">
        <LineItems kind="sales" idPrefix="ci" lines={lines} onChange={setLines} currency={d.currency} products={rows(catalogue.data)} onProductTax={(bp) => setTax((t) => t || percentFromBp(bp))} />
        <LineTotals totals={totals} currency={d.currency} taxRateBp={toBp(tax)} />
      </Section>
      <Section title="Notes and payment terms" size="card">
        <Field id="ci-notes" label="Notes for the customer"><Textarea id="ci-notes" rows={3} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <Field id="ci-terms" label="Payment terms"><Textarea id="ci-terms" rows={3} maxLength={5000} placeholder="Pay by bank transfer to …" value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
      </Section>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy || !title.trim()}>Save draft</Button>
        <Button type="button" variant="outline" disabled={busy || !linesReady('sales', lines)} onClick={() => void run(async () => { await updateCrmInvoice(d.id, body()); await issueCrmInvoice(d.id); }, 'Issued. Download the PDF to send it.')}>
          <Icon name="send" size={16} /> Save and issue
        </Button>
        <Button type="button" variant="ghost" className="ml-auto" disabled={busy} onClick={() => { if (window.confirm('Delete this draft?')) void deleteCrmInvoice(d.id).then(onDeleted, (e) => setError(errorMessage(e))); }}>
          <Icon name="delete" size={16} /> Delete draft
        </Button>
      </div>
    </form>
  );
}
