'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  Button,
  CheckField,
  Checkbox,
  EmptyState,
  Field,
  FormRow,
  Input,
  List,
  ListRow,
  Page,
  Section,
  StatGroup,
  TabNav,
  TabNavItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { dateTime, money, people, platform, type FeatureFlag, type TimelineEntry, type UsageDay, type WorkspaceDetail } from '@/lib/platform';

import { ActionDialog, type StaffAction } from './action-dialog';
import { actionName, changes } from './audit-page';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { MessageDialog } from './message-dialog';
import { useLoad } from './use-load';

export const workspaceTabs = [
  { path: '', label: 'Summary' },
  { path: 'plan', label: 'Plan and seats' },
  { path: 'features', label: 'Features' },
  { path: 'usage', label: 'Usage' },
  { path: 'health', label: 'Health' },
  { path: 'timeline', label: 'Timeline' },
  { path: 'notes', label: 'Notes' },
  { path: 'danger', label: 'Danger zone' },
] as const;
type Tab = (typeof workspaceTabs)[number]['path'];

type StatusShape = Pick<WorkspaceDetail, 'status' | 'deleteAfter' | 'holdId'>;

export function WorkspaceStatus({ row }: { row: StatusShape }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {row.status === 'deleting' ? (
        <Badge variant="danger" dot>
          Delete after {shortDate(row.deleteAfter)}
        </Badge>
      ) : (
        <Badge variant={row.status === 'active' ? 'success' : 'warning'} dot>
          {row.status === 'active' ? 'Active' : 'Suspended'}
        </Badge>
      )}
      {row.holdId && <Badge variant="info">Legal hold</Badge>}
    </span>
  );
}

/** One workspace: a tab per address, so a link can point straight at its usage or timeline. */
export function WorkspacePage({ id, tab }: { id: string; tab: string }) {
  const { may } = useStaff();
  const current: Tab = (workspaceTabs.find((t) => t.path === tab)?.path ?? '') as Tab;
  const { data, error, reload } = useLoad(async () => {
    const [ws, flags] = await Promise.all([platform.workspace(id), platform.features()]);
    return { ws, flags };
  });
  const [action, setAction] = useState<StaffAction | null>(null);
  const [messaging, setMessaging] = useState(false);
  const base = `/workspaces/${id}`;

  if (!data) {
    return (
      <Page title="Workspace" breadcrumb={<Link href="/workspaces">Workspaces</Link>}>
        <LoadState error={error} retry={reload} />
      </Page>
    );
  }
  const ws = data.ws;
  /** Runs the change, says so, and loads the workspace again. */
  const then = (done: string, run: (reason: string) => Promise<unknown>) => async (reason: string) => {
    await run(reason);
    toast.success(done);
    await reload();
  };

  return (
    <Page
      title={ws.name}
      description={`${ws.slug} · ${people(ws.members)} · ${ws.plan}`}
      breadcrumb={<Link href="/workspaces">Workspaces</Link>}
      actions={
        may('CONTACT') && (
          <Button variant="secondary" onClick={() => setMessaging(true)}>
            Message admins
          </Button>
        )
      }
      toolbar={
        <TabNav label="Workspace">
          {workspaceTabs.map((t) => (
            <TabNavItem key={t.path} current={current === t.path}>
              <Link href={t.path ? `${base}/${t.path}` : base}>{t.label}</Link>
            </TabNavItem>
          ))}
        </TabNav>
      }
    >
      {error && <LoadState error={error} retry={reload} />}
      {current === '' && <Summary ws={ws} ask={setAction} then={then} />}
      {current === 'plan' && <Plan ws={ws} ask={setAction} then={then} />}
      {current === 'features' && <Features ws={ws} flags={data.flags} ask={setAction} then={then} />}
      {current === 'usage' && <Usage id={id} />}
      {current === 'health' && <Health ws={ws} />}
      {current === 'timeline' && <Timeline id={id} />}
      {current === 'notes' && <Notes id={id} />}
      {current === 'danger' && <Danger ws={ws} ask={setAction} then={then} />}
      <ActionDialog action={action} onClose={() => setAction(null)} />
      <MessageDialog open={messaging} onOpenChange={setMessaging} workspace={ws} />
    </Page>
  );
}

type Then = (done: string, run: (reason: string) => Promise<unknown>) => (reason: string) => Promise<void>;
type Props = { ws: WorkspaceDetail; ask: (a: StaffAction) => void; then: Then };

