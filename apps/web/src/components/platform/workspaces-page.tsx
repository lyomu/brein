'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  CheckField,
  Checkbox,
  DataList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  FormRow,
  Input,
  List,
  ListRow,
  Page,
  Section,
  StatGroup,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { dateTime, platform, type DeletionRecord, type FeatureFlag, type PlatformHealth, type WorkspaceRow } from '@/lib/platform';

import { ActionDialog, type StaffAction } from './action-dialog';
import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { useLoad } from './use-load';

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);
const money = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

export function WorkspacesPage() {
  const { may } = useStaff();
  const { data, error, reload } = useLoad(async () => {
    const [rows, health, flags, deletions] = await Promise.all([platform.workspaces(), platform.health(), platform.features(), platform.deletions()]);
    return { rows, health, flags, deletions };
  });
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = data?.rows.find((r) => r.id === openId) ?? null;

  return (
    <Page
      title="Workspaces"
      description="Every customer workspace. You see settings and counts, never their content."
      actions={may('WORKSPACE_MANAGE') && <Button onClick={() => setCreating(true)}>New workspace</Button>}
    >
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : (
        <>
          {error && <LoadState error={error} retry={reload} />}
          <HealthSummary health={data.health} />
          <DataList
            label="Workspaces"
            rows={data.rows}
            rowKey={(r) => r.id}
            search={(r) => `${r.name} ${r.slug} ${r.plan}`}
            filters={[
              {
                key: 'status',
                label: 'Status',
                options: [
                  { value: 'active', label: 'Active' },
                  { value: 'suspended', label: 'Suspended' },
                  { value: 'deleting', label: 'To be deleted' },
                  { value: 'hold', label: 'On legal hold' },
                ],
                matches: (r, v) => (v === 'deleting' ? !!r.deletionRequestedAt : v === 'hold' ? !!r.holdId : r.status === v),
              },
            ]}
            initialSort={{ key: 'name' }}
            empty={<EmptyState icon="domain" title="No workspaces yet" description="Create the first one, or wait for a company to sign up." />}
            columns={[
              {
                key: 'name',
                header: 'Workspace',
                sort: (r) => r.name,
                cell: (r) => (
                  <>
                    <div className="font-medium text-foreground">{r.name}</div>
                    <div className="text-xs text-muted-foreground">{r.slug}</div>
                  </>
                ),
              },
              { key: 'status', header: 'Status', sort: (r) => r.status, cell: (r) => <StatusBadges row={r} /> },
              { key: 'plan', header: 'Plan', sort: (r) => r.plan, cell: (r) => <span className="capitalize">{r.plan}</span> },
              { key: 'people', header: 'People', align: 'right', sort: (r) => r.members, cell: (r) => (r.seatLimit == null ? r.members : `${r.members} of ${r.seatLimit}`) },
              { key: 'tasks', header: 'Tasks', align: 'right', sort: (r) => r.tasks, cell: (r) => r.tasks },
              { key: 'ai', header: 'AI cost', align: 'right', sort: (r) => r.aiCostMicros, cell: (r) => money(r.aiCostMicros) },
              { key: 'active', header: 'Last active', sort: (r) => r.lastActive ?? null, cell: (r) => (r.lastActive ? shortDate(r.lastActive) : 'Never') },
              {
                key: 'open',
                header: 'Actions',
                align: 'right',
                cell: (r) => (
                  <Button size="sm" variant="secondary" aria-label={`Manage ${r.name}`} onClick={() => setOpenId(r.id)}>
                    Manage
                  </Button>
                ),
              },
            ]}
          />
          {data.deletions.length > 0 && <Deleted records={data.deletions} />}
          <ManageDialog row={open} flags={data.flags} onClose={() => setOpenId(null)} onChanged={reload} />
        </>
      )}
      <CreateDialog open={creating} onOpenChange={setCreating} onCreated={reload} />
    </Page>
  );
}

function HealthSummary({ health }: { health: PlatformHealth }) {
  return (
    <Section title="Health">
      <StatGroup
        stats={[
          { label: 'Workspaces', value: health.workspaces, sub: `${health.suspended} suspended` },
          { label: 'Failed events', value: health.outboxDead, sub: `${health.outboxPending} waiting` },
          { label: 'Integrations failing', value: health.integrationsFailing },
          { label: 'Database version', value: health.schemaVersion, sub: health.database ? 'Reachable' : 'Unreachable' },
        ]}
      />
      {health.notes.map((n) => (
        <p key={n} className="text-sm text-muted-foreground">
          {n}
        </p>
      ))}
    </Section>
  );
}

function StatusBadges({ row }: { row: WorkspaceRow }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      <Badge variant={row.status === 'active' ? 'success' : 'warning'} dot>
        {row.status === 'active' ? 'Active' : 'Suspended'}
      </Badge>
      {row.deleteAfter && <Badge variant="danger">Delete after {shortDate(row.deleteAfter)}</Badge>}
      {row.holdId && <Badge variant="info">Legal hold</Badge>}
    </span>
  );
}

