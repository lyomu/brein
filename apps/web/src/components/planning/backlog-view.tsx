'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  Dropdown,
  EmptyState,
  Field,
  Icon,
  Input,
  List,
  ListRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@company-brain/design-system';

import { useProject } from '@/components/work/project-shell';
import { errorMessage } from '@/lib/api';
import { assignRelease, assignSprint, bulk, classify, connectRepo, createRelease, createSprint, getBacklog, getRepos, markReleased, setSprintStatus, type Backlog, type Repo } from '@/lib/engineering';
import { useData } from '@/lib/use-data';
import { canEdit, taskHref } from '@/lib/work';

const KIND = { task: 'Task', story: 'Story', bug: 'Bug', epic: 'Epic' };
const STATUS = { planned: 'Planned', active: 'Active', completed: 'Completed', released: 'Released' };

/** Project → Backlog: items by kind, sprints, releases and connected repositories. Tick items for a bulk change. */
export function BacklogView() {
  const { project } = useProject();
  const projectId = project.id;
  const editable = canEdit(project.access) && !project.archived;
  const data = useData(`backlog-${projectId}`, () => getBacklog(projectId), { items: [], sprints: [], releases: [] } as Backlog);
  const repos = useData(`repos-${projectId}`, () => getRepos(projectId), [] as Repo[]);
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [repo, setRepo] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const b = data.data && Array.isArray(data.data.items) ? data.data : { items: [], sprints: [], releases: [] };
  const run = async (p: Promise<unknown>) => {
    try {
      await p;
      void data.reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  };
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const active = b.sprints.find((s) => s.status === 'active');

  return (
    <div className="space-y-6">
        {data.error && <p role="alert" className="text-sm text-destructive">{data.error}</p>}
        <Tabs defaultValue="backlog">
          <TabsList>
            <TabsTrigger value="backlog">Backlog</TabsTrigger>
            <TabsTrigger value="sprints">Sprints</TabsTrigger>
            <TabsTrigger value="releases">Releases</TabsTrigger>
            <TabsTrigger value="code">Code</TabsTrigger>
          </TabsList>
          <TabsContent value="backlog">
            {b.items.length === 0 && <EmptyState icon="list" title="Nothing here yet" description="Create tasks in the project, then organise them here." />}
            {picked.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Change selected">
                <span className="text-sm text-muted-foreground">{picked.length} selected</span>
                <Button size="sm" variant="secondary" onClick={() => void run(bulk({ taskIds: picked, priority: 4 }).then(() => setPicked([])))}>Make urgent</Button>
                {active && <Button size="sm" variant="secondary" onClick={() => void run(bulk({ taskIds: picked, sprintId: active.id }).then(() => setPicked([])))}>Add to {active.name}</Button>}
              </div>
            )}
            {b.items.length > 0 && <List>
              {b.items.map((i) => (
                <ListRow
                  key={i.id}
                  leading={editable && <Checkbox aria-label={`Select ${i.key}`} checked={picked.includes(i.id)} onCheckedChange={() => toggle(i.id)} />}
                  title={<Link href={taskHref(i.key)} className="hover:underline">{i.title}</Link>}
                  detail={`${i.key} · ${KIND[i.kind]}${i.severity ? ` (${i.severity})` : ''}${i.epicKey ? ` in ${i.epicKey}` : ''}`}
                  actions={
                    <>
                      <Dropdown aria-label={`Kind of ${i.key}`} disabled={!editable} size="sm" className="w-24" value={i.kind} onChange={(v) => void run(classify(i.id, { kind: v }))} options={Object.entries(KIND).map(([value, label]) => ({ value, label }))} />
                      <Dropdown aria-label={`Sprint of ${i.key}`} disabled={!editable} size="sm" className="w-36" value={i.sprintId ?? ''} onChange={(v) => void run(assignSprint(i.id, v || null))} options={[{ value: '', label: 'No sprint' }, ...b.sprints.filter((s) => s.status !== 'completed' || s.id === i.sprintId).map((s) => ({ value: s.id, label: s.name }))]} />
                      <Dropdown aria-label={`Release of ${i.key}`} disabled={!editable} size="sm" className="w-36" value={i.releaseId ?? ''} onChange={(v) => void run(assignRelease(i.id, v || null))} options={[{ value: '', label: 'No release' }, ...b.releases.map((r) => ({ value: r.id, label: r.name }))]} />
                    </>
                  }
                />
              ))}
            </List>}
          </TabsContent>
          <TabsContent value="sprints">
            {b.sprints.length === 0 ? <p className="text-sm text-muted-foreground">No sprints yet.</p> : <List>
              {b.sprints.map((s) => (
                <ListRow key={s.id} title={s.name} detail={`${s.doneCount} of ${s.taskCount} tasks done`} meta={<Badge variant={s.status === 'active' ? 'success' : 'neutral'}>{STATUS[s.status]}</Badge>} actions={editable && <>{s.status === 'planned' && <Button size="sm" variant="secondary" onClick={() => void run(setSprintStatus(s.id, 'active'))}>Start</Button>}{s.status === 'active' && <Button size="sm" variant="secondary" onClick={() => void run(setSprintStatus(s.id, 'completed'))}>Complete</Button>}</>} />
              ))}
            </List>}
            {editable && <form onSubmit={(e) => { e.preventDefault(); void run(createSprint(projectId, name)); setName(''); }} className="mt-3 flex items-end gap-4">
              <Field id="sprint-name" label="New sprint"><Input id="sprint-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={!name.trim()}>Add sprint</Button>
            </form>}
          </TabsContent>
          <TabsContent value="releases">
            {b.releases.length === 0 ? <p className="text-sm text-muted-foreground">No releases yet.</p> : <List>
              {b.releases.map((r) => (
                <ListRow key={r.id} title={r.name} detail={`${r.doneCount} of ${r.taskCount} tasks done`} meta={<Badge variant={r.status === 'released' ? 'success' : 'neutral'}>{STATUS[r.status]}</Badge>} actions={editable && <>{r.status === 'planned' && <Button size="sm" variant="secondary" onClick={() => void run(markReleased(r.id))}>Mark released</Button>}</>} />
              ))}
            </List>}
            {editable && <form onSubmit={(e) => { e.preventDefault(); void run(createRelease(projectId, name)); setName(''); }} className="mt-3 flex items-end gap-4">
              <Field id="release-name" label="New release"><Input id="release-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={!name.trim()}>Add release</Button>
            </form>}
          </TabsContent>
          <TabsContent value="code">
            {Array.isArray(repos.data) && repos.data.length > 0 ? <List>{repos.data.map((r) => <ListRow key={r.id} leading={<Icon name="code" size={16} className="text-muted-foreground" />} title={r.repo} meta={r.provider === 'github' ? 'GitHub' : 'GitLab'} />)}</List> : <p className="text-sm text-muted-foreground">No repository connected. Pull requests that name a task key show on that task.</p>}
            {secret && <p role="status" className="mt-2 text-sm text-foreground">Webhook secret (shown once): <code>{secret}</code></p>}
            {editable && <form
              onSubmit={(e) => {
                e.preventDefault();
                void connectRepo(projectId, 'github', repo).then((r) => { setSecret(r.secret); setRepo(''); void repos.reload(); }).catch((err) => toast(errorMessage(err)));
              }}
              className="mt-3 flex items-end gap-4"
            >
              <Field id="repo-name" label="Connect a GitHub repository (owner/name)"><Input id="repo-name" value={repo} onChange={(e) => setRepo(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={!repo.trim()}>Connect</Button>
            </form>}
          </TabsContent>
        </Tabs>
    </div>
  );
}
