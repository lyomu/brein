'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { PAGE, listAudit, type AuditEntry } from '@/lib/audit';

const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';

/** The words after the first dot, with the dots and underscores softened: "expense.approved" reads "approved". */
function readable(action: string) {
  return action.replace(/[._]/g, ' ');
}

function detailText(details: string) {
  try {
    const o = JSON.parse(details) as Record<string, unknown>;
    return Object.entries(o).map(([k, v]) => `${k}: ${String(v)}`).join(', ');
  } catch {
    return details;
  }
}

/** Administration → Audit log: who did what and when, filterable, for people allowed to read it. */
export function AuditPage() {
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [more, setMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'denied'>('loading');

  const load = useCallback(async (append: boolean, before?: string) => {
    try {
      const page = await listAudit({ action, actor, before });
      setRows((prev) => (append ? [...prev, ...page] : page));
      setMore(page.length === PAGE);
      setState('ready');
    } catch (e) {
      if (e && typeof e === 'object' && 'status' in e && (e as { status: number }).status === 403) setState('denied');
      else { toast(errorMessage(e)); setState('ready'); }
    }
  }, [action, actor]);

  useEffect(() => {
    const t = setTimeout(() => void load(false), 250); // wait for typing to pause
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Audit log</h1>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
        {state === 'denied' ? (
          <p className="text-muted-foreground">Only owners and admins can read the audit log.</p>
        ) : (
          <>
            <p className="text-muted-foreground">Every sensitive change in this workspace, newest first: access, people, money, data leaving, integrations and AI settings. Rows cannot be edited or deleted.</p>
            <div className="grid gap-2 md:grid-cols-3">
              <div>
                <Label htmlFor="audit-action">Action starts with</Label>
                <input id="audit-action" className={field} placeholder="expense. or member." value={action} onChange={(e) => setAction(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="audit-actor">Done by</Label>
                <input id="audit-actor" className={field} placeholder="A name" value={actor} onChange={(e) => setActor(e.target.value)} />
              </div>
            </div>
            {state === 'loading' && <p className="text-muted-foreground">Loading…</p>}
            {state === 'ready' && rows.length === 0 && <p className="text-muted-foreground">Nothing matches.</p>}
            {rows.length > 0 && (
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">Audit log entries, newest first</caption>
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th scope="col" className="py-1 pr-3 font-medium">When</th>
                    <th scope="col" className="py-1 pr-3 font-medium">Who</th>
                    <th scope="col" className="py-1 pr-3 font-medium">What</th>
                    <th scope="col" className="py-1 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b border-border align-top">
                      <td className="whitespace-nowrap py-1 pr-3 text-muted-foreground"><time dateTime={r.occurredAt}>{new Date(r.occurredAt).toLocaleString()}</time></td>
                      <td className="py-1 pr-3 text-foreground">{r.actorName ?? (r.actorType === 'system' ? 'The system' : 'Unknown')}</td>
                      <td className="py-1 pr-3 text-foreground" title={r.action}>{readable(r.action)}</td>
                      <td className="py-1 text-muted-foreground">{[r.targetType, detailText(r.details)].filter(Boolean).join(' · ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {more && (
              <Button size="sm" variant="outline" onClick={() => void load(true, rows[rows.length - 1]?.occurredAt)}>Show older</Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
