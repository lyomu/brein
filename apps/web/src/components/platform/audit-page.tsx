'use client';

import { useEffect, useState } from 'react';
import { Badge, Button, EmptyState, Input, List, ListRow, Page } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { dateTime, platform, type AuditEntry } from '@/lib/platform';

import { LoadState } from './load-state';

const PAGE = 50;

/** "workspace.plan_changed" → "Workspace plan changed" */
export const actionName = (action: string) => {
  const words = action.replace(/[._]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What changed, in words: "plan: trial → growth". */
export function changes(before?: string | null, after?: string | null): string {
  const read = (v?: string | null) => (v ? (JSON.parse(v) as Record<string, unknown>) : {});
  const b = read(before);
  const a = read(after);
  const text = (v: unknown) => (v === undefined || v === '' || v === 'null' ? 'none' : String(v));
  return [...new Set([...Object.keys(b), ...Object.keys(a)])]
    .filter((k) => text(a[k]) !== text(b[k]))
    .map((k) => (before ? `${k}: ${text(b[k])} → ${text(a[k])}` : `${k}: ${text(a[k])}`))
    .join(', ');
}

export function StaffAuditPage() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () => {
        platform.audit(q.trim()).then(
          (r) => {
            if (!current) return;
            setRows(r);
            setMore(r.length === PAGE);
            setError(null);
          },
          (e) => current && setError(errorMessage(e)),
        );
      },
      q ? 250 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, attempt]);

  async function loadMore() {
    try {
      const next = await platform.audit(q.trim(), rows?.at(-1)?.occurredAt);
      setRows((r) => [...(r ?? []), ...next]);
      setMore(next.length === PAGE);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Page
      title="Audit log"
      description="Everything the platform team has done. Entries can’t be changed, and stay after a workspace is deleted."
      toolbar={<Input type="search" aria-label="Search the audit log" placeholder="Search by person, workspace, action or reason" className="max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />}
    >
      {(error || !rows) && <LoadState error={error} retry={() => setAttempt((n) => n + 1)} />}
      {rows?.length === 0 && <EmptyState icon="history" title="Nothing found" description={q ? 'Try other words.' : 'Actions appear here as they happen.'} />}
      {rows && rows.length > 0 && (
        <List aria-label="Audit log">
          {rows.map((r) => {
            const what = changes(r.before, r.after);
            return (
              <ListRow key={r.id}>
                <div className="min-w-0 flex-1 basis-60">
                  <p className="text-foreground">
                    {actionName(r.action)}
                    {(r.workspaceName ?? r.target) && <span className="text-muted-foreground"> · {[r.workspaceName, r.target].filter(Boolean).join(' · ')}</span>}
                  </p>
                  {r.reason && <p className="text-xs text-body">{r.reason}</p>}
                  {what && <p className="text-xs text-muted-foreground">{what}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span>{r.actorName}</span>
                  {r.actorRole && <Badge>{r.actorRole.replace('_', '-')}</Badge>}
                  {r.ip && <span>{r.ip}</span>}
                  <time dateTime={r.occurredAt}>{dateTime(r.occurredAt)}</time>
                </div>
              </ListRow>
            );
          })}
        </List>
      )}
      {more && (
        <Button variant="secondary" onClick={() => void loadMore()}>
          Show older
        </Button>
      )}
    </Page>
  );
}
