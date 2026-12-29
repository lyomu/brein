'use client';

import Link from '@/lib/nav';
import { Fragment, type ReactNode } from 'react';
import { Badge, cn, Icon } from '@company-brain/design-system';

import { BarChart, ChartCard, ChartTable, type ChartRow } from '@/components/charts';
import type { Briefing, BriefingFact } from '@/lib/insights-ai';

const SECTIONS: Record<string, { icon: string; tone: string }> = {
  'what is going well': { icon: 'check_circle', tone: 'text-success' },
  'risks and blockers': { icon: 'warning', tone: 'text-warning' },
  'where to look next': { icon: 'explore', tone: 'text-primary' },
};

/** A citation [F3] becomes a small link to the page behind that fact; the fact itself is its label. */
function withCitations(text: string, facts: Map<number, BriefingFact>): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(/\[F(\d+)]/g)) {
    const n = Number(m[1]);
    out.push(text.slice(last, m.index));
    const f = facts.get(n);
    const chip = 'ml-0.5 inline-flex items-center rounded bg-secondary px-1 align-baseline text-[11px] font-medium text-secondary-foreground';
    out.push(
      f?.link ? (
        <Link key={`${m.index}`} href={f.link} title={f.text} aria-label={`Fact ${n}: ${f.text}`} className={cn(chip, 'hover:bg-primary hover:text-primary-foreground')}>F{n}</Link>
      ) : (
        <span key={`${m.index}`} title={f?.text} aria-label={f ? `Fact ${n}: ${f.text}` : undefined} className={chip}>F{n}</span>
      ),
    );
    last = (m.index ?? 0) + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

/** The written briefing as a headline and sections, from the plain text the writer returns. */
export function BriefingBody({ briefing }: { briefing: Briefing }) {
  const facts = new Map(briefing.factList.map((f) => [f.n, f]));
  if (!briefing.ai) {
    return (
      <div className="space-y-2">
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Icon name="info" size={16} />The AI writer was not available, so these are the figures as they stand.</p>
        <ul className="space-y-1 text-sm">
          {briefing.factList.map((f) => (
            <li key={f.n}>{f.link ? <Link href={f.link} className="hover:underline">{f.text}</Link> : f.text}</li>
          ))}
        </ul>
      </div>
    );
  }
  const lines = briefing.body.split('\n').map((l) => l.trim()).filter(Boolean);
  const [headline, ...rest] = lines;
  const groups: { title: string; items: string[] }[] = [];
  for (const l of rest) {
    if (l.startsWith('- ') || l.startsWith('• ')) {
      if (!groups.length) groups.push({ title: '', items: [] });
      groups[groups.length - 1]!.items.push(l.slice(2));
    } else groups.push({ title: l.replace(/:$/, ''), items: [] });
  }
  return (
    <div className="space-y-4">
      {headline && <p className="text-lg font-semibold leading-snug text-foreground">{withCitations(headline, facts)}</p>}
      <div className="grid gap-3 md:grid-cols-3">
        {groups.map((g, i) => {
          const look = SECTIONS[g.title.toLowerCase()];
          return (
            <section key={i} aria-label={g.title || 'Notes'} className="rounded-lg border border-border bg-card p-3">
              {g.title && (
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                  {look && <Icon name={look.icon} size={16} className={look.tone} />}
                  {g.title}
                </h3>
              )}
              <ul className="space-y-1.5 text-sm text-foreground">
                {g.items.map((it, j) => <li key={j} className="leading-snug">{withCitations(it, facts)}</li>)}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** Figures that have a previous period, side by side, as a small chart with its table. */
export function BriefingFigures({ briefing }: { briefing: Briefing }) {
  const compared = briefing.factList.filter((f) => f.value != null && f.previous != null);
  const label = (f: BriefingFact) => f.text.replace(/ = .*$/, '').replace(/^[^:]+: /, '');
  const rows: ChartRow[] = compared.map((f) => ({ x: String(f.n), label: label(f), values: { before: f.previous ?? 0, now: f.value ?? 0 } }));
  const series = [{ key: 'before', name: briefing.period === 'daily' ? 'The day before' : 'The week before', slot: 2 }, { key: 'now', name: briefing.period === 'daily' ? 'Today' : 'This week', slot: 1 }];
  return (
    <div className="space-y-4">
      {rows.length > 0 && (
        <ChartCard title="Compared with the period before" table={<ChartTable xName="Figure" rows={rows} series={series} />}>
          <BarChart horizontal rows={rows} series={series} summary={`${rows.length} figures compared with the period before`} />
        </ChartCard>
      )}
      <details className="rounded-lg border border-border p-3 text-sm">
        <summary className="cursor-pointer font-medium">All the figures behind it ({briefing.factList.length})</summary>
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground"><th className="py-1 pr-2 font-medium">#</th><th className="py-1 pr-2 font-medium">Fact</th><th className="py-1 text-right font-medium">Change</th></tr>
          </thead>
          <tbody>
            {briefing.factList.map((f) => {
              const diff = f.value != null && f.previous != null ? f.value - f.previous : null;
              return (
                <tr key={f.n} className="border-b border-border last:border-0 align-top">
                  <td className="py-1 pr-2 text-muted-foreground tabular-nums">F{f.n}</td>
                  <td className="py-1 pr-2">{f.link ? <Link href={f.link} className="hover:underline">{f.text}</Link> : f.text}</td>
                  <td className="py-1 text-right tabular-nums">{diff === null ? '' : diff === 0 ? 'same' : <Fragment>{diff > 0 ? '↑' : '↓'} {Math.abs(diff)}</Fragment>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export function BriefingTitle({ b }: { b: Briefing }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="text-base font-semibold">{b.period === 'daily' ? 'Daily' : 'Weekly'} briefing{b.scopeKind === 'company' ? '' : `: ${b.scopeName}`}</h2>
      <Badge variant="outline">{b.scopeKind === 'company' ? 'Company' : b.scopeKind === 'team' ? 'Team' : 'Project'}</Badge>
      {!b.ai && <Badge variant="warning">Facts only</Badge>}
      {b.scheduled && <Badge variant="neutral"><Icon name="schedule" size={14} />Scheduled</Badge>}
      <span className="text-xs text-muted-foreground">{b.mine ? '' : `From ${b.writerName} · `}{new Date(b.createdAt).toLocaleString()}</span>
    </div>
  );
}
