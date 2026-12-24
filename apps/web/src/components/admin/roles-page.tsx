'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  Dropdown,
  Field,
  Heading,
  Input,
  Label,
  Page,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  PERMISSIONS, askForRole, cancelRequest, decideRequest, deleteRole, getRequests, getRoles, getTemporary, revokeTemporary, saveRole,
  type RoleView,
} from '@/lib/access';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';


/** Administration → Roles and permissions: custom roles, temporary access and access requests (ADR 0033). */
export function RolesPage() {
  const me = useMe();
  const manager = !!me && can(me, 'roles.manage');
  const roles = useData('access-roles', () => getRoles(), []);
  const temp = useData('access-temp', () => (manager ? getTemporary() : Promise.resolve([])), []);
  const requests = useData('access-requests', () => getRequests(), []);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [askRole, setAskRole] = useState('');
  const [askDays, setAskDays] = useState(7);
  const [askWhy, setAskWhy] = useState('');
  const list = Array.isArray(roles.data) ? roles.data : [];
  const reqs = Array.isArray(requests.data) ? requests.data : [];
  const grants = Array.isArray(temp.data) ? temp.data : [];

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try { await fn(); if (done) toast(done); void roles.reload(); void requests.reload(); void temp.reload(); } catch (e) { toast(errorMessage(e)); }
  };
  const edit = (r: RoleView | null) => {
    setEditing(r ? r.key : 'new'); setName(r?.name ?? ''); setDescription(r?.description ?? ''); setPicked(r?.permissions ?? []);
  };
  const save = () => run(async () => { await saveRole(editing === 'new' ? null : editing, { name, description, permissions: picked }); setEditing(null); }, 'Role saved.');

  return (
    <Page title="Roles and permissions"
      actions={manager && <Button size="sm" onClick={() => edit(null)}>New role</Button>}>
        {(roles.error || requests.error) && <p role="alert" className="text-sm text-destructive">{roles.error ?? requests.error}</p>}
        <section aria-label="Roles">
          <Heading size="section" className="mb-2">Roles</Heading>
          <ul className="space-y-2">
            {list.map((r) => (
              <li key={r.key} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-foreground">{r.name}</span>
                    <Badge variant={r.system ? 'neutral' : 'info'}>{r.system ? 'Built in' : 'Custom'}</Badge>
                    <span className="text-muted-foreground">{r.people} {r.people === 1 ? 'person' : 'people'}</span>
                  </div>
                  {manager && !r.system && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="outline" onClick={() => edit(r)} aria-label={`Edit ${r.name}`}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => void run(() => deleteRole(r.key), 'Role deleted.')} aria-label={`Delete ${r.name}`}>Delete</Button>
                    </div>
                  )}
                </div>
                {r.description && <p className="mt-1 text-muted-foreground">{r.description}</p>}
                <p className="mt-1 text-muted-foreground">{r.permissions.map((p) => PERMISSIONS.find((x) => x.key === p)?.label ?? p).join(' · ')}</p>
              </li>
            ))}
          </ul>
        </section>
        {editing && manager && (
          <section aria-label="Role editor" className="space-y-2 rounded-md border border-border p-3">
            <Heading size="section">{editing === 'new' ? 'New role' : 'Edit role'}</Heading>
            <Field id="role-name" label="Name"><Input id="role-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field id="role-desc" label="What it is for"><Textarea id="role-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
            <fieldset className="space-y-1"><legend className="font-semibold text-foreground">What it allows</legend>
              {PERMISSIONS.map((p) => (
                <div key={p.key} className="flex items-center gap-2">
                  <Checkbox id={`perm-${p.key}`} checked={picked.includes(p.key)} onCheckedChange={(v) => setPicked(v === true ? [...picked, p.key] : picked.filter((x) => x !== p.key))} />
                  <Label htmlFor={`perm-${p.key}`}>{p.label}</Label>
                </div>
              ))}
            </fieldset>
            <p className="text-muted-foreground">You can only give permissions you hold yourself.</p>
            <div className="flex gap-1"><Button size="sm" disabled={!name.trim() || picked.length === 0} onClick={() => void save()}>Save role</Button><Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div>
          </section>
        )}
        <section aria-label="Ask for access" className="space-y-2">
          <Heading size="section">Ask for a role for a while</Heading>
          <div className="grid gap-4 md:grid-cols-3">
            <Field id="ask-role" label="Role">
              <Dropdown id="ask-role" value={askRole} onChange={(v) => setAskRole(v)} options={[{ value: '', label: 'Choose…' }, ...list.filter((r) => r.key !== 'owner').map((r) => ({ value: r.key, label: r.name }))]} /></Field>
            <Field id="ask-days" label="Days (1 to 90)"><Input id="ask-days" type="number" min={1} max={90} value={askDays} onChange={(e) => setAskDays(Number(e.target.value))} /></Field>
            <Field id="ask-why" label="Why you need it"><Input id="ask-why" value={askWhy} onChange={(e) => setAskWhy(e.target.value)} /></Field>
          </div>
          <Button size="sm" disabled={!askRole || !askWhy.trim()} onClick={() => void run(async () => { await askForRole(askRole, askDays, askWhy); setAskWhy(''); }, 'Request sent.')}>Send request</Button>
        </section>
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
