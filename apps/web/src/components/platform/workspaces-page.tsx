'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  EmptyState,
  Field,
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
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { dateTime, money, people, platform, type DeletionRecord, type WorkspaceQuery } from '@/lib/platform';

import { useStaff } from './console-shell';
import { LoadState } from './load-state';
import { MessageDialog } from './message-dialog';
import { useLoad } from './use-load';
import { WorkspaceStatus } from './workspace-page';

const statuses = [
  { value: '', label: 'Any status' },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'deleting', label: 'To be deleted' },
];
const sorts = [
  { value: 'name', label: 'Name' },
  { value: 'created', label: 'Newest' },
  { value: 'people', label: 'Most people' },
  { value: 'active', label: 'Most active' },
  { value: 'ai', label: 'Most AI spend' },
];

/** Every customer workspace, searched and paged on the server so it stays quick with thousands. */
export function WorkspacesPage() {
  const { may } = useStaff();
  const [filters, setFilters] = useState<Required<WorkspaceQuery>>({ q: '', plan: '', status: '', sort: 'name', page: 1 });
  const [search, setSearch] = useState('');
  const [plan, setPlan] = useState('');
  const { data, error, reload } = useLoad(() => platform.workspacePage(filters), [filters]);
  const deletions = useLoad(() => platform.deletions());
  const [creating, setCreating] = useState(false);
  const [messaging, setMessaging] = useState(false);
  const change = (next: Partial<WorkspaceQuery>) => {
    setFilters((f) => ({ ...f, page: 1, ...next }));
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <Page
      title="Workspaces"
      description="Every customer workspace. You see settings and counts, never their content."
      actions={
        <>
          {may('CONTACT') && (
            <Button variant="secondary" onClick={() => setMessaging(true)}>
              Message admins
            </Button>
          )}
          {may('WORKSPACE_MANAGE') && <Button onClick={() => setCreating(true)}>New workspace</Button>}
        </>
      }
      toolbar={
        <form
          role="search"
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            change({ q: search.trim(), plan: plan.trim() });
          }}
        >
          <Field id="ws-search" label="Name, address or owner’s email" className="w-72">
            <Input id="ws-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
          </Field>
          <Field id="ws-plan-filter" label="Plan" className="w-32">
            <Input id="ws-plan-filter" placeholder="Any" value={plan} onChange={(e) => setPlan(e.target.value)} />
          </Field>
          <Button type="submit" variant="secondary">
            Search
          </Button>
          <Field id="ws-status" label="Status" className="w-40">
            <Dropdown id="ws-status" value={filters.status} options={statuses} onChange={(v) => change({ status: v })} />
          </Field>
          <Field id="ws-sort" label="Sort by" className="w-40">
            <Dropdown id="ws-sort" value={filters.sort} options={sorts} onChange={(v) => change({ sort: v })} />
          </Field>
        </form>
      }
    >
      {!data ? (
        <LoadState error={error} retry={reload} />
      ) : (
        <>
          {error && <LoadState error={error} retry={reload} />}
          {data.items.length === 0 ? (
            filters.q || filters.plan || filters.status ? (
              <EmptyState icon="search_off" title="No workspaces match" description="Try another name, address or email, or clear the filters." />
            ) : (
              <EmptyState icon="domain" title="No workspaces yet" description="Create the first one, or wait for a company to sign up." />
            )
          ) : (
            <Table stack aria-label="Workspaces">
              <TableHeader>
                <TableRow>
                  <TableHead>Workspace</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="text-right">People</TableHead>
                  <TableHead className="text-right">Active</TableHead>
                  <TableHead className="text-right">AI, 30 days</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link href={`/workspaces/${r.id}`} className="font-medium text-foreground hover:underline">
                        {r.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">{r.slug}</div>
                    </TableCell>
                    <TableCell>
                      <WorkspaceStatus row={{ status: r.status, deleteAfter: r.deleteAfter, holdId: r.onHold ? 'hold' : null }} />
                    </TableCell>
                    <TableCell className="capitalize">{r.plan}</TableCell>
                    <TableCell className="text-right">{r.seatLimit == null ? r.people : `${r.people} of ${r.seatLimit}`}</TableCell>
                    <TableCell className="text-right">{r.activePeople ?? '–'}</TableCell>
                    <TableCell className="text-right">{money(r.aiCostMicros30Days)}</TableCell>
                    <TableCell>{shortDate(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <nav aria-label="Pages" className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>
              {data.total === 1 ? '1 workspace' : `${data.total} workspaces`} · page {data.page} of {pages}
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>
                Previous
              </Button>
              <Button size="sm" variant="secondary" disabled={data.page >= pages} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>
                Next
              </Button>
            </span>
          </nav>
        </>
      )}
      {deletions.data && deletions.data.length > 0 && <Deleted records={deletions.data} />}
      <CreateDialog open={creating} onOpenChange={setCreating} onCreated={reload} />
      <MessageDialog open={messaging} onOpenChange={setMessaging} />
    </Page>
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
