'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  Card,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@company-brain/design-system';

import { Field, FormError } from '@/components/auth/auth-card';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, errorMessage, unwrap, type Department } from '@/lib/api';
import { sampleDepartments, sampleMembers, sampleTeams } from '@/lib/sample-data';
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
          className="space-y-4"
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

/** Departments (nested) and the teams inside them. */
export function TeamsPage() {
  const me = useMe();
  const mayManage = can(me, 'org.manage');
  const departments = useData('departments', () => unwrap(client.GET('/api/v1/departments')), sampleDepartments);
  const teams = useData('teams', () => unwrap(client.GET('/api/v1/teams')), sampleTeams);
  const members = useData(
    can(me, 'members.view') ? 'members' : null,
    () => unwrap(client.GET('/api/v1/members')),
    sampleMembers,
  );
  const [creating, setCreating] = useState<Creating>(null);
  const highlighted = useLinkedItem(Boolean(departments.data && teams.data));

  const byId = new Map((members.data ?? []).map((m) => [m.membershipId, m]));
  const depts = departments.data ?? [];
  const reload = () => {
    void departments.reload();
    void teams.reload();
  };

  function renderDepartment(d: Department, depth: number): React.ReactNode {
    const children = depts.filter((c) => c.parentId === d.id);
    const deptTeams = (teams.data ?? []).filter((t) => t.departmentId === d.id);
    return (
      <li key={d.id} className="space-y-2" style={{ marginLeft: depth * 20 }}>
        <div
          id={`department-${d.id}`}
          className={cn(
            'flex scroll-mt-24 items-center gap-2 rounded-md',
            highlighted === `department-${d.id}` && 'ring-2 ring-ring ring-offset-4 ring-offset-background',
          )}
        >
          <Icon name="corporate_fare" size={18} className="text-muted-foreground" />
          <h3 className="flex-1 text-sm font-semibold text-foreground">{d.name}</h3>
          {mayManage && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setCreating({ kind: 'team', parentId: d.id })}>
                <Icon name="add" size={16} /> Team
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setCreating({ kind: 'department', parentId: d.id })}>
                <Icon name="add" size={16} /> Sub-department
              </Button>
            </>
          )}
        </div>
        {deptTeams.length > 0 && (
          <ul className="ml-6 space-y-1">
            {deptTeams.map((t) => (
              <li
                key={t.id}
                id={`team-${t.id}`}
                className={cn(
                  'flex scroll-mt-24 items-center gap-3 rounded-md border border-border bg-card px-3 py-2',
                  highlighted === `team-${t.id}` && 'ring-2 ring-ring',
                )}
              >
                <Icon name="groups" size={18} className="text-muted-foreground" />
                <span className="flex-1 text-sm text-foreground">{t.name}</span>
                <span className="flex -space-x-1.5">
                  {t.memberIds.slice(0, 5).map((id) => {
                    const m = byId.get(id);
                    return m ? <PersonAvatar key={id} membershipId={id} name={m.name} size="sm" /> : null;
                  })}
                </span>
                <span className="text-xs text-muted-foreground">{t.memberIds.length} people</span>
              </li>
            ))}
          </ul>
        )}
        {children.length > 0 && <ul className="space-y-3">{children.map((c) => renderDepartment(c, depth + 1))}</ul>}
      </li>
    );
  }

  const roots = depts.filter((d) => !d.parentId);

  return (
    <PageContainer>
      <PageHeader
        title="Teams"
        description="Departments and the teams inside them. Roles given on a department apply to everything inside it."
        actions={
          mayManage && (
            <>
              <Button variant="secondary" onClick={() => setCreating({ kind: 'department' })}>
                New department
              </Button>
              <Button onClick={() => setCreating({ kind: 'team' })} disabled={depts.length === 0}>
                New team
              </Button>
            </>
          )
        }
      />
      {(departments.error || teams.error) && (
        <p role="alert" className="text-sm text-destructive">
          {departments.error ?? teams.error}
        </p>
      )}
      {departments.data && roots.length === 0 ? (
        <EmptyState
          icon="corporate_fare"
          title="No departments yet"
          description={mayManage ? 'Start with a department, then add teams inside it.' : 'An admin hasn’t set up departments yet.'}
        />
      ) : (
        <Card padding="lg">
          <ul className="space-y-5">{roots.map((d) => renderDepartment(d, 0))}</ul>
        </Card>
      )}
      <CreateDialog creating={creating} departments={depts} onClose={() => setCreating(null)} onCreated={reload} />
    </PageContainer>
  );
}

/** The team or department named in the address (#team-…, #department-…), scrolled into view once loaded. */
function useLinkedItem(loaded: boolean) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    if (!loaded) return;
    const hash = decodeURIComponent(window.location.hash.slice(1));
    if (!hash) return;
    setId(hash);
    document.getElementById(hash)?.scrollIntoView({ block: 'center' });
  }, [loaded]);
  return id;
}
