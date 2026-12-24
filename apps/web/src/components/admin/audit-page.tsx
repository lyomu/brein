'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button, Field, Input, Page, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { PAGE, listAudit, type AuditEntry } from '@/lib/audit';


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
    <Page title="Audit log">
        {state === 'denied' ? (
          <p className="text-muted-foreground">Only owners and admins can read the audit log.</p>
        ) : (
          <>
            <p className="text-muted-foreground">Every sensitive change in this workspace, newest first: access, people, money, data leaving, integrations and AI settings. Rows cannot be edited or deleted.</p>
            <div className="grid gap-4 md:grid-cols-3">
              <Field id="audit-action" label="Action starts with">
                <Input id="audit-action" placeholder="expense. or member." value={action} onChange={(e) => setAction(e.target.value)} />
              </Field>
              <Field id="audit-actor" label="Done by">
                <Input id="audit-actor" placeholder="A name" value={actor} onChange={(e) => setActor(e.target.value)} />
              </Field>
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
      </Page>
  );
}
