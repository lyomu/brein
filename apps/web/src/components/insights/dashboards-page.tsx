'use client';

import Link from 'next/link';
import { EmptyState, Page, Section, StatGroup } from '@company-brain/design-system';

import { figureText, getOverview, type Figure, type Series } from '@/lib/integrations';
import { useData } from '@/lib/use-data';

/* Where each figure comes from. A figure with no page of its own stays plain text. */
const SOURCE: Record<string, string> = {
  open: '/work/projects', overdue: '/insights/risks', projects: '/work/projects',
  goals: '/work/goals', krs: '/work/goals', decisions: '/knowledge/decisions',
  members: '/people/directory', onboarding: '/operations/people?tab=onboarding', leave: '/operations/people?tab=leave',
  reqOpen: '/operations/requests?tab=queue', reqLate: '/operations/requests?tab=queue', reqDone: '/operations/requests?tab=report', reqHours: '/operations/requests?tab=report',
  budget: '/operations/finance?tab=budgets', spent: '/operations/finance?tab=expenses', pending: '/operations/finance?tab=expenses', assets: '/operations/assets',
  connected: '/admin/integrations', attention: '/admin/integrations', channels: '/communication/channels',
};

function FigureValue({ figure }: { figure: Figure }) {
  const href = SOURCE[figure.key];
  const text = figureText(figure);
  return href ? <Link href={href} aria-label={`${figure.label}: ${text}`} className="hover:underline">{text}</Link> : <>{text}</>;
}

/** Insights → Dashboards: workspace-wide counts for managers, and two weeks of activity. Counts only, never titles or messages. */
export function DashboardsPage() {
  const o = useData('insights-overview', () => getOverview(), { sections: [], series: [], asOf: '' });
  const sections = o.data && Array.isArray(o.data.sections) ? o.data.sections : [];
  const series = o.data && Array.isArray(o.data.series) ? o.data.series : [];
  return (
    <Page title="Dashboards" description={o.data?.asOf ? `Counts for the whole workspace, as of ${new Date(o.data.asOf).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. Choose a figure to see where it comes from.` : 'Counts for the whole workspace.'}>
        {o.error && <p role="alert" className="text-sm text-destructive">{o.error}</p>}
        {!o.error && o.data && sections.length === 0 && <EmptyState icon="dashboard" title="No numbers yet" description="Reports show up here for people who manage the workspace." />}
        {sections.map((s) => (
          <Section key={s.key} title={s.title}>
            <StatGroup stats={s.figures.map((f) => ({ label: f.label, value: <FigureValue figure={f} /> }))} />
          </Section>
        ))}
        {series.length > 0 && (
          <Section title="The last two weeks" description="Dark bars are new, light bars are finished.">
            <div className="grid gap-3 lg:grid-cols-3">{series.map((s) => <Bars key={s.name} series={s} />)}</div>
          </Section>
        )}
      </Page>
  );
}

function Bars({ series }: { series: Series }) {
  const max = Math.max(1, ...series.days.map((d) => Math.max(d.created, d.completed)));
  const total = series.days.reduce((n, d) => n + d.created, 0);
  const done = series.days.reduce((n, d) => n + d.completed, 0);
  return (
    <figure className="rounded-lg border border-border bg-card p-4">
      <figcaption className="mb-2 text-xs text-muted-foreground">
        {series.name}: {total} new{done > 0 ? `, ${done} finished` : ''}
      </figcaption>
      <div role="img" aria-label={`${series.name} per day: ${series.days.map((d) => `${d.day} ${d.created}`).join(', ')}`} className="flex h-16 items-end gap-0.5">
        {series.days.map((d) => (
          <div key={d.day} className="flex h-full flex-1 items-end gap-px" title={`${d.day}: ${d.created} new, ${d.completed} finished`}>
            <div className="w-1/2 bg-foreground" style={{ height: `${(d.created / max) * 100}%` }} />
            <div className="w-1/2 bg-muted-foreground/40" style={{ height: `${(d.completed / max) * 100}%` }} />
          </div>
        ))}
      </div>
    </figure>
  );
}
