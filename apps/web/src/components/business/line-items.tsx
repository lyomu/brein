'use client';

import { Button, Dropdown, Field, FormRow, Icon, Input } from '@company-brain/design-system';

import { lineMoney, quoteTotals, type Product } from '@/lib/business';
import { fromCents, moneyIn, percentFromBp, taxOn, toCents } from '@/lib/money';

/**
 * Line items for business documents. Sales lines (quotes, invoices to customers) can come from a product and
 * carry a discount, with one tax rate for the whole document. Purchase lines (orders, vendor invoices) carry
 * their own tax rate and, on an invoice, the order line they bill. Money is worked out as the API does.
 */
export type LineKind = 'sales' | 'purchase';

export interface LineDraft {
  key: string;
  productId: string;
  poLineId: string;
  description: string;
  quantity: string;
  price: string;
  discount: string;
  tax: string;
}

let lineKey = 0;

export const newLine = (over: Partial<LineDraft> = {}): LineDraft => ({
  key: `line-${++lineKey}`,
  productId: '',
  poLineId: '',
  description: '',
  quantity: '1',
  price: '',
  discount: '',
  tax: '',
  ...over,
});

const percentToBp = (text: string) => {
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

export function parseLine(l: LineDraft) {
  return {
    quantity: Number.parseFloat(l.quantity) || 0,
    unitPriceCents: toCents(l.price) ?? 0,
    discountBp: percentToBp(l.discount),
    taxRateBp: percentToBp(l.tax),
  };
}

export interface Money {
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
}

/** One line's amount before document-level tax: after its discount for sales, before its own tax for purchases. */
export function lineAmount(kind: LineKind, l: LineDraft) {
  const p = parseLine(l);
  return kind === 'sales' ? lineMoney(p.quantity, p.unitPriceCents, p.discountBp).total : lineMoney(p.quantity, p.unitPriceCents, 0).gross;
}

/** The document's totals: sales tax at the document's rate on the net, purchase tax line by line. */
export function linesTotals(kind: LineKind, lines: LineDraft[], docTaxBp = 0): Money {
  if (kind === 'sales') return quoteTotals(lines.map(parseLine), docTaxBp);
  let subtotal = 0;
  let tax = 0;
  for (const l of lines) {
    const net = lineAmount('purchase', l);
    subtotal += net;
    tax += taxOn(net, parseLine(l).taxRateBp);
  }
  return { subtotal, discount: 0, tax, total: subtotal + tax };
}

/** Lines as the API takes them on a quote or an invoice to a customer. */
export const salesLinesBody = (lines: LineDraft[]) =>
  lines.map((l) => {
    const p = parseLine(l);
    return { productId: l.productId || null, description: l.description.trim(), quantity: p.quantity, unitPriceCents: p.unitPriceCents, discountBp: p.discountBp };
  });

/** Lines as the API takes them on an order or a vendor invoice. */
export const purchaseLinesBody = (lines: LineDraft[]) =>
  lines.map((l) => {
    const p = parseLine(l);
    return { ...(l.poLineId ? { poLineId: l.poLineId } : {}), description: l.description.trim(), quantity: p.quantity, unitPriceCents: p.unitPriceCents, taxRateBp: p.taxRateBp };
  });

/** Stored lines back into drafts to edit. */
export const draftFrom = (l: { productId?: string | null; poLineId?: string | null; description: string; quantity: number; unitPriceCents: number; discountBp?: number; taxRateBp?: number }) =>
  newLine({
    productId: l.productId ?? '',
    poLineId: l.poLineId ?? '',
    description: l.description,
    quantity: String(l.quantity),
    price: fromCents(l.unitPriceCents),
    discount: percentFromBp(l.discountBp),
    tax: percentFromBp(l.taxRateBp),
  });

/** Every line is described, has a positive quantity, and the whole comes to something. */
export function linesReady(kind: LineKind, lines: LineDraft[]) {
  return lines.length > 0 && lines.every((l) => l.description.trim() && parseLine(l).quantity > 0) && linesTotals(kind, lines).subtotal > 0;
}

export interface LineItemsProps {
  kind: LineKind;
  lines: LineDraft[];
  onChange: (lines: LineDraft[]) => void;
  currency: string;
  /** Sales: the products to pick from. */
  products?: Product[];
  /** Sales: called with a picked product's usual tax rate, so the document can take it when it has none yet. */
  onProductTax?: (taxRateBp: number) => void;
  /** Purchase invoices: the order lines a line can bill, with what is left of each. */
  orderLines?: { id: string; label: string }[];
  /** Ids stay unique when more than one editor is on a page. */
  idPrefix?: string;
}

/** The lines of a document, added, removed and reordered, with each line's amount as it is typed. */
export function LineItems({ kind, lines, onChange, currency, products = [], onProductTax, orderLines, idPrefix = 'li' }: LineItemsProps) {
  const set = (key: string, change: Partial<LineDraft>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...change } : l)));
  const move = (i: number, by: number) => {
    const next = [...lines];
    const [l] = next.splice(i, 1);
    next.splice(i + by, 0, l!);
    onChange(next);
  };
  const pick = (key: string, productId: string) => {
    const p = products.find((x) => x.id === productId);
    if (!p) return set(key, { productId: '' });
    set(key, { productId, description: p.name, price: fromCents(p.unitPriceCents) });
    if (p.taxRateBp) onProductTax?.(p.taxRateBp);
  };
  const offered = products.filter((p) => p.active || lines.some((l) => l.productId === p.id));

  return (
    <div className="space-y-3">
      {lines.length === 0 && <p className="text-sm text-muted-foreground">No lines yet. Add what this is for, line by line.</p>}
      <ol className="space-y-3">
        {lines.map((l, i) => {
          const id = (what: string) => `${idPrefix}-${what}-${l.key}`;
          const unit = products.find((p) => p.id === l.productId)?.unit;
          return (
            <li key={l.key} className="space-y-3 rounded-md border border-border p-3">
              <FormRow>
                {kind === 'sales' && (
                  <Field id={id('p')} label="Product" className="w-56">
                    <Dropdown id={id('p')} value={l.productId} onChange={(v) => pick(l.key, v)} options={[{ value: '', label: 'Typed in' }, ...offered.map((p) => ({ value: p.id, label: `${p.name} · ${moneyIn(p.unitPriceCents, currency)}${p.unit ? ` / ${p.unit}` : ''}` }))]} />
                  </Field>
                )}
                {kind === 'purchase' && orderLines && (
                  <Field id={id('o')} label="Order line" className="w-56">
                    <Dropdown id={id('o')} value={l.poLineId} onChange={(v) => set(l.key, { poLineId: v })} options={[{ value: '', label: 'Not on the order' }, ...orderLines.map((o) => ({ value: o.id, label: o.label }))]} />
                  </Field>
                )}
                <Field id={id('d')} label="Description" className="min-w-56 flex-1">
                  <Input id={id('d')} required maxLength={300} value={l.description} onChange={(e) => set(l.key, { description: e.target.value })} />
                </Field>
              </FormRow>
              <FormRow>
                <Field id={id('q')} label={unit ? `Quantity (${unit})` : 'Quantity'}>
                  <Input id={id('q')} type="number" min={0.01} step="0.01" className="w-28" value={l.quantity} onChange={(e) => set(l.key, { quantity: e.target.value })} />
                </Field>
                <Field id={id('u')} label="Unit price">
                  <Input id={id('u')} type="number" min={0} step="0.01" className="w-32" value={l.price} onChange={(e) => set(l.key, { price: e.target.value })} />
                </Field>
                {kind === 'sales' ? (
                  <Field id={id('x')} label="Discount (%)">
                    <Input id={id('x')} type="number" min={0} max={100} step="0.01" className="w-28" value={l.discount} onChange={(e) => set(l.key, { discount: e.target.value })} />
                  </Field>
                ) : (
                  <Field id={id('t')} label="Tax (%)">
                    <Input id={id('t')} type="number" min={0} max={100} step="0.01" className="w-24" placeholder="0" value={l.tax} onChange={(e) => set(l.key, { tax: e.target.value })} />
                  </Field>
                )}
                <p className="ml-auto self-end pb-2 text-sm font-medium tabular-nums" aria-label={`Amount for line ${i + 1}`}>
                  {moneyIn(lineAmount(kind, l), currency)}
                </p>
                <div className="flex self-end">
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move line ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="arrow_upward" size={16} /></Button>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move line ${i + 1} down`} disabled={i === lines.length - 1} onClick={() => move(i, 1)}><Icon name="arrow_downward" size={16} /></Button>
                  <Button type="button" size="icon-sm" variant="ghost" aria-label={`Remove line ${i + 1}`} onClick={() => onChange(lines.filter((x) => x.key !== l.key))}><Icon name="close" size={16} /></Button>
                </div>
              </FormRow>
            </li>
          );
        })}
      </ol>
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...lines, newLine()])}><Icon name="add" size={16} /> Add line</Button>
    </div>
  );
}

const percent = (bp: number) => `${(bp / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;

/** Subtotal, discount, tax and total, right-aligned under the lines. taxRateBp: the document's rate, shown beside tax. */
export function LineTotals({ totals, currency, taxRateBp }: { totals: Money; currency: string; taxRateBp?: number }) {
  return (
    <dl className="ml-auto grid w-64 grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm tabular-nums" aria-label="Totals">
      <dt className="text-muted-foreground">Subtotal</dt><dd className="text-right">{moneyIn(totals.subtotal, currency)}</dd>
      {totals.discount > 0 && <><dt className="text-muted-foreground">Discount</dt><dd className="text-right">−{moneyIn(totals.discount, currency)}</dd></>}
      {(totals.tax > 0 || !!taxRateBp) && <><dt className="text-muted-foreground">Tax{taxRateBp ? ` (${percent(taxRateBp)})` : ''}</dt><dd className="text-right">{moneyIn(totals.tax, currency)}</dd></>}
      <dt className="border-t border-border pt-1 font-medium">Total</dt><dd className="border-t border-border pt-1 text-right font-semibold">{moneyIn(totals.total, currency)}</dd>
    </dl>
  );
}
