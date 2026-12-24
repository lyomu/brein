'use client';

import { useState } from 'react';
import {
  Button,
  Dropdown,
  EmptyState,
  Field,
  Input,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { assignRelease, assignSprint, bulk, classify, connectRepo, createRelease, createSprint, getBacklog, getRepos, markReleased, setSprintStatus, type Backlog, type Repo } from '@/lib/engineering';
import { useData } from '@/lib/use-data';

/** Project → Backlog: items by kind, sprints, releases and connected repositories. Tick items for a bulk change. */
export function BacklogPage({ projectId }: { projectId: string }) {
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
    <Page title="Backlog and sprints"
      actions={picked.length > 0 && (
          <div className="flex items-center gap-1" role="group" aria-label="Change selected">
            <span className="text-xs text-muted-foreground">{picked.length} selected</span>
            <Button size="sm" variant="outline" onClick={() => void run(bulk({ taskIds: picked, priority: 4 }).then(() => setPicked([])))}>Make urgent</Button>
            {active && <Button size="sm" variant="outline" onClick={() => void run(bulk({ taskIds: picked, sprintId: active.id }).then(() => setPicked([])))}>Add to {active.name}</Button>}
          </div>
        )}>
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
            <ul className="divide-y divide-border text-sm">
              {b.items.map((i) => (
                <li key={i.id} className="flex items-center gap-2 py-1">
                  <input type="checkbox" aria-label={`Select ${i.key}`} checked={picked.includes(i.id)} onChange={() => toggle(i.id)} />
                  <span className="w-16 text-muted-foreground">{i.key}</span>
                  <span className="min-w-0 flex-1 truncate text-foreground">{i.title}</span>
                  <span className="text-muted-foreground">{i.kind}{i.severity ? ` (${i.severity})` : ''}{i.epicKey ? ` in ${i.epicKey}` : ''}</span>
                  <label className="sr-only" htmlFor={`kind-${i.id}`}>Kind of {i.key}</label>
                  <Dropdown id={`kind-${i.id}`} className="w-auto min-w-40" value={i.kind} onChange={(v) => void run(classify(i.id, { kind: v }))} options={[{ value: 'task', label: 'Task' }, { value: 'story', label: 'Story' }, { value: 'bug', label: 'Bug' }, { value: 'epic', label: 'Epic' }]} />
                  <label className="sr-only" htmlFor={`sprint-${i.id}`}>Sprint of {i.key}</label>
                  <Dropdown id={`sprint-${i.id}`} className="w-auto min-w-40" value={i.sprintId ?? ''} onChange={(v) => void run(assignSprint(i.id, v || null))} options={[{ value: '', label: 'Backlog' }, ...b.sprints.filter((s) => s.status !== 'completed').map((s) => ({ value: s.id, label: s.name }))]} />
                  <label className="sr-only" htmlFor={`rel-${i.id}`}>Release of {i.key}</label>
                  <Dropdown id={`rel-${i.id}`} className="w-auto min-w-40" value={i.releaseId ?? ''} onChange={(v) => void run(assignRelease(i.id, v || null))} options={[{ value: '', label: 'No release' }, ...b.releases.map((r) => ({ value: r.id, label: r.name }))]} />
                </li>
              ))}
            </ul>
          </TabsContent>
          <TabsContent value="sprints">
            <ul className="space-y-2 text-sm">
              {b.sprints.map((s) => (
                <li key={s.id} className="flex items-center gap-2 rounded-md border border-border p-2">
                  <span className="flex-1 text-foreground">{s.name} ({s.status}) {s.doneCount}/{s.taskCount} done</span>
                  {s.status === 'planned' && <Button size="sm" variant="outline" onClick={() => void run(setSprintStatus(s.id, 'active'))}>Start</Button>}
                  {s.status === 'active' && <Button size="sm" variant="outline" onClick={() => void run(setSprintStatus(s.id, 'completed'))}>Complete</Button>}
                </li>
              ))}
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); void run(createSprint(projectId, name)); setName(''); }} className="mt-3 flex items-end gap-4">
              <Field id="sprint-name" label="New sprint"><Input id="sprint-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={!name.trim()}>Add sprint</Button>
            </form>
          </TabsContent>
          <TabsContent value="releases">
            <ul className="space-y-2 text-sm">
              {b.releases.map((r) => (
                <li key={r.id} className="flex items-center gap-2 rounded-md border border-border p-2">
                  <span className="flex-1 text-foreground">{r.name} ({r.status}) {r.doneCount}/{r.taskCount} done</span>
                  {r.status === 'planned' && <Button size="sm" variant="outline" onClick={() => void run(markReleased(r.id))}>Mark released</Button>}
                </li>
              ))}
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); void run(createRelease(projectId, name)); setName(''); }} className="mt-3 flex items-end gap-4">
              <Field id="release-name" label="New release"><Input id="release-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={!name.trim()}>Add release</Button>
            </form>
          </TabsContent>
          <TabsContent value="code">
            <ul className="text-sm">{(Array.isArray(repos.data) ? repos.data : []).map((r) => <li key={r.id} className="text-foreground">{r.provider}: {r.repo}</li>)}</ul>
            {secret && <p role="status" className="mt-2 text-sm text-foreground">Webhook secret (shown once): <code>{secret}</code></p>}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void connectRepo(projectId, 'github', repo).then((r) => { setSecret(r.secret); setRepo(''); void repos.reload(); }).catch((err) => toast(errorMessage(err)));
              }}
              className="mt-3 flex items-end gap-4"
            >
              <Field id="repo-name" label="Connect a GitHub repository (owner/name)"><Input id="repo-name" value={repo} onChange={(e) => setRepo(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={!repo.trim()}>Connect</Button>
            </form>
          </TabsContent>
        </Tabs>
      </Page>
  );
}
