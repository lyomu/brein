'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@company-brain/design-system';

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
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Backlog and sprints</h1>
        {picked.length > 0 && (
          <div className="ml-auto flex items-center gap-1" role="group" aria-label="Change selected">
            <span className="text-xs text-muted-foreground">{picked.length} selected</span>
            <Button size="sm" variant="outline" onClick={() => void run(bulk({ taskIds: picked, priority: 4 }).then(() => setPicked([])))}>Make urgent</Button>
            {active && <Button size="sm" variant="outline" onClick={() => void run(bulk({ taskIds: picked, sprintId: active.id }).then(() => setPicked([])))}>Add to {active.name}</Button>}
          </div>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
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
            <ul className="divide-y divide-border text-xs">
              {b.items.map((i) => (
                <li key={i.id} className="flex items-center gap-2 py-1">
                  <input type="checkbox" aria-label={`Select ${i.key}`} checked={picked.includes(i.id)} onChange={() => toggle(i.id)} />
                  <span className="w-16 text-muted-foreground">{i.key}</span>
                  <span className="min-w-0 flex-1 truncate text-foreground">{i.title}</span>
                  <span className="text-muted-foreground">{i.kind}{i.severity ? ` (${i.severity})` : ''}{i.epicKey ? ` in ${i.epicKey}` : ''}</span>
                  <label className="sr-only" htmlFor={`kind-${i.id}`}>Kind of {i.key}</label>
                  <select id={`kind-${i.id}`} className="rounded border border-border bg-background px-1" value={i.kind} onChange={(e) => void run(classify(i.id, { kind: e.target.value }))}>
                    {['task', 'story', 'bug', 'epic'].map((k) => <option key={k}>{k}</option>)}
                  </select>
                  <label className="sr-only" htmlFor={`sprint-${i.id}`}>Sprint of {i.key}</label>
                  <select id={`sprint-${i.id}`} className="rounded border border-border bg-background px-1" value={i.sprintId ?? ''} onChange={(e) => void run(assignSprint(i.id, e.target.value || null))}>
                    <option value="">Backlog</option>
                    {b.sprints.filter((s) => s.status !== 'completed').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <label className="sr-only" htmlFor={`rel-${i.id}`}>Release of {i.key}</label>
                  <select id={`rel-${i.id}`} className="rounded border border-border bg-background px-1" value={i.releaseId ?? ''} onChange={(e) => void run(assignRelease(i.id, e.target.value || null))}>
                    <option value="">No release</option>
                    {b.releases.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          </TabsContent>
          <TabsContent value="sprints">
            <ul className="space-y-2 text-xs">
              {b.sprints.map((s) => (
                <li key={s.id} className="flex items-center gap-2 rounded-md border border-border p-2">
                  <span className="flex-1 text-foreground">{s.name} ({s.status}) {s.doneCount}/{s.taskCount} done</span>
                  {s.status === 'planned' && <Button size="sm" variant="outline" onClick={() => void run(setSprintStatus(s.id, 'active'))}>Start</Button>}
                  {s.status === 'active' && <Button size="sm" variant="outline" onClick={() => void run(setSprintStatus(s.id, 'completed'))}>Complete</Button>}
                </li>
              ))}
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); void run(createSprint(projectId, name)); setName(''); }} className="mt-3 flex items-end gap-2">
              <div className="space-y-1"><Label htmlFor="sprint-name">New sprint</Label><Input id="sprint-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
              <Button type="submit" size="sm" disabled={!name.trim()}>Add sprint</Button>
            </form>
          </TabsContent>
          <TabsContent value="releases">
            <ul className="space-y-2 text-xs">
              {b.releases.map((r) => (
                <li key={r.id} className="flex items-center gap-2 rounded-md border border-border p-2">
                  <span className="flex-1 text-foreground">{r.name} ({r.status}) {r.doneCount}/{r.taskCount} done</span>
                  {r.status === 'planned' && <Button size="sm" variant="outline" onClick={() => void run(markReleased(r.id))}>Mark released</Button>}
                </li>
              ))}
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); void run(createRelease(projectId, name)); setName(''); }} className="mt-3 flex items-end gap-2">
              <div className="space-y-1"><Label htmlFor="release-name">New release</Label><Input id="release-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
              <Button type="submit" size="sm" disabled={!name.trim()}>Add release</Button>
            </form>
          </TabsContent>
          <TabsContent value="code">
            <ul className="text-xs">{(Array.isArray(repos.data) ? repos.data : []).map((r) => <li key={r.id} className="text-foreground">{r.provider}: {r.repo}</li>)}</ul>
            {secret && <p role="status" className="mt-2 text-xs text-foreground">Webhook secret (shown once): <code>{secret}</code></p>}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void connectRepo(projectId, 'github', repo).then((r) => { setSecret(r.secret); setRepo(''); void repos.reload(); }).catch((err) => toast(errorMessage(err)));
              }}
              className="mt-3 flex items-end gap-2"
            >
              <div className="space-y-1"><Label htmlFor="repo-name">Connect a GitHub repository (owner/name)</Label><Input id="repo-name" value={repo} onChange={(e) => setRepo(e.target.value)} /></div>
              <Button type="submit" size="sm" disabled={!repo.trim()}>Connect</Button>
            </form>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
