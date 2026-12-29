'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import { Badge, Button, Dropdown, EmptyState, FormRow, List, ListRow, Page, StatGroup } from '@company-brain/design-system';

import { timeAgo } from '@/components/notifications/notification-bell';
import { rows, useAct } from '@/components/records/parts';
import { dismissAlert, getAlerts, scanAlerts, type AlertItem } from '@/lib/insights-ai';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const SEVERITY: Record<AlertItem['severity'], { label: string; variant: 'danger' | 'warning' | 'info' }> = {
  critical: { label: 'Critical', variant: 'danger' }, warning: { label: 'Warning', variant: 'warning' }, info: { label: 'For information', variant: 'info' },
};
const ORDER = Object.keys(SEVERITY);
const KIND: Record<AlertItem['kind'], string> = {
  project_overdue: 'Project at risk', person_overload: 'Overloaded', bottleneck: 'Bottleneck', approval_waiting: 'Approval waiting', decision_waiting: 'Decision waiting',
};

/** The page where the person can do something about it. */
function source(a: AlertItem): { href: string; label: string } | null {
  if (a.subjectType === 'task' && a.projectId) return { href: `/work/projects/${a.projectId}?task=${a.subjectId}`, label: 'Open the task' };
  if (a.projectId) return { href: `/work/projects/${a.projectId}`, label: 'Open the project' };
  if (a.kind === 'person_overload') return { href: '/work/workload', label: 'See the workload' };
  if (a.kind === 'approval_waiting') return { href: '/operations/workflows', label: 'See approvals' };
  if (a.kind === 'decision_waiting') return { href: '/knowledge/decisions', label: 'See decisions' };
  return null;
}

/** Insights → Risks: early warnings found by fixed rules (no AI), shown only to the people they concern. */
export function AlertsPage() {
  const me = useMe();
  const alerts = useData('alerts', () => getAlerts(), []);
  const act = useAct(alerts.reload);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState('');
  const [severity, setSeverity] = useState('');
  const all = rows(alerts.data);
  const shown = all.filter((a) => (!kind || a.kind === kind) && (!severity || a.severity === severity)).sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
  const manager = !!me && can(me, 'org.manage');

  const scan = async () => {
    setBusy(true);
    await act(() => scanAlerts(), 'Checked everything.');
    setBusy(false);
  };

  return (
    <Page
      title="Risks and alerts"
      description="Checked every hour by fixed rules: overdue projects, people with too much due, tasks holding up others, and approvals or decisions left waiting. You only see alerts about work you can see."
      actions={manager && <Button size="sm" variant="outline" disabled={busy} onClick={() => void scan()}>Check now</Button>}
    >
      {alerts.error && <p role="alert" className="text-sm text-destructive">{alerts.error}</p>}
      {alerts.data && all.length === 0 && <EmptyState icon="verified_user" title="No alerts right now" description="Nothing you can see is late, blocked or waiting too long." />}
      {all.length > 0 && (
        <>
          <StatGroup className="md:grid-cols-3" stats={ORDER.map((s) => ({ label: SEVERITY[s as AlertItem['severity']].label, value: all.filter((a) => a.severity === s).length }))} />
          <FormRow className="gap-2">
            <Dropdown aria-label="Kind" className="w-52" value={kind} onChange={setKind} options={[{ value: '', label: 'Kind: all' }, ...Object.entries(KIND).map(([value, label]) => ({ value, label }))]} />
            <Dropdown aria-label="Severity" className="w-52" value={severity} onChange={setSeverity} options={[{ value: '', label: 'Severity: all' }, ...Object.entries(SEVERITY).map(([value, s]) => ({ value, label: s.label }))]} />
          </FormRow>
          {shown.length === 0 && <p className="text-sm text-muted-foreground">No alert matches.</p>}
        </>
      )}
      {shown.length > 0 && (
        <List>
          {shown.map((a) => {
            const link = source(a);
            return (
              <ListRow
                key={a.id}
                title={<span className="whitespace-normal font-medium">{a.title}</span>}
                detail={<span className="whitespace-normal">{a.detail} First seen {timeAgo(a.firstSeen)}.</span>}
                meta={<><Badge variant="outline">{KIND[a.kind] ?? a.kind}</Badge><Badge variant={SEVERITY[a.severity]?.variant ?? 'neutral'} dot>{SEVERITY[a.severity]?.label ?? a.severity}</Badge></>}
                actions={
                  <>
                    {link && <Button asChild size="sm" variant="outline"><Link href={link.href}>{link.label}</Link></Button>}
                    <Button size="sm" variant="ghost" aria-label={`Dismiss: ${a.title}`} onClick={() => void act(() => dismissAlert(a.id))}>Dismiss</Button>
                  </>
                }
              />
            );
          })}
        </List>
      )}
    </Page>
  );
}
