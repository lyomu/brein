'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  EmptyState,
  Icon,
  Input,
  Segmented,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { useCreate } from '@/components/shell/create';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { Picker, type PickOption } from '@/components/work/task-pickers';
import { client, errorMessage, unwrap, type Department, type Location, type Team } from '@/lib/api';
import {
  directoryQueryString,
  EMPLOYMENT_TYPES,
  localTime,
  type DirectoryQuery,
  type Organisation,
  type PeopleAnswer,
  type PersonCard,
  type SkillOption,
} from '@/lib/people';
import { useOnlineCount } from '@/lib/realtime';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';

type FilterKey = 'organisation' | 'department' | 'team' | 'location' | 'skill' | 'type';

/** People → Directory: everyone in the workspace as cards or a table, with filters, grouping and search by skill. */
export function Directory({ initial = {} }: { initial?: DirectoryQuery }) {
  const me = useMe();
  const create = useCreate();
  const router = useRouter();
  const online = useOnlineCount();
  const [query, setQuery] = useState<DirectoryQuery>(initial);
  const [typed, setTyped] = useState(initial.q ?? '');
  const records = can(me, 'people.records');

  // Search waits for a pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setQuery((q) => (q.q === (typed.trim() || undefined) ? q : { ...q, q: typed.trim() || undefined })), 250);
    return () => clearTimeout(t);
  }, [typed]);

  // The choices live in the address bar, so a filtered directory can be shared or bookmarked.
  useEffect(() => {
    const s = directoryQueryString(query);
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
  }, [query]);

  const apiQuery = {
    q: query.q,
    organisationId: query.organisation,
    departmentId: query.department,
    teamId: query.team,
    locationId: query.location,
    skillId: query.skill,
    employmentType: records ? query.type : undefined,
  };
  const key = `people-${JSON.stringify(apiQuery)}`;
  const people = useData<PersonCard[]>(key, () => unwrap(client.GET('/api/v1/people', { params: { query: apiQuery } })), []);
  const orgs = useData<Organisation[]>('organisations', () => unwrap(client.GET('/api/v1/organisations')), []);
  const departments = useData<Department[]>('departments', () => unwrap(client.GET('/api/v1/departments')), []);
  const teams = useData<Team[]>('teams', () => unwrap(client.GET('/api/v1/teams')), []);
  const locations = useData<Location[]>('locations', () => unwrap(client.GET('/api/v1/locations')), []);
  const skills = useData<SkillOption[]>('skills', () => unwrap(client.GET('/api/v1/skills')), []);
  const features = useData('people-features', () => unwrap(client.GET('/api/v1/people/features')), { finder: false });

  const filters: { key: FilterKey; label: string; icon: string; options: PickOption[] }[] = [
    ...((orgs.data?.length ?? 0) > 1 ? [{ key: 'organisation' as const, label: 'Organisation', icon: 'domain', options: (orgs.data ?? []).map((o) => ({ value: o.id, label: o.name })) }] : []),
    { key: 'department', label: 'Department', icon: 'corporate_fare', options: (departments.data ?? []).map((d) => ({ value: d.id, label: d.name })) },
    { key: 'team', label: 'Team', icon: 'groups', options: (teams.data ?? []).map((t) => ({ value: t.id, label: t.name })) },
    { key: 'location', label: 'Location', icon: 'location_on', options: (locations.data ?? []).map((l) => ({ value: l.id, label: l.name })) },
    { key: 'skill', label: 'Skill', icon: 'psychology', options: (skills.data ?? []).filter((s) => s.people > 0).map((s) => ({ value: s.id, label: s.name, hint: String(s.people) })) },
    ...(records ? [{ key: 'type' as const, label: 'Employment', icon: 'badge', options: EMPLOYMENT_TYPES.map((t) => ({ value: t.value, label: t.label })) }] : []),
  ];

  const list = people.data ?? [];
  const groups = useMemo(() => {
    if (!query.group || query.group === 'none') return [{ name: '', people: list }];
    const by = new Map<string, PersonCard[]>();
    for (const p of list) {
      const name = (query.group === 'department' ? p.departmentName : query.group === 'team' ? p.teamName : p.locationName) ?? 'None';
      by.set(name, [...(by.get(name) ?? []), p]);
    }
    return [...by.entries()].sort(([a], [b]) => (a === 'None' ? 1 : b === 'None' ? -1 : a.localeCompare(b))).map(([name, people]) => ({ name, people }));
  }, [list, query.group]);

  const set = (k: FilterKey, v: string | undefined) => setQuery((q) => ({ ...q, [k]: q[k] === v ? undefined : v }));
  const anyFilter = filters.some((f) => query[f.key]) || !!query.q;
  const open = (id: string) => router.push(`/people/${id}`);

  return (
    <PageContainer>
      <PageHeader
        title="Directory"
        description={people.data ? `${list.length} ${list.length === 1 ? 'person' : 'people'} · ${online} online now` : 'Everyone in your workspace.'}
        actions={can(me, 'members.invite') && <Button size="sm" onClick={create.invite}><Icon name="person_add" size={16} /> Invite people</Button>}
      />

      {features.data?.finder && <AskBox />}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input type="search" placeholder="Search names, titles or skills" aria-label="Search people" className="w-64" value={typed} onChange={(e) => setTyped(e.target.value)} />
        {filters.map((f) => {
          const chosen = f.options.find((o) => o.value === query[f.key]);
          return (
            <Picker key={f.key} label={`Filter by ${f.label.toLowerCase()}`} options={f.options} value={query[f.key] ?? null} onChange={(v) => set(f.key, v)}
              triggerClassName={`border border-border ${chosen ? 'bg-primary-subtle text-primary-subtle-foreground' : ''}`}>
              <Icon name={f.icon} size={16} /> {chosen ? chosen.label : f.label}
            </Picker>
          );
        })}
        {anyFilter && (
          <Button size="sm" variant="ghost" onClick={() => { setTyped(''); setQuery((q) => ({ view: q.view, group: q.group })); }}>Clear</Button>
        )}
        <div className="ml-auto flex items-center gap-2">
          <label htmlFor="directory-group" className="text-xs text-muted-foreground">Group</label>
          <select id="directory-group" className="h-8 rounded-md border border-border bg-card px-2 text-sm text-foreground" value={query.group ?? 'none'}
            onChange={(e) => setQuery((q) => ({ ...q, group: e.target.value as DirectoryQuery['group'] }))}>
            <option value="none">None</option>
            <option value="department">Department</option>
            <option value="team">Team</option>
            <option value="location">Location</option>
          </select>
          <Segmented label="View" value={query.view ?? 'cards'} onChange={(v) => setQuery((q) => ({ ...q, view: v }))}
            options={[{ value: 'cards', label: 'Cards' }, { value: 'table', label: 'Table' }]} />
        </div>
      </div>

      {people.error && <p role="alert" className="text-sm text-destructive">{people.error}</p>}
      {people.data && list.length === 0 && <EmptyState icon="group" title="No one matches" description="Try a name, job title or skill, or clear the filters." />}

      {groups.map((g) => (
        <section key={g.name || 'all'} aria-label={g.name || undefined} className="mb-6">
          {g.name && <h2 className="mb-2 text-section font-semibold text-foreground">{g.name} <span className="font-normal text-muted-foreground">{g.people.length}</span></h2>}
          {(query.view ?? 'cards') === 'cards' ? (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label={g.name ? `People in ${g.name}` : 'People'}>
              {g.people.map((p) => (
                <li key={p.membershipId}>
                  <Link href={`/people/${p.membershipId}`} className="flex h-full items-center gap-3 rounded-lg border border-border bg-card p-3 hover:border-primary focus-visible:ring-2 focus-visible:ring-ring">
                    <PersonAvatar membershipId={p.membershipId} name={p.name} photoFileId={p.photoFileId} size="lg" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-foreground">{p.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[p.jobTitle, p.departmentName].filter(Boolean).join(' · ') || p.email}</span>
                      {(p.locationName || p.timeZone) && (
                        <span className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                          <Icon name="location_on" size={14} /> {[p.locationName, localTime(p.timeZone)].filter(Boolean).join(' · ')}
                        </span>
                      )}
                      {p.skills.length > 0 && (
                        <span className="mt-1 block truncate text-xs text-body">{p.skills.slice(0, 3).map((s) => s.name).join(' · ')}</span>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table stack>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Department</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Local time</TableHead>
                    <TableHead>Skills</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {g.people.map((p) => (
                    <TableRow key={p.membershipId} className="cursor-pointer" onClick={() => open(p.membershipId)}>
                      <TableCell>
                        <Link href={`/people/${p.membershipId}`} className="flex items-center gap-2 font-medium text-foreground hover:underline" onClick={(e) => e.stopPropagation()}>
                          <PersonAvatar membershipId={p.membershipId} name={p.name} photoFileId={p.photoFileId} size="sm" />
                          {p.name}
                        </Link>
                      </TableCell>
                      <TableCell>{p.jobTitle ?? '—'}</TableCell>
                      <TableCell>{p.departmentName ?? '—'}</TableCell>
                      <TableCell>{p.teamName ?? '—'}</TableCell>
                      <TableCell>{p.locationName ?? '—'}</TableCell>
                      <TableCell>{localTime(p.timeZone) ?? '—'}</TableCell>
                      <TableCell className="max-w-48 truncate">{p.skills.map((s) => s.name).join(', ') || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      ))}
    </PageContainer>
  );
}

/** "Who knows about…?": the AI suggests people from what the directory shows everyone. Only when switched on. */
function AskBox() {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<PeopleAnswer | null>(null);
  const [busy, setBusy] = useState(false);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    try {
      setAnswer(await unwrap(client.POST('/api/v1/people/ask', { body: { question: question.trim() } })));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="ask-heading" className="mb-4 rounded-lg border border-border bg-card p-4">
      <h2 id="ask-heading" className="mb-2 flex items-center gap-2 text-section font-semibold text-foreground">
        <Icon name="auto_awesome" size={18} className="text-primary" /> Who knows about…
      </h2>
      <form onSubmit={ask} className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor="ask-question" className="sr-only">Your question</label>
        <Textarea id="ask-question" rows={1} maxLength={500} className="min-h-9 flex-1" placeholder="e.g. Kubernetes upgrades, or our pricing in Kenya"
          value={question} onChange={(e) => setQuestion(e.target.value)} />
        <Button type="submit" size="sm" disabled={busy || !question.trim()}>{busy ? 'Looking…' : 'Ask'}</Button>
      </form>
      <p className="mt-1 text-xs text-muted-foreground">Answers come from titles, teams, skills, bios and projects you can see. Check before you rely on them.</p>
      {answer && (
        answer.people.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">Nobody obvious. Try other words, or ask in a channel.</p>
        ) : (
          <ol className="mt-3 space-y-2" aria-label="Suggested people">
            {answer.people.map((p) => (
              <li key={p.membershipId}>
                <Link href={`/people/${p.membershipId}`} className="flex items-start gap-3 rounded-md p-2 hover:bg-secondary">
                  <PersonAvatar membershipId={p.membershipId} name={p.name} photoFileId={p.photoFileId} size="md" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground">{p.name}{p.jobTitle ? <span className="font-normal text-muted-foreground"> · {p.jobTitle}</span> : null}</span>
                    <span className="block text-sm text-body">{p.reason}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )
      )}
    </section>
  );
}
