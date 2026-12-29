'use client';

import Link from '@/lib/nav';
import { useRef, useState } from 'react';
import {
  Badge,
  Button,
  CheckField,
  Checkbox,
  Dropdown,
  EmptyState,
  Field,
  FormRow,
  FormStack,
  Input,
  List,
  ListRow,
  Page,
  Section,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  abuseActionNames,
  abuseCategoryNames,
  dateTime,
  incidentStatusNames,
  platform,
  type AbuseReport,
  type Banner,
  type IncidentRow,
  type Pause,
  type StatusPageState,
} from '@/lib/platform';

import { ActionDialog, type StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { useLoad } from './use-load';

/** Runs a change, says so, and loads the page again. */
function useChange(reload: () => Promise<unknown>) {
  return (done: string, run: (reason: string) => Promise<unknown>) => async (reason: string) => {
    await run(reason);
    toast.success(done);
    await reload();
  };
}

const kindNames = { ai: 'AI', mail: 'Outgoing mail' } as const;
const kindInSentence = { ai: 'AI', mail: 'outgoing mail' } as const;

/** Turns workspace addresses (or links to them) into ids, saying which it couldn't find. */
export async function workspaceIds(addresses: string): Promise<string[]> {
  const slugs = addresses
    .split(/[\s,]+/)
    .map(
      (a) =>
        a
          .trim()
          .toLowerCase()
          .replace(/^[a-z]+:\/\//, '')
          .split(/[./:?#]/)[0],
    )
    .filter(Boolean);
  const ids: string[] = [];
  for (const slug of slugs) {
    const page = await platform.workspacePage({ q: slug });
    const hit = page.items.find((w) => w.slug === slug);
    if (!hit) throw new Error(`No workspace has the address ${slug}.`);
    ids.push(hit.id);
  }
  return ids;
}

export function PauseList({ pauses, onEnd }: { pauses: Pause[]; onEnd?: (p: Pause) => void }) {
  if (pauses.length === 0) return <p className="text-sm text-muted-foreground">Nothing is paused.</p>;
  return (
    <List aria-label="Pauses">
      {pauses.map((p) => (
        <ListRow
          key={p.id}
          title={`${kindNames[p.kind]} · ${p.workspaceSlug ?? 'every workspace'}`}
          detail={`${p.source === 'auto' ? 'Paused automatically' : `By ${p.createdBy}`}: ${p.reason}`}
          meta={
            p.endedAt ? (
              <span className="text-sm text-muted-foreground">Ended {dateTime(p.endedAt)}</span>
            ) : (
              <Badge variant="warning" dot>
                Paused since {dateTime(p.createdAt)}
              </Badge>
            )
          }
          actions={
            !p.endedAt &&
            onEnd && (
              <Button size="sm" variant="secondary" onClick={() => onEnd(p)}>
                End pause
              </Button>
            )
          }
        />
      ))}
    </List>
  );
}

// ---- Operations --------------------------------------------------------------------------------------

/** Service health, background jobs, failed events, pauses for everyone and failing integrations. */
export function OperationsPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() =>
    Promise.all([platform.health(), platform.deadEvents(), platform.pauses(), platform.failingIntegrations()]),
  );
  const [action, setAction] = useState<StaffAction | null>(null);
  const change = useChange(reload);
  const manage = may('WORKSPACE_MANAGE');

  if (!data) {
    return (
      <Page title="Operations">
        <LoadState error={error} retry={reload} />
      </Page>
    );
  }
  const [health, dead, pauses, integrations] = data;
  const open = pauses.filter((p) => !p.endedAt);
  const pauseAll = (kind: 'ai' | 'mail') =>
    setAction({
      title: `Pause ${kindInSentence[kind]} for every workspace`,
      description:
        kind === 'ai'
          ? 'Everyone asking for AI is told it is paused. Everything else keeps working.'
          : 'Outgoing mail is held in every workspace and goes out when the pause ends. Mail still arrives.',
      confirmLabel: 'Pause everywhere',
      danger: true,
      run: change(`${kindNames[kind]} is paused everywhere.`, (r) => platform.pauseEveryone(kind, r)),
    });
  const endPause = (p: Pause) =>
    setAction({
      title: `End the ${kindInSentence[p.kind]} pause`,
      description: p.kind === 'mail' ? 'Held mail goes out within a few seconds.' : 'AI works again within a few seconds.',
      confirmLabel: 'End pause',
      run: change('The pause has ended.', (r) => platform.endPause(p.id, r)),
    });

  return (
    <Page title="Operations" description="See trouble before a workspace reports it, and limit the damage while you fix it.">
      {error && <LoadState error={error} retry={reload} />}
      {health.notes.length > 0 && (
        <div role="status" className="mb-6 rounded-md border border-warning bg-warning-subtle p-4 text-sm">
          <ul className="list-disc pl-5">
            {health.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      <Section title="Services" description={`Version ${health.version} · database ${health.schemaVersion}`}>
        <List aria-label="Services">
          {health.services.map((s) => (
            <ListRow
              key={s.name}
              title={s.name}
              detail={s.detail ?? undefined}
              meta={
                <Badge variant={s.state === 'ok' ? 'success' : s.state === 'down' ? 'danger' : 'neutral'} dot>
                  {s.state === 'ok' ? 'Answering' : s.state === 'down' ? 'Not answering' : 'Not set up'}
                </Badge>
              }
            />
          ))}
        </List>
      </Section>

      <Section
        title="Background jobs"
        description="A job is stopped when it hasn't finished for 10 minutes or three of its usual gaps, whichever is longer."
      >
        {health.jobs.length === 0 ? (
          <EmptyState icon="schedule" title="No runs recorded yet" description="Jobs appear here after their first run." />
        ) : (
          <Table stack>
            <TableHeader>
              <TableRow>
                <TableHead>Job</TableHead>
                <TableHead>Last started</TableHead>
                <TableHead>Last finished</TableHead>
                <TableHead>State</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {health.jobs.map((j) => (
                <TableRow key={j.job}>
                  <TableCell className="font-mono text-sm">{j.job}</TableCell>
                  <TableCell>{dateTime(j.lastStartedAt)}</TableCell>
                  <TableCell>{j.lastFinishedAt ? dateTime(j.lastFinishedAt) : '–'}</TableCell>
                  <TableCell>
                    {j.stopped ? (
                      <Badge variant="danger" dot>
                        Stopped
                      </Badge>
                    ) : j.lastOk ? (
                      <Badge variant="success" dot>
                        Running
                      </Badge>
                    ) : (
                      <Badge variant="warning" dot title={j.lastError ?? undefined}>
                        Last run failed
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <Section
        title="Failed events"
        description="Events that gave up after repeated failures. Their contents are never shown here."
        actions={
          manage &&
          dead.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setAction({
                  title: 'Retry every failed event',
                  description: `${dead.length} or more events go back in the queue with their retries reset.`,
                  confirmLabel: 'Retry all',
                  run: change('The events are back in the queue.', (r) => platform.retryEvents({ workspaceId: null, ids: null }, r)),
                })
              }
            >
              Retry all
            </Button>
          )
        }
      >
        <DeadEvents
          events={dead}
          onRetry={
            manage
              ? (ids, label) =>
                  setAction({
                    title: `Retry ${label}`,
                    description: 'It goes back in the queue with its retries reset.',
                    confirmLabel: 'Retry',
                    run: change('Back in the queue.', (r) => platform.retryEvents({ workspaceId: null, ids }, r)),
                  })
              : undefined
          }
        />
      </Section>

      <Section
        title="Pauses"
        description="A pause reaches every server within ten seconds."
        actions={
          manage && (
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => pauseAll('ai')}>
                Pause AI everywhere
              </Button>
              <Button size="sm" variant="secondary" onClick={() => pauseAll('mail')}>
                Pause mail everywhere
              </Button>
            </span>
          )
        }
      >
        <PauseList pauses={open} onEnd={manage ? endPause : undefined} />
      </Section>

      <Section title="Integrations failing">
        {integrations.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every connection is working.</p>
        ) : (
          <Table stack>
            <TableHeader>
              <TableRow>
                <TableHead>Workspace</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>State</TableHead>
                <TableHead>Since</TableHead>
                <TableHead>Last error</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {integrations.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <Link href={`/workspaces/${i.workspaceId}/health`}>{i.workspaceSlug ?? i.workspaceId}</Link>
                  </TableCell>
                  <TableCell className="capitalize">{i.provider}</TableCell>
                  <TableCell>
                    <Badge variant={i.status === 'error' ? 'danger' : 'warning'}>{i.status === 'error' ? 'Failing' : 'Degraded'}</Badge>
                  </TableCell>
                  <TableCell>{dateTime(i.since)}</TableCell>
                  <TableCell className="max-w-xs truncate">{i.lastError ?? '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}

export function DeadEvents({
  events,
  onRetry,
}: {
  events: Awaited<ReturnType<typeof platform.deadEvents>>;
  onRetry?: (ids: string[], label: string) => void;
}) {
  if (events.length === 0) return <p className="text-sm text-muted-foreground">No failed events.</p>;
  return (
    <Table stack>
      <TableHeader>
        <TableRow>
          <TableHead>Type</TableHead>
          <TableHead>Workspace</TableHead>
          <TableHead>When</TableHead>
          <TableHead className="text-right">Tries</TableHead>
          <TableHead>Error</TableHead>
          {onRetry && <TableHead className="sr-only">Actions</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {events.map((e) => (
          <TableRow key={e.id}>
            <TableCell className="font-mono text-sm">{e.type}</TableCell>
            <TableCell>
              <Link href={`/workspaces/${e.workspaceId}/health`}>{e.workspaceSlug ?? e.workspaceId}</Link>
            </TableCell>
            <TableCell>{dateTime(e.createdAt)}</TableCell>
            <TableCell className="text-right tabular-nums">{e.attempts}</TableCell>
            <TableCell className="max-w-xs truncate">{e.lastError ?? '–'}</TableCell>
            {onRetry && (
              <TableCell className="text-right">
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Retry ${e.type} from ${dateTime(e.createdAt)}`}
                  onClick={() => onRetry([e.id], e.type)}
                >
                  Retry
                </Button>
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

// ---- Incidents ---------------------------------------------------------------------------------------

const severityOptions = [
  { value: '1', label: '1: most people can’t work' },
  { value: '2', label: '2: a part is broken for many' },
  { value: '3', label: '3: minor or few affected' },
];
const statusOptions = (Object.keys(incidentStatusNames) as IncidentRow['status'][]).map((s) => ({
  value: s,
  label: incidentStatusNames[s],
}));

export function IncidentStatus({ row }: { row: Pick<IncidentRow, 'status' | 'severity'> }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <Badge variant={row.status === 'resolved' ? 'success' : 'warning'} dot>
        {incidentStatusNames[row.status]}
      </Badge>
      <Badge variant={row.severity === 1 ? 'danger' : 'neutral'}>Severity {row.severity}</Badge>
    </span>
  );
}

export function IncidentsPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => platform.incidents());
  const [action, setAction] = useState<StaffAction | null>(null);
  const [form, setForm] = useState<IncidentForm>(emptyIncident);
  // The dialog's run() is made before the fields are filled in, so it reads the latest values from here.
  const latest = useRef(form);
  latest.current = form;
  const change = useChange(reload);

  return (
    <Page
      title="Incidents"
      description="Declare an incident, keep its timeline, and write the review when it's over."
      actions={
        may('WORKSPACE_MANAGE') && (
          <Button
            onClick={() => {
              setForm(emptyIncident);
              setAction({
                title: 'Declare an incident',
                description: 'Staff see it here. Mark the affected workspaces on its page.',
                confirmLabel: 'Declare',
                run: change('Incident declared.', (r) =>
                  platform.declareIncident(
                    {
                      title: latest.current.title.trim(),
                      severity: Number(latest.current.severity),
                      message: latest.current.message.trim(),
                      onStatusPage: latest.current.onStatusPage,
                    },
                    r,
                  ),
                ),
              });
            }}
          >
            Declare incident
          </Button>
        )
      }
    >
      <StatusPagePanel />
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : data.length === 0 ? (
        <EmptyState icon="emergency" title="No incidents" description="Declared incidents and their reviews appear here." />
      ) : (
        <List aria-label="Incidents">
          {data.map((i) => (
            <ListRow
              key={i.id}
              title={<Link href={`/incidents/${i.id}`}>{i.title}</Link>}
              detail={`Started ${dateTime(i.startedAt)}${i.resolvedAt ? ` · resolved ${dateTime(i.resolvedAt)}` : ''} · ${i.workspaces} workspaces · ${i.createdBy}`}
              meta={
                <span className="flex items-center gap-2">
                  {i.onStatusPage && <Badge variant="outline">On status page</Badge>}
                  <IncidentStatus row={i} />
                </span>
              }
            />
          ))}
        </List>
      )}
      <ActionDialog action={action} onClose={() => setAction(null)}>
        <IncidentFields form={form} setForm={setForm} />
      </ActionDialog>
    </Page>
  );
}

type IncidentForm = { title: string; severity: string; message: string; onStatusPage: boolean };
const emptyIncident: IncidentForm = { title: '', severity: '2', message: '', onStatusPage: false };

const overallNames: Record<StatusPageState['overall'], string> = {
  operational: 'All systems operational',
  degraded: 'Degraded',
  partial_outage: 'Partial outage',
  major_outage: 'Major outage',
};

/** The public status page (ADR 0050): what it says now, when it was last published, a preview, and publishing now. */
function StatusPagePanel() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => platform.statusPage());
  const [busy, setBusy] = useState(false);
  const publish = async () => {
    setBusy(true);
    try {
      const s = await platform.publishStatusPage();
      if (s.ok) toast.success('Status page published.');
      else toast(s.detail);
      await reload();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      title="Public status page"
      description="Shows the services' health and the incidents you choose, with every update to them. Never anything about a workspace."
      actions={
        <span className="flex gap-2">
          <Button size="sm" variant="secondary" asChild>
            <a href="/api/v1/platform/status-page/preview" target="_blank" rel="noopener noreferrer">
              Preview
            </a>
          </Button>
          {may('WORKSPACE_MANAGE') && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void publish()}>
              {busy ? 'Publishing…' : 'Publish now'}
            </Button>
          )}
        </span>
      }
    >
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : (
        <div className="space-y-1 text-sm">
          <p>
            <span className="font-medium">{overallNames[data.overall]}</span>
            {' · '}
            {data.incidents === 1 ? '1 incident shown' : `${data.incidents} incidents shown`}
          </p>
          <p className="text-muted-foreground">
            {data.publishedAt ? `Last built ${dateTime(data.publishedAt)}. ` : 'Not built yet. '}
            {data.detail}
          </p>
          {data.publicUrl ? (
            <p>
              Public address:{' '}
              <a className="underline" href={data.publicUrl} target="_blank" rel="noopener noreferrer">
                {data.publicUrl}
              </a>
            </p>
          ) : (
            <p className="text-muted-foreground">No public address yet: point separate hosting at the published files, then set it.</p>
          )}
        </div>
      )}
    </Section>
  );
}

function IncidentFields({ form, setForm }: { form: IncidentForm; setForm: (f: IncidentForm) => void }) {
  const set = (patch: Partial<IncidentForm>) => setForm({ ...form, ...patch });
  return (
    <>
      <Field id="incident-title" label="Title">
        <Input id="incident-title" required maxLength={120} value={form.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <Field id="incident-severity" label="Severity">
        <Dropdown id="incident-severity" value={form.severity} options={severityOptions} onChange={(v) => set({ severity: v })} />
      </Field>
      <Field id="incident-message" label="First update">
        <Textarea
          id="incident-message"
          required
          rows={3}
          maxLength={2000}
          value={form.message}
          onChange={(e) => set({ message: e.target.value })}
        />
      </Field>
      <CheckField id="incident-public" label="Show on the public status page" hint="Its title and every update will be public.">
        <Checkbox id="incident-public" checked={form.onStatusPage} onCheckedChange={(v) => set({ onStatusPage: v === true })} />
      </CheckField>
    </>
  );
}

export function IncidentPage({ id }: { id: string }) {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => platform.incident(id), [id]);
  const [action, setAction] = useState<StaffAction | null>(null);
  const [status, setStatus] = useState<IncidentRow['status'] | ''>('');
  const [message, setMessage] = useState('');
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [addresses, setAddresses] = useState('');
  const [review, setReview] = useState<string | null>(null);
  const change = useChange(reload);
  const manage = may('WORKSPACE_MANAGE');

  if (!data) {
    return (
      <Page title="Incident" breadcrumb={<Link href="/incidents">Incidents</Link>}>
        <LoadState error={error} retry={reload} />
      </Page>
    );
  }
  const { incident: i, updates, affected } = data;

  async function post(e: React.FormEvent) {
    e.preventDefault();
    setPosting(true);
    setPostError(null);
    try {
      await platform.postIncidentUpdate(id, (status || i.status) as IncidentRow['status'], message.trim());
      setMessage('');
      setStatus('');
      toast.success('Update posted.');
      await reload();
    } catch (err) {
      setPostError(errorMessage(err));
    } finally {
      setPosting(false);
    }
  }

  return (
    <Page title={i.title} description={<IncidentStatus row={i} />} breadcrumb={<Link href="/incidents">Incidents</Link>}>
      {error && <LoadState error={error} retry={reload} />}
      <Section title="Timeline">
        <List aria-label="Updates">
          {updates.map((u) => (
            <ListRow
              key={u.id}
              title={u.message}
              detail={`${incidentStatusNames[u.status as IncidentRow['status']] ?? u.status} · ${u.createdBy}`}
              meta={dateTime(u.createdAt)}
            />
          ))}
        </List>
        {manage && (
          <form onSubmit={post} className="mt-4 space-y-3">
            <FormRow>
              <Field id="update-status" label="Status" className="w-56">
                <Dropdown
                  id="update-status"
                  value={status || i.status}
                  options={statusOptions}
                  onChange={(v) => setStatus(v as IncidentRow['status'])}
                />
              </Field>
            </FormRow>
            <Field id="update-message" label="Update">
              <Textarea
                id="update-message"
                required
                rows={2}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </Field>
            {postError && (
              <p role="alert" className="text-sm text-destructive">
                {postError}
              </p>
            )}
            <Button type="submit" disabled={posting || !message.trim()}>
              {posting ? 'Posting…' : 'Post update'}
            </Button>
          </form>
        )}
      </Section>

      <Section
        title="Public status page"
        description={
          i.onStatusPage
            ? 'Shown on the public status page, with every update. Write updates for customers.'
            : 'Not on the public status page. Only staff see it.'
        }
        actions={
          manage && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setAction({
                  title: i.onStatusPage ? 'Take it off the status page' : 'Show it on the status page',
                  description: i.onStatusPage
                    ? 'The page is published again without it.'
                    : 'Its title and every update, including earlier ones, become public.',
                  confirmLabel: i.onStatusPage ? 'Take off' : 'Show',
                  run: change(i.onStatusPage ? 'Taken off the status page.' : 'Shown on the status page.', (r) =>
                    platform.changeIncident(id, { onStatusPage: !i.onStatusPage }, r),
                  ),
                })
              }
            >
              {i.onStatusPage ? 'Take off the status page' : 'Show on the status page'}
            </Button>
          )
        }
      />

      <Section
        title="Affected workspaces"
        description="Each is told in its own audit log when it is marked and when the incident is resolved."
      >
        {affected.length === 0 ? (
          <p className="text-sm text-muted-foreground">None marked.</p>
        ) : (
          <List aria-label="Affected workspaces">
            {affected.map((w) => (
              <ListRow
                key={w.id}
                title={<Link href={`/workspaces/${w.id}`}>{w.name}</Link>}
                detail={w.slug}
                actions={
                  manage && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setAction({
                          title: `Unmark ${w.name}`,
                          description: 'It stays in the workspace’s audit log.',
                          confirmLabel: 'Unmark',
                          run: change('Unmarked.', (r) =>
                            platform.changeIncident(
                              id,
                              {
                                affected: affected.filter((a) => a.id !== w.id).map((a) => a.id),
                              },
                              r,
                            ),
                          ),
                        })
                      }
                    >
                      Unmark
                    </Button>
                  )
                }
              />
            ))}
          </List>
        )}
        {manage && (
          <FormRow className="mt-4">
            <Field id="incident-add" label="Add workspaces" hint="Addresses, separated by commas" className="w-80">
              <Input
                id="incident-add"
                aria-describedby="incident-add-hint"
                value={addresses}
                onChange={(e) => setAddresses(e.target.value)}
              />
            </Field>
            <Button
              variant="secondary"
              disabled={!addresses.trim()}
              onClick={() =>
                setAction({
                  title: 'Mark affected workspaces',
                  description: 'Each is told in its own audit log.',
                  confirmLabel: 'Mark',
                  run: change('Marked.', async (r) => {
                    const ids = await workspaceIds(addresses);
                    await platform.changeIncident(
                      id,
                      {
                        affected: [...new Set([...affected.map((a) => a.id), ...ids])],
                      },
                      r,
                    );
                    setAddresses('');
                  }),
                })
              }
            >
              Mark
            </Button>
          </FormRow>
        )}
      </Section>

      <Section title="Review" description="What happened, why, and what changes so it doesn't happen again.">
        {manage ? (
          <FormStack>
            <Field id="incident-review" label="Review">
              <Textarea
                id="incident-review"
                rows={6}
                maxLength={20000}
                value={review ?? data.review}
                onChange={(e) => setReview(e.target.value)}
              />
            </Field>
            <div>
              <Button
                variant="secondary"
                disabled={review === null || review === data.review}
                onClick={() =>
                  setAction({
                    title: 'Save the review',
                    description: 'Staff can read it on this page.',
                    confirmLabel: 'Save',
                    run: change('Review saved.', async (r) => {
                      await platform.changeIncident(id, { review }, r);
                      setReview(null);
                    }),
                  })
                }
              >
                Save review
              </Button>
            </div>
          </FormStack>
        ) : (
          <p className="whitespace-pre-wrap text-sm">{data.review || 'Not written yet.'}</p>
        )}
      </Section>
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}

// ---- Banners -----------------------------------------------------------------------------------------

const toIso = (local: string) => (local ? new Date(local).toISOString() : null);

export function BannersPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => Promise.all([platform.banners(), platform.plans()]));
  const [action, setAction] = useState<StaffAction | null>(null);
  const [form, setForm] = useState({
    message: '',
    tone: 'info',
    audience: 'everyone',
    plans: [] as string[],
    addresses: '',
    startsAt: '',
    endsAt: '',
  });
  const change = useChange(reload);
  const manage = may('WORKSPACE_MANAGE');

  if (!data) {
    return (
      <Page title="Banners">
        <LoadState error={error} retry={reload} />
      </Page>
    );
  }
  const [banners, plans] = data;
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const audienceText = (b: Banner) =>
    b.audience === 'everyone' ? 'Everyone' : b.audience === 'plans' ? `Plans: ${b.plans.join(', ')}` : `${b.workspaces.length} workspaces`;

  return (
    <Page
      title="Banners"
      description="A notice at the top of the product, for everyone, some plans or chosen workspaces. People can dismiss it for the session."
    >
      {error && <LoadState error={error} retry={reload} />}
      <Section title="Banners">
        {banners.length === 0 ? (
          <EmptyState icon="campaign" title="No banners" description="Banners you show appear here." />
        ) : (
          <List aria-label="Banners">
            {banners.map((b) => (
              <ListRow
                key={b.id}
                title={b.message}
                detail={`${audienceText(b)} · from ${dateTime(b.startsAt)}${b.endsAt ? ` to ${dateTime(b.endsAt)}` : ''} · ${b.createdBy}`}
                meta={
                  b.showing ? (
                    <Badge variant={b.tone === 'warning' ? 'warning' : 'info'} dot>
                      Showing
                    </Badge>
                  ) : (
                    <Badge variant="neutral">{b.endedAt || (b.endsAt && new Date(b.endsAt) <= new Date()) ? 'Ended' : 'Scheduled'}</Badge>
                  )
                }
                actions={
                  manage &&
                  !b.endedAt && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setAction({
                          title: 'End this banner',
                          description: 'It disappears for everyone within a minute.',
                          confirmLabel: 'End',
                          run: change('Banner ended.', (r) => platform.endBanner(b.id, r)),
                        })
                      }
                    >
                      End
                    </Button>
                  )
                }
              />
            ))}
          </List>
        )}
      </Section>
      {manage && (
        <Section title="New banner">
          <FormStack>
            <Field id="banner-message" label="Message" hint="Up to 300 characters.">
              <Textarea
                id="banner-message"
                rows={2}
                maxLength={300}
                aria-describedby="banner-message-hint"
                value={form.message}
                onChange={(e) => set({ message: e.target.value })}
              />
            </Field>
            <FormRow>
              <Field id="banner-tone" label="Tone" className="w-44">
                <Dropdown
                  id="banner-tone"
                  value={form.tone}
                  options={[
                    { value: 'info', label: 'Information' },
                    { value: 'warning', label: 'Warning' },
                  ]}
                  onChange={(v) => set({ tone: v })}
                />
              </Field>
              <Field id="banner-audience" label="Who sees it" className="w-56">
                <Dropdown
                  id="banner-audience"
                  value={form.audience}
                  options={[
                    { value: 'everyone', label: 'Everyone' },
                    { value: 'plans', label: 'Workspaces on some plans' },
                    { value: 'workspaces', label: 'Chosen workspaces' },
                  ]}
                  onChange={(v) => set({ audience: v })}
                />
              </Field>
              <Field id="banner-starts" label="Starts" hint="Empty: now" className="w-56">
                <Input
                  id="banner-starts"
                  type="datetime-local"
                  aria-describedby="banner-starts-hint"
                  value={form.startsAt}
                  onChange={(e) => set({ startsAt: e.target.value })}
                />
              </Field>
              <Field id="banner-ends" label="Ends" hint="Empty: until ended" className="w-56">
                <Input
                  id="banner-ends"
                  type="datetime-local"
                  aria-describedby="banner-ends-hint"
                  value={form.endsAt}
                  onChange={(e) => set({ endsAt: e.target.value })}
                />
              </Field>
            </FormRow>
            {form.audience === 'plans' && (
              <fieldset>
                <legend className="mb-2 text-sm font-medium">Plans</legend>
                <div className="flex flex-wrap gap-4">
                  {plans.map((p) => (
                    <CheckField key={p.key} id={`banner-plan-${p.key}`} label={p.name}>
                      <Checkbox
                        id={`banner-plan-${p.key}`}
                        checked={form.plans.includes(p.key)}
                        onCheckedChange={(c) =>
                          set({
                            plans: c ? [...form.plans, p.key] : form.plans.filter((k) => k !== p.key),
                          })
                        }
                      />
                    </CheckField>
                  ))}
                </div>
              </fieldset>
            )}
            {form.audience === 'workspaces' && (
              <Field id="banner-workspaces" label="Workspace addresses" hint="Separated by commas">
                <Input
                  id="banner-workspaces"
                  aria-describedby="banner-workspaces-hint"
                  value={form.addresses}
                  onChange={(e) => set({ addresses: e.target.value })}
                />
              </Field>
            )}
            <div>
              <Button
                disabled={!form.message.trim()}
                onClick={() =>
                  setAction({
                    title: 'Show this banner',
                    description: form.message,
                    confirmLabel: 'Show banner',
                    run: change('Banner saved.', async (r) => {
                      const workspaces = form.audience === 'workspaces' ? await workspaceIds(form.addresses) : [];
                      await platform.createBanner(
                        {
                          message: form.message.trim(),
                          tone: form.tone,
                          audience: form.audience,
                          plans: form.plans,
                          workspaces,
                          startsAt: toIso(form.startsAt),
                          endsAt: toIso(form.endsAt),
                        },
                        r,
                      );
                      setForm({
                        message: '',
                        tone: 'info',
                        audience: 'everyone',
                        plans: [],
                        addresses: '',
                        startsAt: '',
                        endsAt: '',
                      });
                    }),
                  })
                }
              >
                Show banner
              </Button>
            </div>
          </FormStack>
        </Section>
      )}
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}

// ---- Abuse reports -----------------------------------------------------------------------------------

const actionOptions = (Object.keys(abuseActionNames) as NonNullable<AbuseReport['action']>[]).map((a) => ({
  value: a,
  label: abuseActionNames[a],
}));

export function AbusePage() {
  const { may } = useStaff();
  const [filter, setFilter] = useState<'open' | 'closed' | 'all'>('open');
  const { data, error, reload } = useLoad(() => platform.abuseReports(filter), [filter]);
  const [action, setAction] = useState<StaffAction | null>(null);
  const [taken, setTaken] = useState<NonNullable<AbuseReport['action']>>('dismissed');
  const takenRef = useRef(taken);
  takenRef.current = taken;
  const change = useChange(reload);

  return (
    <Page
      title="Abuse reports"
      description="Reports from the public form. Suspending a workspace is done on its own page, with its own reason."
      actions={
        <Dropdown
          id="abuse-filter"
          aria-label="Show"
          value={filter}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'closed', label: 'Closed' },
            { value: 'all', label: 'All' },
          ]}
          onChange={(v) => setFilter(v as typeof filter)}
        />
      }
    >
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : data.length === 0 ? (
        <EmptyState
          icon="flag"
          title={filter === 'open' ? 'Nothing to look at' : 'No reports'}
          description="Reports from the public form appear here."
        />
      ) : (
        <List aria-label="Abuse reports">
          {data.map((r) => (
            <ListRow
              key={r.id}
              title={
                <span>
                  {abuseCategoryNames[r.category]} ·{' '}
                  {r.workspaceId ? (
                    <Link href={`/workspaces/${r.workspaceId}`}>{r.workspaceName ?? r.workspaceSlug}</Link>
                  ) : (
                    r.workspaceAddress
                  )}
                </span>
              }
              detail={
                <span className="block">
                  <span className="block whitespace-pre-wrap">{r.details}</span>
                  <span className="text-muted-foreground">
                    From {r.reporterEmail} · {dateTime(r.createdAt)}
                    {r.action && ` · ${abuseActionNames[r.action]} by ${r.handledBy}`}
                  </span>
                </span>
              }
              meta={<Badge variant={r.status === 'open' ? 'warning' : 'neutral'}>{r.status === 'open' ? 'Open' : 'Closed'}</Badge>}
              actions={
                r.status === 'open' &&
                may('WORKSPACE_MANAGE') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setTaken('dismissed');
                      setAction({
                        title: 'Close this report',
                        description: 'Record what you did. The reporter isn’t told automatically.',
                        confirmLabel: 'Close report',
                        run: change('Report closed.', (reason) => platform.closeAbuseReport(r.id, takenRef.current, reason)),
                      });
                    }}
                  >
                    Close
                  </Button>
                )
              }
            />
          ))}
        </List>
      )}
      <ActionDialog action={action} onClose={() => setAction(null)}>
        <Field id="abuse-action" label="What you did">
          <Dropdown
            id="abuse-action"
            value={taken}
            options={actionOptions}
            onChange={(v) => setTaken(v as NonNullable<AbuseReport['action']>)}
          />
        </Field>
      </ActionDialog>
    </Page>
  );
}

// ---- Settings ----------------------------------------------------------------------------------------

export function SettingsPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(() => Promise.all([platform.settings(), platform.plans(), platform.terms()]));
  const [action, setAction] = useState<StaffAction | null>(null);
  const [draft, setDraft] = useState<{
    open: boolean;
    plan: string;
    days: string;
    reserved: string;
  } | null>(null);
  const [terms, setTerms] = useState({ version: '', summary: '', body: '' });
  const change = useChange(reload);
  const owner = may('STAFF_MANAGE');

  if (!data) {
    return (
      <Page title="Platform settings">
        <LoadState error={error} retry={reload} />
      </Page>
    );
  }
  const [settings, plans, versions] = data;
  const d = draft ?? {
    open: settings.signupOpen,
    plan: settings.defaultPlan,
    days: String(settings.trialDays),
    reserved: settings.reservedAddresses.join('\n'),
  };
  const set = (patch: Partial<typeof d>) => setDraft({ ...d, ...patch });

  return (
    <Page title="Platform settings" description={`Last changed by ${settings.updatedBy}, ${dateTime(settings.updatedAt)}.`}>
      {error && <LoadState error={error} retry={reload} />}
      <Section title="New workspaces">
        <FormStack>
          <CheckField id="settings-signup" label="Anyone can sign up" hint="When off, only workspaces staff create exist.">
            <Checkbox id="settings-signup" disabled={!owner} checked={d.open} onCheckedChange={(c) => set({ open: c === true })} />
          </CheckField>
          <FormRow>
            <Field id="settings-plan" label="New workspaces start on" className="w-56">
              <Dropdown
                id="settings-plan"
                disabled={!owner}
                value={d.plan}
                options={plans.filter((p) => !p.archived).map((p) => ({ value: p.key, label: p.name }))}
                onChange={(v) => set({ plan: v })}
              />
            </Field>
            <Field id="settings-trial" label="Trial length (days)" hint="Then read-only until a plan is chosen." className="w-56">
              <Input
                id="settings-trial"
                disabled={!owner}
                inputMode="numeric"
                aria-describedby="settings-trial-hint"
                value={d.days}
                onChange={(e) => set({ days: e.target.value.replace(/\D/g, '') })}
              />
            </Field>
          </FormRow>
          <Field id="settings-reserved" label="Addresses kept back" hint="One per line. Nobody can take these for a workspace.">
            <Textarea
              id="settings-reserved"
              disabled={!owner}
              rows={4}
              aria-describedby="settings-reserved-hint"
              value={d.reserved}
              onChange={(e) => set({ reserved: e.target.value })}
            />
          </Field>
          {owner && (
            <div>
              <Button
                disabled={draft === null}
                onClick={() =>
                  setAction({
                    title: 'Save platform settings',
                    description: d.open ? 'Anyone will be able to sign up.' : 'Only staff will be able to create workspaces.',
                    confirmLabel: 'Save',
                    run: change('Settings saved.', async (r) => {
                      await platform.changeSettings(
                        {
                          signupOpen: d.open,
                          defaultPlan: d.plan,
                          trialDays: Number(d.days),
                          reservedAddresses: d.reserved
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        },
                        r,
                      );
                      setDraft(null);
                    }),
                  })
                }
              >
                Save settings
              </Button>
            </div>
          )}
        </FormStack>
      </Section>

      <Section
        title="Terms"
        description="The newest version is the one owners accept. Publishing a new one asks every owner again at their next sign-in."
      >
        <List aria-label="Terms versions">
          {versions.map((v, n) => (
            <ListRow
              key={v.version}
              title={v.version}
              detail={v.summary || undefined}
              meta={
                <span className="flex items-center gap-2 text-sm text-muted-foreground">
                  {n === 0 && <Badge variant="success">Current</Badge>} {dateTime(v.publishedAt)} · {v.publishedBy}
                </span>
              }
            />
          ))}
        </List>
        {owner && (
          <FormStack className="mt-6">
            <FormRow>
              <Field id="terms-version" label="Version" hint="Such as 2027-01" className="w-48">
                <Input
                  id="terms-version"
                  aria-describedby="terms-version-hint"
                  value={terms.version}
                  onChange={(e) => setTerms({ ...terms, version: e.target.value })}
                />
              </Field>
              <Field id="terms-summary" label="What changed" className="w-full sm:w-96">
                <Input
                  id="terms-summary"
                  maxLength={500}
                  value={terms.summary}
                  onChange={(e) => setTerms({ ...terms, summary: e.target.value })}
                />
              </Field>
            </FormRow>
            <Field id="terms-body" label="Full text">
              <Textarea id="terms-body" rows={8} value={terms.body} onChange={(e) => setTerms({ ...terms, body: e.target.value })} />
            </Field>
            <div>
              <Button
                variant="secondary"
                disabled={!terms.version.trim() || !terms.body.trim()}
                onClick={() =>
                  setAction({
                    title: `Publish terms ${terms.version}`,
                    description: 'Every owner is asked to accept them at their next sign-in. A version can’t be changed once published.',
                    confirmLabel: 'Publish',
                    run: change('Terms published.', async (r) => {
                      await platform.publishTerms(
                        {
                          version: terms.version.trim(),
                          summary: terms.summary.trim(),
                          body: terms.body,
                        },
                        r,
                      );
                      setTerms({ version: '', summary: '', body: '' });
                    }),
                  })
                }
              >
                Publish terms
              </Button>
            </div>
          </FormStack>
        )}
      </Section>
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </Page>
  );
}
