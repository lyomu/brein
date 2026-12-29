'use client';

import { useMemo, useState } from 'react';
import Link from '@/lib/nav';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  Heading,
  Icon,
  Input,
  Page,
  toast,
} from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';

import { errorMessage } from '@/lib/api';
import {
  PERMISSIONS, askForRole, cancelRequest, decideRequest, getRequests, getRoles, getTemporary, revokeTemporary,
  type RoleView,
} from '@/lib/access';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { DeleteRoleDialog, RoleDialog, type RoleDialogMode } from './role-dialog';


/** Administration → Roles and permissions: custom roles, temporary access and access requests (ADR 0033). */
export function RolesPage() {
  const me = useMe();
  const manager = !!me && can(me, 'roles.manage');
  const roles = useData('access-roles', () => getRoles(), []);
  const temp = useData('access-temp', () => (manager ? getTemporary() : Promise.resolve([])), []);
  const requests = useData('access-requests', () => getRequests(), []);
  const mine = useMemo(() => me?.permissions ?? [], [me]);
  const [dialog, setDialog] = useState<RoleDialogMode | null>(null);
  const [deleting, setDeleting] = useState<RoleView | null>(null);
  const [askRole, setAskRole] = useState('');
  const [askDays, setAskDays] = useState(7);
  const [askWhy, setAskWhy] = useState('');
  const [asking, setAsking] = useState(false);
  const list = Array.isArray(roles.data) ? roles.data : [];
  const reqs = Array.isArray(requests.data) ? requests.data : [];
  const grants = Array.isArray(temp.data) ? temp.data : [];

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try { await fn(); if (done) toast(done); void roles.reload(); void requests.reload(); void temp.reload(); } catch (e) { toast(errorMessage(e)); }
  };
  const reloadAll = () => { void roles.reload(); void requests.reload(); void temp.reload(); };

  return (
    <Page title="Roles and permissions"
      description="What each role allows, and who holds it. Owners can do everything."
      actions={
        <>
          <Button size="sm" variant="secondary" onClick={() => setAsking(true)}>Ask for a role</Button>
          {manager && <Button size="sm" onClick={() => setDialog({ kind: 'new' })}>New role</Button>}
        </>
      }>
        {(roles.error || requests.error) && <p role="alert" className="text-sm text-destructive">{roles.error ?? requests.error}</p>}
        <section aria-label="Roles" className="space-y-3">
          <Heading size="section">Roles</Heading>
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full min-w-[40rem] border-collapse text-sm">
              <caption className="sr-only">Which permissions each role has</caption>
              <thead>
                <tr className="border-b border-border">
                  <th scope="col" className="sticky left-0 bg-card px-3 py-2 text-left font-medium text-muted-foreground">Permission</th>
                  {list.map((r) => (
                    <th key={r.key} scope="col" className="px-3 py-2 text-center align-bottom font-medium text-foreground">
                      <div className="flex flex-col items-center gap-1">
                        <span>{r.name}</span>
                        <Badge variant={r.system ? 'neutral' : 'info'}>{r.system ? 'Built in' : 'Custom'}</Badge>
                        <span className="flex gap-0.5">
                          {manager && !r.system ? (
                            <Button size="icon-sm" variant="ghost" onClick={() => setDialog({ kind: 'edit', role: r })} aria-label={`Edit ${r.name}`} title="Edit"><Icon name="edit" size={16} /></Button>
                          ) : (
                            <Button size="icon-sm" variant="ghost" onClick={() => setDialog({ kind: 'view', role: r })} aria-label={`See ${r.name}`} title={manager && r.key !== 'owner' ? 'See what it allows, or change its AI abilities' : 'See what it allows'}><Icon name="visibility" size={16} /></Button>
                          )}
                          {manager && (
                            <Button size="icon-sm" variant="ghost" onClick={() => setDialog({ kind: 'new', from: r })} aria-label={`Copy ${r.name}`} title="Copy to a new role"><Icon name="content_copy" size={16} /></Button>
                          )}
                          {manager && !r.system && (
                            <Button size="icon-sm" variant="ghost" onClick={() => setDeleting(r)} aria-label={`Delete ${r.name}`} title="Delete"><Icon name="delete" size={16} /></Button>
                          )}
                        </span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PERMISSIONS.map((p) => (
                  <tr key={p.key} className="border-b border-border last:border-b-0">
                    <th scope="row" className="sticky left-0 bg-card px-3 py-2 text-left font-normal text-foreground">{p.label}</th>
                    {list.map((r) => {
                      const has = r.key === 'owner' || r.permissions.includes(p.key);
                      return (
                        <td key={r.key} className="px-3 py-2 text-center">
                          {has ? <Icon name="check" size={18} className="text-success" aria-label="Yes" /> : <span className="text-muted-foreground" aria-label="No">–</span>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Who holds each role">
            {list.map((r) => (
              <li key={r.key} className="rounded-md border border-border p-3">
                <p className="text-sm font-medium text-foreground">
                  {r.name} <span className="font-normal text-muted-foreground">· {r.people} {r.people === 1 ? 'person' : 'people'}</span>
                </p>
                {r.description && <p className="text-xs text-muted-foreground">{r.description}</p>}
                {(r.holders ?? []).length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(r.holders ?? []).map((h) => (
                      <Link key={h.membershipId} href={`/people/${h.membershipId}`} className="flex items-center gap-1.5 rounded-full border border-border py-0.5 pl-0.5 pr-2 text-xs hover:bg-muted">
                        <PersonAvatar membershipId={h.membershipId} name={h.name} size="sm" presence={false} className="size-5" />
                        {h.name}
                      </Link>
                    ))}
                    {r.people > (r.holders ?? []).length && <span className="self-center text-xs text-muted-foreground">and {r.people - (r.holders ?? []).length} more</span>}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">Nobody holds this role.</p>
                )}
              </li>
            ))}
          </ul>
        </section>
        {dialog && (
          <RoleDialog
            mode={dialog}
            mine={mine}
            onClose={() => setDialog(null)}
            onDuplicate={(r) => setDialog({ kind: 'new', from: r })}
            onSaved={(m) => { setDialog(null); toast(m); reloadAll(); }}
          />
        )}
        {deleting && (
          <DeleteRoleDialog role={deleting} roles={list} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); toast('Role deleted.'); reloadAll(); }} />
        )}
        <Dialog open={asking} onOpenChange={setAsking}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Ask for a role for a while</DialogTitle>
              <DialogDescription>Someone who manages roles is asked to approve it. It ends by itself after the days you choose.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <Field id="ask-role" label="Role">
                <Dropdown id="ask-role" value={askRole} onChange={(v) => setAskRole(v)} options={[{ value: '', label: 'Choose…' }, ...list.filter((r) => r.key !== 'owner').map((r) => ({ value: r.key, label: r.name }))]} /></Field>
              <Field id="ask-days" label="Days (1 to 90)"><Input id="ask-days" type="number" min={1} max={90} value={askDays} onChange={(e) => setAskDays(Number(e.target.value))} /></Field>
              <Field id="ask-why" label="Why you need it"><Input id="ask-why" value={askWhy} onChange={(e) => setAskWhy(e.target.value)} /></Field>
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
              <Button disabled={!askRole || !askWhy.trim()} onClick={() => void run(async () => { await askForRole(askRole, askDays, askWhy); setAskWhy(''); setAsking(false); }, 'Request sent.')}>Send request</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <section aria-label="Access requests">
          <Heading size="section" className="mb-2">{manager ? 'Access requests' : 'Your requests'}</Heading>
          {reqs.length === 0 && <p className="text-muted-foreground">No requests.</p>}
          <ul className="space-y-2">
            {reqs.map((q) => (
              <li key={q.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-border p-3">
                <div>
                  <p className="text-foreground"><span className="font-semibold">{q.requesterName}</span> asked for <span className="font-semibold">{q.roleName}</span> for {q.days} days <Badge variant={q.status === 'approved' ? 'success' : q.status === 'pending' ? 'warning' : 'neutral'}>{q.status}</Badge></p>
                  <p className="text-muted-foreground">{q.reason}</p>
                  {q.decidedByName && <p className="text-muted-foreground">Answered by {q.decidedByName}{q.decisionNote ? `: ${q.decisionNote}` : ''}</p>}
                </div>
                <div className="flex gap-1">
                  {q.canDecide && <><Button size="sm" onClick={() => void run(() => decideRequest(q.id, true), 'Approved.')} aria-label={`Approve ${q.requesterName}'s request`}>Approve</Button>
                    <Button size="sm" variant="outline" onClick={() => void run(() => decideRequest(q.id, false), 'Turned down.')} aria-label={`Turn down ${q.requesterName}'s request`}>Turn down</Button></>}
                  {q.mine && q.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => void run(() => cancelRequest(q.id))}>Cancel</Button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
        {manager && (
          <section aria-label="Temporary access">
            <Heading size="section" className="mb-2">Temporary access right now</Heading>
            {grants.length === 0 && <p className="text-muted-foreground">Nobody has temporary access.</p>}
            <ul className="space-y-1">
              {grants.map((g) => (
                <li key={g.id} className="flex items-center justify-between gap-2">
                  <span className="text-foreground">{g.memberName}: {g.roleName}, until {new Date(g.expiresAt).toLocaleDateString()} (given by {g.grantedByName})</span>
                  <Button size="sm" variant="ghost" onClick={() => void run(() => revokeTemporary(g.id), 'Access ended.')} aria-label={`End ${g.memberName}'s temporary ${g.roleName} access`}>End now</Button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </Page>
  );
}
