'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { dismissAlert, getAlerts, scanAlerts, type AlertItem } from '@/lib/insights-ai';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const VARIANT = { critical: 'danger', warning: 'warning', info: 'info' } as const;
const KIND: Record<AlertItem['kind'], string> = {
  project_overdue: 'Project at risk', person_overload: 'Overloaded', bottleneck: 'Bottleneck', approval_waiting: 'Approval waiting', decision_waiting: 'Decision waiting',
};

/** Insights → Risks: early warnings found by fixed rules (no AI), shown only to the people they concern. */
export function AlertsPage() {
  const me = useMe();
  const alerts = useData('alerts', () => getAlerts(), []);
  const [busy, setBusy] = useState(false);
  const items = Array.isArray(alerts.data) ? alerts.data : [];
  const manager = !!me && can(me, 'org.manage');

  const dismiss = async (id: string) => {
    try { await dismissAlert(id); void alerts.reload(); } catch (e) { toast(errorMessage(e)); }
  };
  const scan = async () => {
    setBusy(true);
    try { await scanAlerts(); toast('Checked everything.'); void alerts.reload(); } catch (e) { toast(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Risks and alerts</h1>
        {manager && <Button size="sm" variant="outline" disabled={busy} onClick={() => void scan()}>Check now</Button>}
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
        {alerts.error && <p role="alert" className="text-sm text-destructive">{alerts.error}</p>}
        <p className="text-xs text-muted-foreground">Found by fixed rules, checked every hour: projects with many overdue tasks, people with too much due, tasks holding up others, and approvals or decisions left waiting. You only see alerts about work you can see.</p>
        {items.length === 0 && <p className="text-xs text-muted-foreground">No alerts right now.</p>}
        <ul className="space-y-2">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-border p-3 text-xs">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant={VARIANT[a.severity] ?? 'neutral'}>{a.severity}</Badge>
                  <Badge variant="outline">{KIND[a.kind] ?? a.kind}</Badge>
                  <span className="font-semibold text-foreground">{a.title}</span>
                </div>
                <p className="mt-1 text-muted-foreground">{a.detail}</p>
                {a.projectId && <Link href={`/work/projects/${a.projectId}`} className="text-foreground underline">Open the project</Link>}
              </div>
              <Button size="sm" variant="ghost" onClick={() => void dismiss(a.id)} aria-label={`Dismiss: ${a.title}`}>Dismiss</Button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
