'use client';

import { EmptyState } from '@company-brain/design-system';

import { figureText, getOverview, type Series } from '@/lib/integrations';
import { useData } from '@/lib/use-data';

/** Insights → Dashboards: workspace-wide counts for managers, and two weeks of activity. Counts only, never titles or messages. */
export function DashboardsPage() {
  const o = useData('insights-overview', () => getOverview(), { sections: [], series: [], asOf: '' });
  const sections = o.data && Array.isArray(o.data.sections) ? o.data.sections : [];
  const series = o.data && Array.isArray(o.data.series) ? o.data.series : [];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Dashboards</h1></header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {o.error && <p role="alert" className="text-sm text-destructive">{o.error}</p>}
        {!o.error && sections.length === 0 && <EmptyState icon="dashboard" title="No numbers yet" description="Reports show up here for people who manage the workspace." />}
        {sections.map((s) => (
          <section key={s.key} aria-labelledby={`sec-${s.key}`}>
            <h2 id={`sec-${s.key}`} className="mb-2 text-xs font-semibold text-foreground">{s.title}</h2>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {s.figures.map((f) => (
                <div key={f.key} className="rounded-md border border-border p-3">
                  <dt className="text-xs text-muted-foreground">{f.label}</dt>
                  <dd className="text-sm font-semibold text-foreground">{figureText(f)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
        {series.length > 0 && (
          <section aria-labelledby="sec-activity">
            <h2 id="sec-activity" className="mb-2 text-xs font-semibold text-foreground">The last two weeks</h2>
            <div className="grid gap-3 lg:grid-cols-3">{series.map((s) => <Bars key={s.name} series={s} />)}</div>
          </section>
        )}
      </div>
    </div>
  );
}

function Bars({ series }: { series: Series }) {
  const max = Math.max(1, ...series.days.map((d) => Math.max(d.created, d.completed)));
  const total = series.days.reduce((n, d) => n + d.created, 0);
  const done = series.days.reduce((n, d) => n + d.completed, 0);
  return (
    <figure className="rounded-md border border-border p-3">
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
