'use client';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import type { BusinessDocument } from '@/lib/documents/business-pdf';
import { moneyIn } from '@/lib/money';

const qty = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const percent = (bp: number) => `${(bp / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;

/** A quote, order, invoice or contract on screen, laid out as its PDF is, from the same description. */
export function DocumentView({ doc }: { doc: BusinessDocument }) {
  const sales = doc.columns !== 'purchase';
  const extra = doc.lines.some((l) => (sales ? l.discountBp : l.taxRateBp));
  return (
    <article className="mx-auto max-w-3xl space-y-6 rounded-lg border border-border bg-card p-8 text-sm text-foreground" aria-label={`${doc.kind} ${doc.number}`}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{doc.kind}</p>
          <h2 className="text-xl font-semibold">{doc.number}</h2>
          {doc.title && <p>{doc.title}</p>}
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-right">
          {doc.meta.filter(([, v]) => v).map(([k, v]) => <Pair key={k} k={k} v={v} />)}
        </dl>
      </header>
      <div className="grid gap-6 sm:grid-cols-2">
        <Party label="From" name={doc.from.name} lines={doc.from.lines} />
        <Party label={doc.to.label} name={doc.to.name} lines={doc.to.lines} />
      </div>
      {doc.lines.length > 0 && (
        <Table stack>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead className="text-right">Unit price</TableHead>
              {extra && <TableHead className="text-right">{sales ? 'Discount' : 'Tax'}</TableHead>}
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {doc.lines.map((l, i) => {
              const bp = sales ? l.discountBp : l.taxRateBp;
              return (
                <TableRow key={i}>
                  <TableCell className="whitespace-normal">{l.description}</TableCell>
                  <TableCell className="text-right tabular-nums">{qty(l.quantity)}{l.unit ? ` ${l.unit}` : ''}</TableCell>
                  <TableCell className="text-right tabular-nums">{moneyIn(l.unitPriceCents, doc.currency)}</TableCell>
                  {extra && <TableCell className="text-right tabular-nums">{bp ? percent(bp) : '–'}</TableCell>}
                  <TableCell className="text-right tabular-nums">{moneyIn(l.amountCents, doc.currency)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {doc.totals.length > 0 && (
        <dl className="ml-auto grid w-64 grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
          {doc.totals.map((t) => (
            <Total key={t.label} label={t.label} value={`${t.cents < 0 ? '−' : ''}${moneyIn(Math.abs(t.cents), doc.currency)}`} strong={t.strong} />
          ))}
        </dl>
      )}
      {doc.sections.filter((s) => s.text.trim()).map((s) => (
        <section key={s.title}>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{s.title}</p>
          <FormattedText text={s.text} />
        </section>
      ))}
    </article>
  );
}

function Pair({ k, v }: { k: string; v: string }) {
  return <><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></>;
}

function Total({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return strong
    ? <><dt className="border-t border-border pt-1 font-medium">{label}</dt><dd className="border-t border-border pt-1 text-right font-semibold">{value}</dd></>
    : <><dt className="text-muted-foreground">{label}</dt><dd className="text-right">{value}</dd></>;
}

function Party({ label, name, lines = [] }: { label: string; name: string; lines?: string[] }) {
  return (
    <section>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="font-medium">{name}</p>
      {lines.filter((l) => l?.trim()).map((l, i) => <p key={i} className="whitespace-pre-line text-muted-foreground">{l}</p>)}
    </section>
  );
}