function Summary({ ws, ask, then }: Props) {
  const { may } = useStaff();
  return (
    <>
      <WorkspaceStatus row={ws} />
      <StatGroup
        stats={[
          { label: 'People', value: ws.members, sub: ws.seatLimit == null ? 'No seat limit' : `of ${ws.seatLimit} seats` },
          { label: 'AI this month', value: money(ws.aiCostMicrosThisMonth), sub: `${ws.aiCallsThisMonth} calls` },
          { label: 'Last activity', value: ws.lastActive ? shortDate(ws.lastActive) : 'None yet' },
          { label: 'Created', value: shortDate(ws.createdAt) },
        ]}
      />
      <Section title="Owners">
        {ws.owners.length === 0 ? (
          <EmptyState icon="person_add" title="No owner has joined" description="The owner invitation can be sent again, to the same or a corrected address." />
        ) : (
          <List>
            {ws.owners.map((o) => (
              <ListRow key={o.email} title={o.name} detail={o.email} />
            ))}
          </List>
        )}
      </Section>
      {may('WORKSPACE_MANAGE') && (
        <Section title="Name and address">
          <List>
            <ListRow
              title="Rename"
              detail={`Shown to everyone in ${ws.name}.`}
              actions={<RenameButton ws={ws} ask={ask} then={then} />}
            />
            <ListRow
              title="Change address"
              detail={ws.oldAddresses.length ? `Old addresses still forwarding: ${ws.oldAddresses.join(', ')}.` : 'The old address forwards for 90 days.'}
              actions={<AddressButton ws={ws} ask={ask} then={then} />}
            />
            {!ws.ownerJoined && ws.status === 'active' && (
              <ListRow title="Send the owner invitation again" detail="Earlier owner invitations stop working." actions={<OwnerInviteButton ws={ws} ask={ask} then={then} />} />
            )}
          </List>
        </Section>
      )}
    </>
  );
}

function RenameButton({ ws, ask, then }: Props) {
  return <AskWithValue label="Rename" fieldLabel="New name" initial={ws.name} ask={ask} build={(name) => ({
    title: `Rename ${ws.name}`,
    description: 'Everyone in the workspace sees the new name at once. Its own audit log records the change.',
    confirmLabel: 'Rename',
    run: then('Renamed.', (r) => platform.rename(ws.id, name, r)),
  })} />;
}

function AddressButton({ ws, ask, then }: Props) {
  return <AskWithValue label="Change address" fieldLabel="New address" hint={`Letters, numbers and hyphens. Now ${ws.slug}.`} initial={ws.slug} ask={ask} build={(address) => ({
    title: `Move ${ws.name} to a new address`,
    description: `The old address, ${ws.slug}, sends people on for 90 days. Owners are emailed, and anyone using single sign-on must update their identity provider.`,
    confirmLabel: 'Change address',
    run: then('Address changed.', (r) => platform.changeAddress(ws.id, address, r)),
  })} />;
}

function OwnerInviteButton({ ws, ask, then }: Props) {
  return <AskWithValue label="Send again" fieldLabel="Owner’s email" type="email" initial="" ask={ask} build={(email) => ({
    title: `Invite ${ws.name}’s owner again`,
    description: 'A new invitation goes to this address. Any earlier owner invitation stops working.',
    confirmLabel: 'Send invitation',
    run: then('Invitation sent.', (r) => platform.ownerInvite(ws.id, email, r)),
  })} />;
}

/** Asks for one value first, then hands over to the shared reason dialog. */
function AskWithValue({ label, fieldLabel, hint, initial, type, ask, build }: {
  label: string; fieldLabel: string; hint?: string; initial: string; type?: string; ask: (a: StaffAction) => void; build: (value: string) => StaffAction;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(initial);
  const id = `value-${label.toLowerCase().replace(/\W+/g, '-')}`;
  if (!editing) {
    return (
      <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
        {label}
      </Button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        ask(build(value.trim()));
        setEditing(false);
      }}
    >
      <Field id={id} label={fieldLabel} hint={hint} className="w-56">
        <Input id={id} type={type} required autoFocus aria-describedby={hint ? `${id}-hint` : undefined} value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <Button size="sm" type="submit">
        Continue
      </Button>
      <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </form>
  );
}