function Deleted({ records }: { records: DeletionRecord[] }) {
  return (
    <Section title="Deleted workspaces" description="Proof of what was removed. These records stay.">
      <List>
        {records.map((r) => (
          <ListRow
            key={r.id}
            title={`${r.name} (${r.slug})`}
            detail={`${r.reason} · asked for by ${r.requestedBy}${r.approvedBy ? `, approved by ${r.approvedBy}` : ''}`}
            meta={
              <>
                <span>
                  {people(r.people)}, {r.files} {r.files === 1 ? 'file' : 'files'}{r.filesLeft > 0 ? ` (${r.filesLeft} still being removed)` : ''}
                </span>
                <span>{dateTime(r.deletedAt)}</span>
              </>
            }
          />
        ))}
      </List>
    </Section>
  );
}

/** Everything that can be done to one workspace. Its own page with tabs comes in stage 2. */
function ManageDialog({ row, flags, onClose, onChanged }: { row: WorkspaceRow | null; flags: FeatureFlag[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const [action, setAction] = useState<StaffAction | null>(null);
  return (
    <>
      <Dialog open={row !== null} onOpenChange={(o) => !o && onClose()}>
        <DialogContent size="lg">{row && <Manage key={row.id} row={row} flags={flags} ask={setAction} onChanged={onChanged} />}</DialogContent>
      </Dialog>
      <ActionDialog action={action} onClose={() => setAction(null)} />
    </>
  );
}

function Manage({ row, flags, ask, onChanged }: { row: WorkspaceRow; flags: FeatureFlag[]; ask: (a: StaffAction) => void; onChanged: () => Promise<void> }) {
  const { may } = useStaff();
  const [plan, setPlan] = useState(row.plan);
  const [seats, setSeats] = useState(row.seatLimit == null ? '' : String(row.seatLimit));
  const [until, setUntil] = useState(row.licenceExpiresAt?.slice(0, 10) ?? '');
  const [features, setFeatures] = useState<Record<string, boolean>>(() => Object.fromEntries(flags.map((f) => [f.key, row.flags[f.key] !== false])));
  const due = row.deleteAfter != null && new Date(row.deleteAfter) <= new Date();

  /** Runs the change, says so, and refreshes the list behind. */
  const then = (done: string, run: (reason: string) => Promise<unknown>) => async (reason: string) => {
    await run(reason);
    toast.success(done);
    await onChanged();
  };
  const asked = 'Request sent. See Approvals.';

  return (
    <>
      <DialogHeader>
        <DialogTitle>{row.name}</DialogTitle>
        <DialogDescription>
          {row.slug} · {people(row.members)} · {row.aiCalls} AI calls
        </DialogDescription>
      </DialogHeader>
      <div className="max-h-[65vh] space-y-6 overflow-y-auto px-1 pb-1">
        <StatusBadges row={row} />
        {may('BILLING_MANAGE') && (
          <Section size="card" title="Plan and seats">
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
                    title: `Change ${row.name}’s plan`,
                    description: `Plan ${plan}, ${seats ? `${seats} seats` : 'no seat limit'}, ${until ? `licence ends ${shortDate(until)}` : 'no end date'}. The workspace sees this in its own audit log.`,
                    confirmLabel: 'Save plan',
                    run: then(`${row.name} updated.`, (reason) =>
                      platform.setPlan(row.id, { plan, seatLimit: seats ? Number(seats) : null, licenceExpiresAt: until ? `${until}T23:59:59Z` : null, reason }),
                    ),
                  })
                }
              >
                Save plan
              </Button>
            </FormRow>
          </Section>
        )}
        {may('FLAGS_MANAGE') && (
          <Section
            size="card"
            title="Features"
            actions={
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  ask({
                    title: `Change ${row.name}’s features`,
                    description: `Off: ${flags.filter((f) => !features[f.key]).map((f) => f.key).join(', ') || 'nothing'}. This applies at once.`,
                    confirmLabel: 'Save features',
                    run: then(`${row.name} updated.`, (reason) => platform.setFeatures(row.id, features, reason)),
                  })
                }
              >
                Save features
              </Button>
            }
          >
            {flags.map((f) => (
              <CheckField key={f.key} id={`flag-${f.key}`} label={f.key} hint={f.description}>
                <Checkbox id={`flag-${f.key}`} checked={features[f.key]} onCheckedChange={(v) => setFeatures((s) => ({ ...s, [f.key]: v === true }))} />
              </CheckField>
            ))}
          </Section>
        )}
        {may('WORKSPACE_MANAGE') && (
          <Section size="card" title="Access and data">
            <List>
              {row.deletionRequestedAt == null && (
                <ListRow
                  title={row.status === 'active' ? 'Suspend' : 'Reactivate'}
                  detail={row.status === 'active' ? 'Locks everyone out at once. Nothing is lost.' : 'Lets everyone back in.'}
                  actions={
                    row.status === 'active' ? (
                      <Button size="sm" variant="secondary" onClick={() => ask({ title: `Suspend ${row.name}`, description: 'Everyone is locked out at once, and open chats close.', confirmLabel: 'Suspend', danger: true, run: then(`${row.name} is suspended.`, (r) => platform.suspend(row.id, r)) })}>
                        Suspend
                      </Button>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => ask({ title: `Reactivate ${row.name}`, description: 'Everyone can sign in again.', confirmLabel: 'Reactivate', run: then(`${row.name} is active again.`, (r) => platform.reactivate(row.id, r)) })}>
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
                  <Button size="sm" variant="secondary" onClick={() => ask({ title: `Send ${row.name}’s owners an export link`, description: 'Every active owner gets an email. The link works for 7 days and asks for their password, even while the workspace is suspended.', confirmLabel: 'Send link', run: then('Link sent to the owners.', (r) => platform.exportLink(row.id, r)) })}>
                    Send link
                  </Button>
                }
              />
            </List>
          </Section>
        )}
        {may('WORKSPACE_DELETE') && (
          <Section size="card" title="Deletion and legal hold">
            <List>
              <ListRow
                title={row.holdId ? 'On legal hold' : 'Legal hold'}
                detail={row.holdReason ?? 'Stops this workspace being deleted.'}
                actions={
                  row.holdId ? (
                    <Button size="sm" variant="secondary" onClick={() => ask({ title: `Lift the hold on ${row.name}`, description: 'Another Owner has to approve this.', confirmLabel: 'Ask for approval', run: then(asked, (r) => platform.liftHold(row.id, r)) })}>
                      Lift hold
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => ask({ title: `Place a legal hold on ${row.name}`, description: 'It can’t be deleted until the hold is lifted, which needs a second Owner.', confirmLabel: 'Place hold', run: then('Legal hold placed.', (r) => platform.hold(row.id, r)) })}>
                      Place hold
                    </Button>
                  )
                }
              />
              {row.deletionRequestedAt == null ? (
                <ListRow
                  title="Schedule deletion"
                  detail="Suspends now. Can be deleted for good after 30 days."
                  actions={
                    <Button size="sm" variant="danger" disabled={!!row.holdId} onClick={() => ask({ title: `Schedule ${row.name} for deletion`, description: `Everyone (${people(row.members)}) is locked out at once. You can cancel at any time; after 30 days it can be deleted for good.`, confirmLabel: 'Schedule deletion', danger: true, run: then(`${row.name} is scheduled for deletion.`, (r) => platform.scheduleDeletion(row.id, r)) })}>
                      Schedule deletion
                    </Button>
                  }
                />
              ) : (
                <>
                  <ListRow
                    title="Scheduled for deletion"
                    detail={`Can be deleted for good after ${shortDate(row.deleteAfter)}.`}
                    actions={
                      <Button size="sm" variant="secondary" onClick={() => ask({ title: `Cancel ${row.name}’s deletion`, description: 'The workspace goes back to how it was before.', confirmLabel: 'Cancel deletion', run: then('Deletion cancelled.', (r) => platform.cancelDeletion(row.id, r)) })}>
                        Cancel deletion
                      </Button>
                    }
                  />
                  {due && !row.holdId && (
                    <ListRow
                      title="Delete for good"
                      detail="Removes every record and file. Can’t be undone."
                      actions={
                        <Button size="sm" variant="danger" onClick={() => ask({ title: `Delete ${row.name} for good`, description: 'Another Owner has to approve this. Once they do, all records and files are removed and can’t be brought back.', confirmLabel: 'Ask for approval', danger: true, typed: row.slug, run: then(asked, (r) => platform.requestDelete(row.id, row.slug, r)) })}>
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
      </div>
    </>
  );
}

const blank = { name: '', subdomain: '', ownerEmail: '' };

function CreateDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: () => Promise<void> }) {
  const [form, setForm] = useState(blank);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function close(o: boolean) {
    onOpenChange(o);
    if (!o) {
      setForm(blank);
      setError(null);
      setLink(null);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await platform.create(form);
      void onCreated();
      if (r.mailed) {
        toast.success(`${form.name} created. Invitation sent to ${form.ownerEmail}.`);
        close(false);
      } else setLink(r.ownerInviteLink);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>New workspace</DialogTitle>
          <DialogDescription>The owner gets an email invitation to set up their account.</DialogDescription>
        </DialogHeader>
        {link ? (
          <div className="space-y-3">
            <p className="text-sm text-body">Workspace created. The email didn’t send, so share the owner’s invitation link:</p>
            <Input readOnly value={link} aria-label="Owner invitation link" onFocus={(e) => e.currentTarget.select()} />
            <DialogFooter>
              <Button onClick={() => close(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <form className="space-y-5" onSubmit={submit}>
            <Field id="t-name" label="Company name">
              <Input id="t-name" required autoFocus value={form.name} onChange={set('name')} />
            </Field>
            <Field id="t-sub" label="Address (subdomain)">
              <Input id="t-sub" required minLength={2} maxLength={40} value={form.subdomain} onChange={set('subdomain')} />
            </Field>
            <Field id="t-owner" label="Owner’s email">
              <Input id="t-owner" type="email" required value={form.ownerEmail} onChange={set('ownerEmail')} />
            </Field>
            <FormError message={error} />
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Creating…' : 'Create'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
