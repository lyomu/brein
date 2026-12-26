'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Heading,
  Icon,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, errorMessage, unwrap, type Department, type Team } from '@/lib/api';
import type { Organisation, PersonCard } from '@/lib/people';
import { sampleDepartments, sampleTeams } from '@/lib/sample-data';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';

const NONE = '__none';

type Creating = { kind: 'department' | 'team'; parentId?: string } | null;

function CreateDialog({ creating, departments, onClose, onCreated }: {
  creating: Creating;
  departments: Department[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState('');
  const [parent, setParent] = useState<string>(NONE);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isTeam = creating?.kind === 'team';

  return (
    <Dialog
      open={!!creating}
      onOpenChange={(o) => {
        if (!o) {
          onClose();
          setName('');
          setParent(NONE);
          setError(null);
        }
      }}
    >
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{isTeam ? 'New team' : 'New department'}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            const parentId = creating?.parentId ?? (parent === NONE ? undefined : parent);
            try {
              if (isTeam) {
                if (!parentId) throw new Error('Choose a department.');
                await unwrap(client.POST('/api/v1/teams', { body: { name, departmentId: parentId } }));
              } else await unwrap(client.POST('/api/v1/departments', { body: { name, parentId: parentId ?? null } }));
              toast.success(`${isTeam ? 'Team' : 'Department'} “${name}” created.`);
              onCreated();
              onClose();
              setName('');
              setParent(NONE);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field id="unit-name" label="Name">
            <Input id="unit-name" required maxLength={120} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {!creating?.parentId && (
            <Field id="unit-parent" label={isTeam ? 'Department' : 'Inside department (optional)'}>
              <Select value={parent} onValueChange={setParent} required={isTeam}>
                <SelectTrigger id="unit-parent">
                  <SelectValue placeholder="Choose a department" />
                </SelectTrigger>
                <SelectContent>
                  {!isTeam && <SelectItem value={NONE}>None (top level)</SelectItem>}
                  {departments.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || (isTeam && !creating?.parentId && parent === NONE)}>
              {busy ? 'Creating…' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type Editing =
  | { kind: 'department'; department: Department }
  | { kind: 'team'; team: Team }
  | { kind: 'organisation'; organisation: Organisation | null }
  | null;

/** Edits a department (name, parent, organisation, head), a team (name, department, lead) or an organisation (name). */
export function EditUnitDialog({ editing, departments, organisations, people, onClose, onSaved }: {
  editing: Editing;
  departments: Department[];
  organisations: Organisation[];
  people: PersonCard[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [parent, setParent] = useState(NONE);
  const [org, setOrg] = useState(NONE);
  const [person, setPerson] = useState(NONE);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setError(null);
    if (editing?.kind === 'department') {
      setName(editing.department.name);
      setParent(editing.department.parentId ?? NONE);
      setOrg(editing.department.organisationId);
      setPerson(editing.department.headId ?? NONE);
    } else if (editing?.kind === 'team') {
      setName(editing.team.name);
      setParent(editing.team.departmentId);
      setPerson(editing.team.leadId ?? NONE);
    } else if (editing?.kind === 'organisation') {
      setName(editing.organisation?.name ?? '');
    }
  }, [editing]);

  if (!editing) return null;
  const title = editing.kind === 'department' ? 'Edit department' : editing.kind === 'team' ? 'Edit team' : editing.organisation ? 'Rename organisation' : 'New organisation';
  const selfId = editing.kind === 'department' ? editing.department.id : null;
  // A department can't move under itself or anything below it.
  const below = new Set<string>();
  if (selfId) {
    const walk = (id: string) => { below.add(id); departments.filter((d) => d.parentId === id).forEach((d) => walk(d.id)); };
    walk(selfId);
  }
  const fromSelect = (v: string) => (v === NONE ? null : v);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setError(null);
    try {
      if (editing.kind === 'department') {
        await unwrap(client.PUT('/api/v1/departments/{id}', { params: { path: { id: editing.department.id } },
          body: { name, parentId: fromSelect(parent), organisationId: parent === NONE ? fromSelect(org) : null, headId: fromSelect(person) } }));
      } else if (editing.kind === 'team') {
        await unwrap(client.PUT('/api/v1/teams/{id}', { params: { path: { id: editing.team.id } }, body: { name, departmentId: parent, leadId: fromSelect(person) } }));
      } else if (editing.organisation) {
        await unwrap(client.PUT('/api/v1/organisations/{id}', { params: { path: { id: editing.organisation.id } }, body: { name } }));
      } else {
        await unwrap(client.POST('/api/v1/organisations', { body: { name } }));
      }
      toast.success('Saved');
      onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {editing.kind === 'department' && <DialogDescription>Moving a department moves everything inside it.</DialogDescription>}
        </DialogHeader>
        <form className="space-y-5" onSubmit={save}>
          <Field id="edit-unit-name" label="Name">
            <Input id="edit-unit-name" required maxLength={120} autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {editing.kind === 'department' && (
            <Field id="edit-unit-parent" label="Inside department">
              <Select value={parent} onValueChange={setParent}>
                <SelectTrigger id="edit-unit-parent"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>None (top level)</SelectItem>
                  {departments.filter((d) => !below.has(d.id)).map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          {editing.kind === 'department' && parent === NONE && organisations.length > 1 && (
            <Field id="edit-unit-org" label="Organisation">
              <Select value={org} onValueChange={setOrg}>
                <SelectTrigger id="edit-unit-org"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {organisations.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          {editing.kind === 'team' && (
            <Field id="edit-unit-dept" label="Department">
              <Select value={parent} onValueChange={setParent}>
                <SelectTrigger id="edit-unit-dept"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {departments.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          {(editing.kind === 'department' || editing.kind === 'team') && (
            <Field id="edit-unit-person" label={editing.kind === 'department' ? 'Head' : 'Lead'}>
              <Select value={person} onValueChange={setPerson}>
                <SelectTrigger id="edit-unit-person"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Nobody</SelectItem>
                  {people.map((p) => <SelectItem key={p.membershipId} value={p.membershipId}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          <FormError message={error} />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Deletes a department, team or organisation after asking. The server refuses while something still uses it. */
export async function deleteUnit(kind: 'department' | 'team' | 'organisation', id: string, name: string): Promise<boolean> {
  if (!window.confirm(`Delete ${kind} “${name}”?${kind === 'team' ? ' Its members stay in the workspace; projects shared with the team stop being shared through it.' : ''}`)) return false;
  try {
    if (kind === 'department') await unwrap(client.DELETE('/api/v1/departments/{id}', { params: { path: { id } } }));
    else if (kind === 'team') await unwrap(client.DELETE('/api/v1/teams/{id}', { params: { path: { id } } }));
    else await unwrap(client.DELETE('/api/v1/organisations/{id}', { params: { path: { id } } }));
    toast.success(`Deleted “${name}”`);
    return true;
  } catch (err) {
    toast.error(errorMessage(err));
    return false;
  }
}

function UnitMenu({ label, onEdit, onDelete }: { label: string; onEdit: () => void; onDelete: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${label}`}><Icon name="more_horiz" size={18} /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onSelect={onEdit}><Icon name="edit" size={18} /> Edit</DropdownMenuItem>
        <DropdownMenuItem onSelect={onDelete} className="text-destructive"><Icon name="delete" size={18} /> Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** People → Teams & departments: organisations, departments (nested) and teams, with heads and leads. */
export function TeamsPage() {
  const me = useMe();
  const router = useRouter();
  const mayManage = can(me, 'org.manage');
  const departments = useData('departments', () => unwrap(client.GET('/api/v1/departments')), sampleDepartments);
  const teams = useData('teams', () => unwrap(client.GET('/api/v1/teams')), sampleTeams);
  const orgs = useData<Organisation[]>('organisations', () => unwrap(client.GET('/api/v1/organisations')), []);
  const people = useData<PersonCard[]>(can(me, 'members.view') ? 'people-all' : null, () => unwrap(client.GET('/api/v1/people')), []);
  const [creating, setCreating] = useState<Creating>(null);
  const [editing, setEditing] = useState<Editing>(null);

  // Older links point at #team-… or #department-… on this page; each now has its own page.
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    const m = /^(team|department)-(.+)$/.exec(hash);
    if (m) router.replace(m[1] === 'team' ? `/people/teams/${m[2]}` : `/people/departments/${m[2]}`);
  }, [router]);

  const byId = new Map((people.data ?? []).map((p) => [p.membershipId, p]));
  const depts = departments.data ?? [];
  const organisations = orgs.data ?? [];
  const reload = () => {
    void departments.reload();
    void teams.reload();
    void orgs.reload();
  };
  const remove = async (kind: 'department' | 'team' | 'organisation', id: string, name: string) => {
    if (await deleteUnit(kind, id, name)) reload();
  };

  function leader(id: string | null | undefined, role: string) {
    const p = id ? byId.get(id) : undefined;
    if (!p) return null;
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <PersonAvatar membershipId={p.membershipId} name={p.name} photoFileId={p.photoFileId} size="sm" presence={false} /> {role}: {p.name}
      </span>
    );
  }

  function renderDepartment(d: Department, depth: number): React.ReactNode {
    const children = depts.filter((c) => c.parentId === d.id);
    const deptTeams = (teams.data ?? []).filter((t) => t.departmentId === d.id);
    return (
      <li key={d.id} className="space-y-2" style={{ marginLeft: depth * 20 }}>
        <div className="flex flex-wrap items-center gap-2 rounded-md">
          <Icon name="corporate_fare" size={18} className="text-muted-foreground" />
          <Link href={`/people/departments/${d.id}`} className="text-sm font-semibold text-foreground hover:underline">{d.name}</Link>
          <span className="text-xs text-muted-foreground">{d.members} {d.members === 1 ? 'person' : 'people'}</span>
          {leader(d.headId, 'Head')}
          <span className="flex-1" />
          {mayManage && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setCreating({ kind: 'team', parentId: d.id })}><Icon name="add" size={16} /> Team</Button>
              <Button variant="ghost" size="sm" onClick={() => setCreating({ kind: 'department', parentId: d.id })}><Icon name="add" size={16} /> Sub-department</Button>
              <UnitMenu label={d.name} onEdit={() => setEditing({ kind: 'department', department: d })} onDelete={() => void remove('department', d.id, d.name)} />
            </>
          )}
        </div>
        {deptTeams.length > 0 && (
          <ul className="ml-6 space-y-1">
            {deptTeams.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-card px-3 py-2">
                <Icon name="groups" size={18} className="text-muted-foreground" />
                <Link href={`/people/teams/${t.id}`} className="text-sm text-foreground hover:underline">{t.name}</Link>
                {leader(t.leadId, 'Lead')}
                <span className="flex-1" />
                <span className="flex -space-x-1.5">
                  {t.memberIds.slice(0, 5).map((id) => {
                    const m = byId.get(id);
                    return m ? <PersonAvatar key={id} membershipId={id} name={m.name} photoFileId={m.photoFileId} size="sm" presence={false} /> : null;
                  })}
                </span>
                <span className="text-xs text-muted-foreground">{t.memberIds.length} people</span>
                {mayManage && <UnitMenu label={t.name} onEdit={() => setEditing({ kind: 'team', team: t })} onDelete={() => void remove('team', t.id, t.name)} />}
              </li>
            ))}
          </ul>
        )}
        {children.length > 0 && <ul className="space-y-3">{children.map((c) => renderDepartment(c, depth + 1))}</ul>}
      </li>
    );
  }

  const roots = depts.filter((d) => !d.parentId);
  const sections = organisations.length > 1
    ? organisations.map((o) => ({ org: o, roots: roots.filter((d) => d.organisationId === o.id) }))
    : [{ org: organisations[0] ?? null, roots }];

  return (
    <PageContainer>
      <PageHeader
        title="Teams & departments"
        description="Organisations, the departments inside them and their teams. Roles given on a department apply to everything inside it."
        actions={
          mayManage && (
            <>
              <Button variant="secondary" onClick={() => setEditing({ kind: 'organisation', organisation: null })}>New organisation</Button>
              <Button variant="secondary" onClick={() => setCreating({ kind: 'department' })}>New department</Button>
              <Button onClick={() => setCreating({ kind: 'team' })} disabled={depts.length === 0}>New team</Button>
            </>
          )
        }
      />
      {(departments.error || teams.error) && (
        <p role="alert" className="text-sm text-destructive">{departments.error ?? teams.error}</p>
      )}
      {departments.data && roots.length === 0 && organisations.length <= 1 ? (
        <EmptyState
          icon="corporate_fare"
          title="No departments yet"
          description={mayManage ? 'Start with a department, then add teams inside it.' : 'An admin hasn’t set up departments yet.'}
        />
      ) : (
        <div className="space-y-4">
          {sections.map(({ org, roots: list }) => (
            <Card key={org?.id ?? 'all'} padding="lg">
              {org && organisations.length > 1 && (
                <div className="mb-4 flex items-center gap-2 border-b border-border pb-3">
                  <Icon name="domain" size={20} className="text-muted-foreground" />
                  <Heading size="card" className="flex-1">{org.name}{org.primary && <span className="ml-2 text-xs font-normal text-muted-foreground">Primary</span>}</Heading>
                  <span className="text-xs text-muted-foreground">{org.people} people</span>
                  {mayManage && (
                    org.primary
                      ? <Button variant="ghost" size="sm" onClick={() => setEditing({ kind: 'organisation', organisation: org })}>Rename</Button>
                      : <UnitMenu label={org.name} onEdit={() => setEditing({ kind: 'organisation', organisation: org })} onDelete={() => void remove('organisation', org.id, org.name)} />
                  )}
                </div>
              )}
              {list.length === 0 ? (
                <p className="text-sm text-muted-foreground">No departments in this organisation yet.</p>
              ) : (
                <ul className="space-y-5">{list.map((d) => renderDepartment(d, 0))}</ul>
              )}
            </Card>
          ))}
        </div>
      )}
      <CreateDialog creating={creating} departments={depts} onClose={() => setCreating(null)} onCreated={reload} />
      <EditUnitDialog editing={editing} departments={depts} organisations={organisations} people={people.data ?? []} onClose={() => setEditing(null)} onSaved={reload} />
    </PageContainer>
  );
}