function Plan({ ws, ask, then }: Props) {
  const { may } = useStaff();
  const [plan, setPlan] = useState(ws.plan);
  const [seats, setSeats] = useState(ws.seatLimit == null ? '' : String(ws.seatLimit));
  const [until, setUntil] = useState(ws.licenceExpiresAt?.slice(0, 10) ?? '');
  if (!may('BILLING_MANAGE')) {
    return (
      <StatGroup
        stats={[
          { label: 'Plan', value: <span className="capitalize">{ws.plan}</span> },
          { label: 'Seats', value: ws.seatLimit == null ? 'No limit' : `${ws.members} of ${ws.seatLimit}` },
          { label: 'Licence ends', value: ws.licenceExpiresAt ? shortDate(ws.licenceExpiresAt) : 'No end date' },
        ]}
      />
    );
  }
  return (
    <Section title="Plan and seats" description="The workspace sees changes in its own audit log.">
      <FormRow>
        <Field id="ws-plan" label="Plan" className="w-36">
          <Input id="ws-plan" value={plan} onChange={(e) => setPlan(e.target.value)} />
        </Field>
        <Field id="ws-seats" label="Seat limit" className="w-28">
          <Input id="ws-seats" inputMode="numeric" placeholder="No limit" value={seats} onChange={(e) => setSeats(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field id="ws-until" label="Licence ends" className="w-44">
          <Input id="ws-until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
        </Field>
        <Button
          variant="secondary"
          onClick={() =>
            ask({
              title: `Change ${ws.name}’s plan`,
              description: `Plan ${plan}, ${seats ? `${seats} seats` : 'no seat limit'}, ${until ? `licence ends ${shortDate(until)}` : 'no end date'}.`,
              confirmLabel: 'Save plan',
              run: then(`${ws.name} updated.`, (reason) =>
                platform.setPlan(ws.id, { plan, seatLimit: seats ? Number(seats) : null, licenceExpiresAt: until ? `${until}T23:59:59Z` : null, reason }),
              ),
            })
          }
        >
          Save plan
        </Button>
      </FormRow>
    </Section>
  );
}

function Features({ ws, flags, ask, then }: Props & { flags: FeatureFlag[] }) {
  const { may } = useStaff();
  const [features, setFeatures] = useState<Record<string, boolean>>(() => Object.fromEntries(flags.map((f) => [f.key, ws.flags[f.key] !== false])));
  const editable = may('FLAGS_MANAGE');
  return (
    <Section
      title="Features"
      description="Switched off here, a feature disappears for everyone in the workspace."
      actions={
        editable && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              ask({
                title: `Change ${ws.name}’s features`,
                description: `Off: ${flags.filter((f) => !features[f.key]).map((f) => f.key).join(', ') || 'nothing'}. This applies at once.`,
                confirmLabel: 'Save features',
                run: then(`${ws.name} updated.`, (reason) => platform.setFeatures(ws.id, features, reason)),
              })
            }
          >
            Save features
          </Button>
        )
      }
    >
      {flags.map((f) => (
        <CheckField key={f.key} id={`flag-${f.key}`} label={f.key} hint={f.description}>
          <Checkbox id={`flag-${f.key}`} disabled={!editable} checked={features[f.key]} onCheckedChange={(v) => setFeatures((s) => ({ ...s, [f.key]: v === true }))} />
        </CheckField>
      ))}
    </Section>
  );
}

const bytes = (n: number | null | undefined) => {
  if (n == null) return '–';
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
};
const figure = (n: number | null | undefined) => (n == null ? '–' : n);

