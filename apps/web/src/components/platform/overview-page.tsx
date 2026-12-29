'use client';

import Link from '@/lib/nav';
import { EmptyState, List, ListRow, Page, Section, StatGroup } from '@company-brain/design-system';

import { shortDate } from '@/lib/dates';
import { money, platform } from '@/lib/platform';

import { LoadState } from './load-state';
import { useLoad } from './use-load';

const kinds: Record<string, string> = {
  events_failed: 'Failed events',
  integration_failing: 'Integration failing',
  owner_not_joined: 'Owner never joined',
  deletion_soon: 'Deletion due',
  licence_ending: 'Licence ending',
  seats_full: 'Seats nearly full',
};

/** The first page of the console: how many companies and people, how that is changing, and what needs someone. */
export function OverviewPage() {
  const { data, error, reload } = useLoad(async () => {
    const [overview, health] = await Promise.all([platform.overview(), platform.health()]);
    return { overview, health };
  });
  if (!data) {
    return (
      <Page title="Overview">
        <LoadState error={error} retry={reload} />
      </Page>
    );
  }
  const { overview: o, health } = data;
  // Only days that have saved figures count; before history began a day reads as zero.
  const first = o.growth.find((d) => d.people > 0);
  const last = o.growth.at(-1);
  const gained = first && last && first !== last ? last.people - first.people : 0;

  return (
    <Page title="Overview" description="Every workspace at a glance. Figures are counts only, saved every hour.">
      {error && <LoadState error={error} retry={reload} />}
      <StatGroup
        stats={[
          { label: 'Workspaces', value: o.workspaces, sub: `${o.active} active · ${o.suspended} suspended · ${o.deleting} to be deleted` },
          { label: 'People', value: o.people, sub: `${o.activeYesterday} active yesterday${gained ? ` · ${gained > 0 ? '+' : ''}${gained} since ${shortDate(first!.day)}` : ''}` },
          { label: 'New workspaces, 30 days', value: o.newLast30Days, sub: `${o.newPrevious30Days} in the 30 days before · ${o.trials} on trial` },
          { label: 'AI spend this month', value: money(o.aiCostMicrosThisMonth) },
        ]}
      />
      <Section title="Needs attention" description="Most pressing first. Open a workspace to act.">
        {o.attention.length === 0 ? (
          <EmptyState icon="check_circle" title="Nothing needs attention" description="No failures, stuck sign-ups, or licences about to end." />
        ) : (
          <List aria-label="Needs attention">
            {o.attention.map((a) => (
              <ListRow
                key={`${a.workspaceId}-${a.kind}`}
                title={
                  <Link href={`/workspaces/${a.workspaceId}`} className="hover:underline">
                    {a.name}
                  </Link>
                }
                detail={a.detail}
                meta={<span>{kinds[a.kind] ?? a.kind}</span>}
              />
            ))}
          </List>
        )}
      </Section>
      <Section title="Platform health">
        <StatGroup
          stats={[
            { label: 'Failed events', value: health.outboxDead, sub: `${health.outboxPending} waiting` },
            { label: 'Integrations failing', value: health.integrationsFailing },
            { label: 'Files still being removed', value: health.filesToRemove },
            { label: 'Database version', value: health.schemaVersion, sub: health.database ? 'Reachable' : 'Unreachable' },
          ]}
        />
      </Section>
    </Page>
  );
}
