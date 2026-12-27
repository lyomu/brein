'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Dropdown, EmptyState, Field, Icon, Page, toast } from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { usePeople } from '@/components/records/parts';
import { ApiError, errorMessage } from '@/lib/api';
import {
  PAGE,
  actionLabel,
  areaLabel,
  auditExportUrl,
  auditFilters,
  detailParts,
  listAudit,
  targetLabel,
  type AuditEntry,
  type AuditFilters,
  type AuditQuery,
} from '@/lib/audit';

const RANGES = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
];

function since(range: string) {
  if (range === 'all') return undefined;
  const d = new Date();
  d.setDate(d.getDate() - Number(range));
  return d.toISOString();
}

function when(iso: string) {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }),
  };
}

/** One row read as a sentence: who, what they did, to which record, and the details in words. */
function Row({ entry }: { entry: AuditEntry }) {
  const at = when(entry.occurredAt);
  const area = entry.action.split('.')[0];
  const who = entry.actorName ?? (entry.actorType === 'system' ? 'The system' : entry.actorType === 'platform' ? 'Company Brain staff' : 'Someone');
  const parts = detailParts(entry);
  const record = entry.targetName ?? (entry.targetType ? targetLabel(entry.targetType) : null);
  return (
    <li className="grid gap-x-4 gap-y-1 border-b border-border px-4 py-3 last:border-b-0 sm:grid-cols-[9rem_1fr]">
      <time dateTime={entry.occurredAt} className="text-sm text-muted-foreground">
        <span className="block">{at.day}</span>
        <span className="block text-xs">{at.time}</span>
      </time>
      <div className="min-w-0 space-y-1">
        <p className="text-sm text-foreground">
          {entry.actorMembershipId ? (
            <Link href={`/people/${entry.actorMembershipId}`} className="font-medium hover:underline">{who}</Link>
          ) : (
            <span className="font-medium">{who}</span>
          )}{' '}
          <span title={entry.action}>{actionLabel(entry.action)}</span>
          {record && (
            <>
              {' · '}
              {entry.targetLink ? (
                <Link href={entry.targetLink} className="font-medium hover:underline">{record}</Link>
              ) : (
                <span className="font-medium">{record}</span>
              )}
            </>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="neutral">{areaLabel(area ?? '')}</Badge>
          {entry.targetType && entry.targetName && <Badge variant="outline">{targetLabel(entry.targetType)}</Badge>}
          {parts.length > 0 && <p className="min-w-0 text-xs text-muted-foreground">{parts.join(' · ')}</p>}
        </div>
      </div>
    </li>
  );
}

/** Administration → Audit log: who did what and when, in words, filterable and exportable, for people allowed to read it. */
export function AuditPage() {
  const people = usePeople();
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [filters, setFilters] = useState<AuditFilters>({ areas: [], targetTypes: [] });
  const [range, setRange] = useState('30');
  const [actorId, setActorId] = useState('');
  const [area, setArea] = useState('');
  const [targetType, setTargetType] = useState('');
  const [more, setMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'denied'>('loading');

  const query: AuditQuery = useMemo(
    () => ({ action: area ? `${area}.` : undefined, actorId: actorId || undefined, targetType: targetType || undefined, from: since(range) }),
    [area, actorId, targetType, range],
  );

  const load = useCallback(
    async (append: boolean, before?: string) => {
      try {
        const page = await listAudit({ ...query, before });
        setRows((prev) => (append ? [...prev, ...page] : page));
        setMore(page.length === PAGE);
        setState('ready');
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) setState('denied');
        else {
          toast.error(errorMessage(e));
          setState('ready');
        }
      }
    },
    [query],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  useEffect(() => {
    auditFilters().then(setFilters).catch(() => undefined);
  }, []);

  const filtered = !!(actorId || area || targetType || range !== '30');

  if (state === 'denied') {
    return (
      <Page title="Audit log">
        <EmptyState icon="lock" title="Only owners and admins can read the audit log" description="Ask an owner if you need to see who changed what." />
      </Page>
    );
  }

  return (
    <Page
      title="Audit log"
      description="Every sensitive change in this workspace, newest first. Rows can't be edited or deleted."
      actions={
        <Button variant="outline" asChild>
          <a href={auditExportUrl(query)} download>
            <Icon name="download" size={18} /> Export CSV
          </a>
        </Button>
      }
      toolbar={
        <div className="flex flex-wrap items-end gap-3">
          <Field id="audit-range" label="When">
            <Dropdown id="audit-range" aria-label="When" value={range} options={RANGES} onChange={setRange} size="sm" />
          </Field>
          <Field id="audit-actor" label="Done by">
            <PersonSelect id="audit-actor" aria-label="Done by" value={actorId} people={people.pickable} noneLabel="Anyone" onChange={setActorId} size="sm" />
          </Field>
          <Field id="audit-area" label="Area">
            <Dropdown
              id="audit-area"
              aria-label="Area"
              value={area}
              options={[{ value: '', label: 'Every area' }, ...filters.areas.map((a) => ({ value: a.key, label: `${areaLabel(a.key)} (${a.count})` }))]}
              onChange={setArea}
              size="sm"
            />
          </Field>
          <Field id="audit-target" label="Record">
            <Dropdown
              id="audit-target"
              aria-label="Record"
              value={targetType}
              options={[{ value: '', label: 'Any record' }, ...filters.targetTypes.map((t) => ({ value: t, label: targetLabel(t) }))]}
              onChange={setTargetType}
              size="sm"
            />
          </Field>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setRange('30');
                setActorId('');
                setArea('');
                setTargetType('');
              }}
            >
              Clear
            </Button>
          )}
        </div>
      }
    >
      {state === 'loading' && <p className="text-sm text-muted-foreground" role="status">Loading…</p>}
      {state === 'ready' && rows.length === 0 && (
        <EmptyState icon="history" title="Nothing matches" description={filtered ? 'Try a longer time or fewer filters.' : 'Nothing has been recorded yet.'} />
      )}
      {rows.length > 0 && (
        <ul aria-label="Audit log entries, newest first" className="rounded-lg border border-border bg-card">
          {rows.map((r) => (
            <Row key={r.id} entry={r} />
          ))}
        </ul>
      )}
      {more && (
        <div className="mt-3">
          <Button size="sm" variant="outline" onClick={() => void load(true, rows[rows.length - 1]?.occurredAt)}>
            Load older
          </Button>
        </div>
      )}
    </Page>
  );
}