function Usage({ id }: { id: string }) {
  const [days, setDays] = useState(30);
  const { data, error, reload } = useLoad(() => platform.usage(id, days), [days]);
  if (!data) return <LoadState error={error} retry={reload} />;
  const total = (pick: (d: UsageDay) => number) => data.reduce((s, d) => s + pick(d), 0);
  const latest = data.at(-1);
  return (
    <Section
      title={`Last ${days} days`}
      description="Saved every hour. History starts when this was turned on, except AI use, which goes back further. A dash means not recorded that day."
      actions={
        <Button size="sm" variant="secondary" onClick={() => setDays((d) => (d === 30 ? 90 : 30))}>
          {days === 30 ? 'Show 90 days' : 'Show 30 days'}
        </Button>
      }
    >
      {error && <LoadState error={error} retry={reload} />}
      {data.length === 0 ? (
        <EmptyState icon="monitoring" title="No figures yet" description="The first figures are saved within the hour." />
      ) : (
        <>
          <StatGroup
            stats={[
              { label: 'People', value: figure(latest?.people), sub: `${figure(latest?.activePeople)} active on the last day` },
              { label: 'Storage', value: bytes(latest?.storageBytes) },
              { label: 'AI cost', value: money(total((d) => d.aiCostMicros)), sub: `${total((d) => d.aiCalls)} calls` },
              { label: 'Errors', value: total((d) => d.errors), sub: `${total((d) => d.mailSent ?? 0)} emails sent` },
            ]}
          />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Day</TableHead>
                <TableHead className="text-right">People</TableHead>
                <TableHead className="text-right">Active</TableHead>
                <TableHead className="text-right">Emails sent</TableHead>
                <TableHead className="text-right">AI calls</TableHead>
                <TableHead className="text-right">AI cost</TableHead>
                <TableHead className="text-right">Errors</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...data].reverse().map((d) => (
                <TableRow key={d.day}>
                  <TableCell>{shortDate(d.day)}</TableCell>
                  <TableCell className="text-right">{figure(d.people)}</TableCell>
                  <TableCell className="text-right">{figure(d.activePeople)}</TableCell>
                  <TableCell className="text-right">{figure(d.mailSent)}</TableCell>
                  <TableCell className="text-right">{d.aiCalls}</TableCell>
                  <TableCell className="text-right">{money(d.aiCostMicros)}</TableCell>
                  <TableCell className="text-right">{d.errors}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </Section>
  );
}

function Health({ ws }: { ws: WorkspaceDetail }) {
  const notes = [
    ws.outboxDead > 0 && `${ws.outboxDead} events gave up after repeated failures.`,
    ws.integrationsFailing > 0 && `${ws.integrationsFailing} integrations are degraded or failing.`,
    !ws.ownerJoined && 'No owner has joined yet.',
  ].filter(Boolean) as string[];
  return (
    <Section title="Health">
      <StatGroup
        stats={[
          { label: 'Events waiting', value: ws.outboxPending },
          { label: 'Failed events', value: ws.outboxDead },
          { label: 'Integrations failing', value: ws.integrationsFailing },
          { label: 'Owner joined', value: ws.ownerJoined ? 'Yes' : 'No' },
        ]}
      />
      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing needs attention.</p>
      ) : (
        <List>
          {notes.map((n) => (
            <ListRow key={n} title={n} />
          ))}
        </List>
      )}
    </Section>
  );
}

function Timeline({ id }: { id: string }) {
  const { data, error, reload } = useLoad(() => platform.timeline(id));
  if (!data) return <LoadState error={error} retry={reload} />;
  if (data.length === 0) return <EmptyState icon="history" title="Nothing yet" description="Staff changes and notes on this workspace appear here." />;
  return (
    <List aria-label="Timeline">
      {data.map((e) => (
        <TimelineRow key={e.id} e={e} />
      ))}
    </List>
  );
}

function TimelineRow({ e }: { e: TimelineEntry }) {
  const changed = e.kind === 'action' ? changes(e.before ?? null, e.after ?? null) : '';
  return (
    <ListRow
      title={e.kind === 'note' ? `Note by ${e.actorName}` : `${actionName(e.action ?? '')} by ${e.actorName}`}
      detail={e.kind === 'note' ? e.body : [changed, e.reason && `Reason: ${e.reason}`].filter(Boolean).join(' · ') || undefined}
      meta={<span>{dateTime(e.at)}</span>}
    />
  );
}

function Notes({ id }: { id: string }) {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(async () => (await platform.timeline(id)).filter((e) => e.kind === 'note'));
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      await platform.addNote(id, body.trim());
      setBody('');
      await reload();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Notes" description="Private to the platform team. The customer never sees them.">
      {may('CONTACT') && (
        <form className="space-y-3" onSubmit={add}>
          <Field id="note-body" label="New note">
            <Textarea id="note-body" required maxLength={4000} rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <FormError message={formError} />
          <Button type="submit" size="sm" disabled={busy || !body.trim()}>
            {busy ? 'Saving…' : 'Add note'}
          </Button>
        </form>
      )}
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : data.length === 0 ? (
        <EmptyState icon="sticky_note_2" title="No notes yet" description="Write down calls, promises and anything the next person should know." />
      ) : (
        <List aria-label="Notes">
          {data.map((n) => (
            <ListRow
              key={n.id}
              title={n.body}
              meta={
                <span>
                  {n.actorName} · {dateTime(n.at)}
                </span>
              }
              actions={
                n.mine &&
                may('CONTACT') && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      try {
                        await platform.deleteNote(id, n.id);
                        await reload();
                      } catch (err) {
                        toast.error(errorMessage(err));
                      }
                    }}
                  >
                    Delete
                  </Button>
                )
              }
            />
          ))}
        </List>
      )}
    </Section>
  );
}

