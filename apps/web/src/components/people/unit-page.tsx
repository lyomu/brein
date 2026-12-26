'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, EmptyState, Icon, toast } from '@company-brain/design-system';

import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, errorMessage, unwrap, type Department, type Team } from '@/lib/api';
import type { DepartmentDetail, Organisation, PersonCard, PersonRef, TeamDetail } from '@/lib/people';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';
import { deleteUnit, EditUnitDialog, type Editing } from './teams';

type Project = DepartmentDetail['projects'][number];

function People({ people, title, onRemove }: { people: PersonRef[]; title: string; onRemove?: (p: PersonRef) => void }) {
  return (
    <section aria-labelledby="unit-people" className="rounded-lg border border-border bg-card p-4">
      <h2 id="unit-people" className="mb-2 text-section font-semibold text-foreground">{title} <span className="font-normal text-muted-foreground">{people.length}</span></h2>
      {people.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody yet.</p>
      ) : (
        <ul className="grid gap-1 sm:grid-cols-2">
          {people.map((p) => (
            <li key={p.membershipId} className="flex items-center gap-1">
              <Link href={`/people/${p.membershipId}`} className="flex min-w-0 flex-1 items-center gap-2 rounded-md p-2 hover:bg-secondary">
                <PersonAvatar membershipId={p.membershipId} name={p.name} photoFileId={p.photoFileId} size="md" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">{p.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{p.jobTitle ?? ''}</span>
                </span>
              </Link>
              {onRemove && (
                <Button variant="ghost" size="icon-sm" aria-label={`Remove ${p.name} from the team`} onClick={() => onRemove(p)}>
                  <Icon name="person_remove" size={16} />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Projects({ projects }: { projects: Project[] }) {
  return (
    <section aria-labelledby="unit-projects" className="rounded-lg border border-border bg-card p-4">
      <h2 id="unit-projects" className="mb-2 text-section font-semibold text-foreground">Projects</h2>
      {projects.length === 0 ? (
        <p className="text-sm text-muted-foreground">No projects you can see.</p>
      ) : (
        <ul className="divide-y divide-border">
          {projects.map((p) => (
            <li key={p.id} className="flex items-center gap-2 py-2">
              <Icon name={p.icon ?? 'deployed_code'} size={18} className="text-muted-foreground" />
              <Link href={`/work/projects/${p.id}`} className="min-w-0 flex-1 truncate text-sm text-foreground hover:underline">{p.name}</Link>
              <span className="text-xs text-muted-foreground">{p.key}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Leader({ person, role }: { person: PersonRef | null | undefined; role: string }) {
  if (!person) return <p className="text-sm text-muted-foreground">No {role.toLowerCase()} yet.</p>;
  return (
    <Link href={`/people/${person.membershipId}`} className="inline-flex items-center gap-2 rounded-md p-1 hover:bg-secondary">
      <PersonAvatar membershipId={person.membershipId} name={person.name} photoFileId={person.photoFileId} size="lg" />
      <span>
        <span className="block text-sm font-semibold text-foreground">{person.name}</span>
        <span className="block text-xs text-muted-foreground">{role}{person.jobTitle ? ` · ${person.jobTitle}` : ''}</span>
      </span>
    </Link>
  );
}

function useEditing(canManage: boolean) {
  const departments = useData<Department[]>(canManage ? 'departments' : null, () => unwrap(client.GET('/api/v1/departments')), []);
  const orgs = useData<Organisation[]>(canManage ? 'organisations' : null, () => unwrap(client.GET('/api/v1/organisations')), []);
  const people = useData<PersonCard[]>(canManage ? 'people-all' : null, () => unwrap(client.GET('/api/v1/people')), []);
  return { departments: departments.data ?? [], organisations: orgs.data ?? [], people: people.data ?? [] };
}

/** A department: its head, people, sub-departments, teams and projects. */
export function DepartmentPage({ id }: { id: string }) {
  const router = useRouter();
  const detail = useData<DepartmentDetail | null>(`department-${id}`, () => unwrap(client.GET('/api/v1/departments/{id}', { params: { path: { id } } })), null);
  const d = detail.data;
  const lists = useEditing(!!d?.canManage);
  const [editing, setEditing] = useState<Editing>(null);

  if (detail.error && !d) return <PageContainer><EmptyState icon="corporate_fare" title="We couldn’t open this department" description={detail.error} /></PageContainer>;
  if (!d) return <PageContainer><p className="text-sm text-muted-foreground">Loading…</p></PageContainer>;

  const asDepartment: Department = { id: d.id, name: d.name, organisationId: d.organisationId, parentId: d.parentId, headId: d.head?.membershipId ?? null, members: d.people.length };

  return (
    <PageContainer>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted-foreground">
        <Link href="/people/teams" className="hover:underline">Teams &amp; departments</Link>
        {d.parentId && <><span aria-hidden> / </span><Link href={`/people/departments/${d.parentId}`} className="hover:underline">{d.parentName}</Link></>}
      </nav>
      <PageHeader
        title={d.name}
        description={`${d.organisationName} · ${d.people.length} ${d.people.length === 1 ? 'person' : 'people'}`}
        actions={d.canManage && (
          <>
            <Button size="sm" variant="secondary" onClick={() => setEditing({ kind: 'department', department: asDepartment })}><Icon name="edit" size={16} /> Edit</Button>
            <Button size="sm" variant="ghost" onClick={async () => { if (await deleteUnit('department', d.id, d.name)) router.push('/people/teams'); }}>Delete</Button>
          </>
        )}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <People people={d.people} title="People" />
          <Projects projects={d.projects} />
        </div>
        <aside className="space-y-6">
          <section aria-labelledby="unit-head" className="rounded-lg border border-border bg-card p-4">
            <h2 id="unit-head" className="mb-2 text-section font-semibold text-foreground">Head</h2>
            <Leader person={d.head} role="Head" />
          </section>
          {(d.departments.length > 0 || d.teams.length > 0) && (
            <section aria-labelledby="unit-inside" className="rounded-lg border border-border bg-card p-4">
              <h2 id="unit-inside" className="mb-2 text-section font-semibold text-foreground">Inside</h2>
              <ul className="space-y-1 text-sm">
                {d.departments.map((s) => (
                  <li key={s.id} className="flex items-center gap-2">
                    <Icon name="corporate_fare" size={16} className="text-muted-foreground" />
                    <Link className="flex-1 text-primary hover:underline" href={`/people/departments/${s.id}`}>{s.name}</Link>
                    <span className="text-xs text-muted-foreground">{s.people}</span>
                  </li>
                ))}
                {d.teams.map((t) => (
                  <li key={t.id} className="flex items-center gap-2">
                    <Icon name="groups" size={16} className="text-muted-foreground" />
                    <Link className="flex-1 text-primary hover:underline" href={`/people/teams/${t.id}`}>{t.name}</Link>
                    <span className="text-xs text-muted-foreground">{t.people}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
      <EditUnitDialog editing={editing} {...lists} onClose={() => setEditing(null)} onSaved={() => void detail.reload()} />
    </PageContainer>
  );
}

/** A team: its lead, members and the projects shared with it. */
export function TeamPage({ id }: { id: string }) {
  const router = useRouter();
  const detail = useData<TeamDetail | null>(`team-${id}`, () => unwrap(client.GET('/api/v1/teams/{id}', { params: { path: { id } } })), null);
  const t = detail.data;
  const lists = useEditing(!!t?.canManage);
  const [editing, setEditing] = useState<Editing>(null);

  if (detail.error && !t) return <PageContainer><EmptyState icon="groups" title="We couldn’t open this team" description={detail.error} /></PageContainer>;
  if (!t) return <PageContainer><p className="text-sm text-muted-foreground">Loading…</p></PageContainer>;

  const asTeam: Team = { id: t.id, name: t.name, departmentId: t.departmentId, leadId: t.lead?.membershipId ?? null, memberIds: t.people.map((p) => p.membershipId) };

  async function removeMember(p: PersonRef) {
    if (!window.confirm(`Remove ${p.name} from ${t!.name}?`)) return;
    try {
      await unwrap(client.DELETE('/api/v1/teams/{teamId}/members/{membershipId}', { params: { path: { teamId: t!.id, membershipId: p.membershipId } } }));
      toast.success(`${p.name} left ${t!.name}`);
      void detail.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <PageContainer>
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-muted-foreground">
        <Link href="/people/teams" className="hover:underline">Teams &amp; departments</Link>
        <span aria-hidden> / </span>
        <Link href={`/people/departments/${t.departmentId}`} className="hover:underline">{t.departmentName}</Link>
      </nav>
      <PageHeader
        title={t.name}
        description={`Team in ${t.departmentName} · ${t.people.length} ${t.people.length === 1 ? 'member' : 'members'}`}
        actions={t.canManage && (
          <>
            <Button size="sm" variant="secondary" onClick={() => setEditing({ kind: 'team', team: asTeam })}><Icon name="edit" size={16} /> Edit</Button>
            <Button size="sm" variant="ghost" onClick={async () => { if (await deleteUnit('team', t.id, t.name)) router.push('/people/teams'); }}>Delete</Button>
          </>
        )}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <People people={t.people} title="Members" onRemove={t.canManage ? (p) => void removeMember(p) : undefined} />
          <Projects projects={t.projects} />
        </div>
        <aside>
          <section aria-labelledby="unit-lead" className="rounded-lg border border-border bg-card p-4">
            <h2 id="unit-lead" className="mb-2 text-section font-semibold text-foreground">Lead</h2>
            <Leader person={t.lead} role="Lead" />
          </section>
        </aside>
      </div>
      <EditUnitDialog editing={editing} {...lists} onClose={() => setEditing(null)} onSaved={() => void detail.reload()} />
    </PageContainer>
  );
}