function Danger({ ws, ask, then }: Props) {
  const { may } = useStaff();
  const due = ws.deleteAfter != null && new Date(ws.deleteAfter) <= new Date();
  const asked = 'Request sent. See Approvals.';
  if (!may('WORKSPACE_MANAGE') && !may('WORKSPACE_DELETE')) {
    return <EmptyState icon="lock" title="Nothing you can change here" description="Your role can look but not suspend or delete workspaces." />;
  }
  return (
    <>
      {may('WORKSPACE_MANAGE') && (
        <Section title="Access and data">
          <List>
            {ws.deletionRequestedAt == null && (
              <ListRow
                title={ws.status === 'active' ? 'Suspend' : 'Reactivate'}
                detail={ws.status === 'active' ? 'Locks everyone out at once. Nothing is lost.' : 'Lets everyone back in.'}
                actions={
                  ws.status === 'active' ? (
                    <Button size="sm" variant="secondary" onClick={() => ask({ title: `Suspend ${ws.name}`, description: 'Everyone is locked out at once, and open chats close.', confirmLabel: 'Suspend', danger: true, run: then(`${ws.name} is suspended.`, (r) => platform.suspend(ws.id, r)) })}>
                      Suspend
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => ask({ title: `Reactivate ${ws.name}`, description: 'Everyone can sign in again.', confirmLabel: 'Reactivate', run: then(`${ws.name} is active again.`, (r) => platform.reactivate(ws.id, r)) })}>
                      Reactivate
                    </Button>
                  )
                }
              />
            )}
            <ListRow
              title="Send owners an export link"
              detail="Only an owner can open it. You never see the data."
              actions={
                <Button size="sm" variant="secondary" onClick={() => ask({ title: `Send ${ws.name}’s owners an export link`, description: 'Every active owner gets an email. The link works for 7 days and asks for their password, even while the workspace is suspended.', confirmLabel: 'Send link', run: then('Link sent to the owners.', (r) => platform.exportLink(ws.id, r)) })}>
                  Send link
                </Button>
              }
            />
          </List>
        </Section>
      )}
      {may('WORKSPACE_DELETE') && (
        <Section title="Deletion and legal hold">
          <List>
            <ListRow
              title={ws.holdId ? 'On legal hold' : 'Legal hold'}
              detail={ws.holdReason ?? 'Stops this workspace being deleted.'}
              actions={
                ws.holdId ? (
                  <Button size="sm" variant="secondary" onClick={() => ask({ title: `Lift the hold on ${ws.name}`, description: 'Another Owner has to approve this.', confirmLabel: 'Ask for approval', run: then(asked, (r) => platform.liftHold(ws.id, r)) })}>
                    Lift hold
                  </Button>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => ask({ title: `Place a legal hold on ${ws.name}`, description: 'It can’t be deleted until the hold is lifted, which needs a second Owner.', confirmLabel: 'Place hold', run: then('Legal hold placed.', (r) => platform.hold(ws.id, r)) })}>
                    Place hold
                  </Button>
                )
              }
            />
            {ws.deletionRequestedAt == null ? (
              <ListRow
                title="Schedule deletion"
                detail="Suspends now. Can be deleted for good after 30 days."
                actions={
                  <Button size="sm" variant="danger" disabled={!!ws.holdId} onClick={() => ask({ title: `Schedule ${ws.name} for deletion`, description: `Everyone (${people(ws.members)}) is locked out at once. You can cancel at any time; after 30 days it can be deleted for good.`, confirmLabel: 'Schedule deletion', danger: true, run: then(`${ws.name} is scheduled for deletion.`, (r) => platform.scheduleDeletion(ws.id, r)) })}>
                    Schedule deletion
                  </Button>
                }
              />
            ) : (
              <>
                <ListRow
                  title="Scheduled for deletion"
                  detail={`Can be deleted for good after ${shortDate(ws.deleteAfter)}.`}
                  actions={
                    <Button size="sm" variant="secondary" onClick={() => ask({ title: `Cancel ${ws.name}’s deletion`, description: 'The workspace goes back to how it was before.', confirmLabel: 'Cancel deletion', run: then('Deletion cancelled.', (r) => platform.cancelDeletion(ws.id, r)) })}>
                      Cancel deletion
                    </Button>
                  }
                />
                {due && !ws.holdId && (
                  <ListRow
                    title="Delete for good"
                    detail="Removes every record and file. Can’t be undone."
                    actions={
                      <Button size="sm" variant="danger" onClick={() => ask({ title: `Delete ${ws.name} for good`, description: 'Another Owner has to approve this. Once they do, all records and files are removed and can’t be brought back.', confirmLabel: 'Ask for approval', danger: true, typed: ws.slug, run: then(asked, (r) => platform.requestDelete(ws.id, ws.slug, r)) })}>
                        Delete for good
                      </Button>
                    }
                  />
                )}
              </>
            )}
          </List>
        </Section>
      )}
    </>
  );
}
