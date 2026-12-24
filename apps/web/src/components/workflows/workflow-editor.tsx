'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Icon, Input, Page, Section, Tabs, TabsContent, TabsList, TabsTrigger, toast,
} from '@company-brain/design-system';

import { RunHistory, RunLog } from '@/components/operations/workflows-page';
import { ActionMenu, usePeople } from '@/components/records/parts';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { listAgents } from '@/lib/agents';
import { errorMessage } from '@/lib/api';
import { listProjects } from '@/lib/work';
import { addStep, exitsOf, laidOut, removeStep, scheduleText, triggerLabel, updateStep } from '@/lib/workflow-graph';
import {
  cancelRun, discardDraft, getCatalog, getGraph, getWorkflow, listRuns, listVersions, publishWorkflow, restoreVersion, runWorkflow, saveDraft, updateWorkflow, webhookUrl,
  type Graph, type GraphView, type Problem, type StepType, type Workflow, type WorkflowRun,
} from '@/lib/workflows';

import { GraphCanvas } from './graph-canvas';
import { AddMenu, GraphList } from './graph-list';
import { StepForm, type StepChoices } from './step-form';
import { WorkflowSettings } from './workflow-settings';

const SAVE_AFTER_MS = 800;
const CRUMB = <Link href="/operations/workflows" className="hover:underline">Workflows</Link>;
const NO_CATALOG = { triggers: [], actions: [] };

/**
 * One workflow: its steps on a canvas or as a list, the selected step's settings, versions and runs.
 * Every change is kept in a draft; nothing changes for running workflows until it is published.
 */
export function WorkflowEditor({ id }: { id: string }) {
  const me = useMe();
  if (!can(me, 'org.manage')) {
    return <Page title="Workflow" breadcrumb={CRUMB}><EmptyState icon="lock" title="Only people who manage the organisation can change workflows" description="Approvals waiting for you are on the Workflows page and in your Inbox." /></Page>;
  }
  return <Editor id={id} />;
}

function Editor({ id }: { id: string }) {
  const rule = useData(`workflow:${id}`, () => getWorkflow(id), null);
  const view = useData(`workflow-graph:${id}`, () => getGraph(id), null);
  const catalog = useData('workflow-catalog', getCatalog, NO_CATALOG);
  const runs = useData(`workflow-runs:${id}`, () => listRuns(id), []);
  const people = usePeople();
  const projects = useData('projects', () => listProjects(), []);
  const agents = useData('agents', listAgents, []);

  const [graph, setGraph] = useState<Graph | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [status, setStatus] = useState<GraphView['status'] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState<'idle' | 'waiting' | 'saving' | 'saved' | 'failed'>('idle');
  const [dialog, setDialog] = useState<null | 'settings' | 'versions'>(null);
  const [log, setLog] = useState<WorkflowRun | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Graph | null>(null);

  // Take the server's graph whenever it is (re)loaded and nothing is waiting to be saved.
  useEffect(() => {
    if (view.data && !pending.current) {
      setGraph(laidOut(view.data.graph));
      setProblems(view.data.problems);
      setStatus(view.data.status);
    }
  }, [view.data]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const w = rule.data;
  const hasDraft = status === 'draft';
  const names = useMemo(() => Object.fromEntries(people.all.map((p) => [p.membershipId, p.name])), [people.all]);
  const trigger = (catalog.data ?? NO_CATALOG).triggers.find((t) => t.id === w?.trigger);
  const choices: StepChoices = {
    people: people.options,
    projects: (projects.data ?? []).map((p) => ({ value: p.id, label: p.name })),
    agents: (agents.data ?? []).map((a) => ({ value: a.id, label: a.name })),
    fields: trigger?.fields ?? [],
    actions: (catalog.data ?? NO_CATALOG).actions,
    names,
  };

  async function save(g: Graph) {
    setSaving('saving');
    try {
      const v: GraphView = await saveDraft(id, g);
      if (pending.current === g) {
        pending.current = null;
        setProblems(v.problems);
      }
      setStatus(v.status);
      setSaving('saved');
      void rule.reload();
    } catch (err) {
      setSaving('failed');
      toast.error(errorMessage(err));
    }
  }

  function change(g: Graph) {
    setGraph(g);
    pending.current = g;
    setSaving('waiting');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(g), SAVE_AFTER_MS);
  }

  async function flush() {
    if (timer.current) clearTimeout(timer.current);
    if (pending.current) await save(pending.current);
  }

  async function act(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await flush();
      await work();
      toast(done);
      await Promise.all([rule.reload(), view.reload(), runs.reload()]);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function add(type: StepType, after?: { id: string; exit: 'next' | 'yes' | 'no' | 'rejected' }) {
    if (!graph) return;
    const r = addStep(graph, type, after);
    change(r.graph);
    setSelected(r.id);
  }

  function remove(stepId: string) {
    if (!graph) return;
    change(removeStep(graph, stepId));
    if (selected === stepId) setSelected(null);
  }

  if (rule.error || view.error) {
    return <Page title="Workflow" breadcrumb={CRUMB}><EmptyState icon="error" title="This workflow could not be opened" description={errorMessage(rule.error ?? view.error)} /></Page>;
  }
  if (!w || !graph) return <Page title="Workflow" breadcrumb={CRUMB}><p className="text-sm text-muted-foreground">Loading…</p></Page>;

  const step = graph.steps.find((s) => s.id === selected) ?? null;
  const url = webhookUrl(w);
  const shapeOk = problems.length === 0 && graph.steps.length > 0;

  return (
    <Page
      title={w.name}
      breadcrumb={CRUMB}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <span>{triggerLabel(w.trigger)}{w.trigger === 'schedule' && w.schedule ? `: ${scheduleText(w.schedule)} (${w.schedule.timeZone})` : ''}</span>
          {w.publishedVersion ? <Badge variant={w.enabled ? 'success' : 'outline'} dot>{w.enabled ? 'On' : 'Off'}, version {w.publishedVersion}</Badge> : <Badge variant="outline">Not published yet</Badge>}
          {hasDraft && <Badge variant="warning">Draft changes</Badge>}
          <SaveState state={saving} />
        </span>
      }
      actions={
        <>
          {hasDraft && w.publishedVersion && <Button variant="ghost" size="sm" disabled={busy} onClick={() => void act(async () => { pending.current = null; await discardDraft(id); }, 'Draft discarded.')}>Discard draft</Button>}
          <Button size="sm" disabled={busy || !hasDraft || !shapeOk} title={!shapeOk ? 'Fix the problems first' : undefined} onClick={() => void act(() => publishWorkflow(id), 'Published. New runs use this version.')}>Publish</Button>
          <ActionMenu
            label="More actions for this workflow"
            actions={[
              { label: 'Settings', icon: 'settings', onSelect: () => setDialog('settings') },
              { label: 'Earlier versions', icon: 'history', onSelect: () => setDialog('versions') },
              { label: w.enabled ? 'Turn off' : 'Turn on', icon: w.enabled ? 'toggle_off' : 'toggle_on', hidden: !w.publishedVersion, onSelect: () => void act(() => updateWorkflow(id, { enabled: !w.enabled }), w.enabled ? 'Turned off.' : 'Turned on.') },
              { label: 'Run now', icon: 'play_arrow', hidden: !w.publishedVersion, onSelect: () => void act(() => runWorkflow(id), 'Started. See its run below.') },
            ]}
          />
        </>
      }
    >
      {url && (
        <Section title="Web address to call" size="card" description="Outside systems start this workflow by sending a POST with JSON to this address. Keep it secret.">
          <div className="flex gap-2"><Input readOnly value={url} aria-label="Web address to call" onFocus={(e) => e.currentTarget.select()} /><Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(url).then(() => toast('Copied.'))}>Copy</Button></div>
        </Section>
      )}

      {problems.length > 0 && graph.steps.length > 0 && (
        <div role="status" className="rounded-md border border-warning bg-warning-subtle px-4 py-3 text-sm text-warning-subtle-foreground">
          <p className="font-medium">Fix these before publishing:</p>
          <ul className="mt-1 list-disc pl-5">{problems.map((p, i) => <li key={i}>{p.stepId ? <button type="button" className="underline" onClick={() => setSelected(p.stepId!)}>{p.message}</button> : p.message}</li>)}</ul>
        </div>
      )}

      <Tabs defaultValue="canvas">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="canvas">Canvas</TabsTrigger>
            <TabsTrigger value="list">List</TabsTrigger>
            <TabsTrigger value="runs">Runs</TabsTrigger>
          </TabsList>
          <AddMenu label={step ? 'Add a step after the selected one' : 'Add a step'} onAdd={(t) => add(t, step ? { id: step.id, exit: (exitsOf(step.type).find((e) => !step[e.key]) ?? exitsOf(step.type)[0]!).key } : undefined)} />
        </div>

        <TabsContent value="canvas" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
            {graph.steps.length ? (
              <GraphCanvas graph={graph} selected={selected} problems={problems} names={names} onSelect={setSelected} onChange={change} onRemove={remove} />
            ) : (
              <EmptyState icon="account_tree" title="No steps yet" description="Add a check, an action, an approval or a wait above. Selected steps get the next one added after them." />
            )}
            <StepPanel graph={graph} step={step} choices={choices} problems={problems} change={change} remove={remove} />
          </div>
        </TabsContent>

        <TabsContent value="list" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <GraphList graph={graph} selected={selected} problems={problems} names={names} onSelect={setSelected} onAdd={add} />
            <StepPanel graph={graph} step={step} choices={choices} problems={problems} change={change} remove={remove} />
          </div>
        </TabsContent>

        <TabsContent value="runs" className="mt-4">
          <RunHistory runs={runs.data ?? []} onShow={setLog} onStop={(r) => void act(() => cancelRun(r.id), 'Run stopped.')} />
        </TabsContent>
      </Tabs>

      {dialog === 'settings' && (
        <WorkflowSettings
          title="Workflow settings"
          submitLabel="Save"
          initial={{ name: w.name, trigger: w.trigger, schedule: w.schedule ?? undefined }}
          onSubmit={async (s) => { await updateWorkflow(id, s); toast('Saved.'); await Promise.all([rule.reload(), view.reload()]); }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'versions' && <Versions workflow={w} onClose={() => setDialog(null)} onRestored={() => { pending.current = null; void Promise.all([rule.reload(), view.reload()]); }} />}
      {log && <RunLog run={log} onClose={() => setLog(null)} />}
    </Page>
  );
}

function StepPanel({ graph, step, choices, problems, change, remove }: { graph: Graph; step: Step | null; choices: StepChoices; problems: Problem[]; change: (g: Graph) => void; remove: (id: string) => void }) {
  return (
    <aside aria-label="Step settings" className="rounded-lg border border-border bg-card p-4 lg:sticky lg:top-4 lg:self-start">
      {step ? (
        <StepForm
          key={step.id}
          graph={graph}
          step={step}
          choices={choices}
          problems={problems.filter((p) => p.stepId === step.id)}
          onChange={(c) => change(updateStep(graph, step.id, c))}
          onRemove={() => remove(step.id)}
          onMakeFirst={() => change({ ...graph, start: step.id })}
        />
      ) : (
        <p className="text-sm text-muted-foreground">Select a step to change it.</p>
      )}
    </aside>
  );
}

type Step = Graph['steps'][number];

function SaveState({ state }: { state: 'idle' | 'waiting' | 'saving' | 'saved' | 'failed' }) {
  if (state === 'idle') return null;
  const text = { waiting: 'Unsaved changes', saving: 'Saving…', saved: 'Draft saved', failed: 'Not saved' }[state];
  return <span aria-live="polite" className={state === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>{text}</span>;
}

function Versions({ workflow, onClose, onRestored }: { workflow: Workflow; onClose: () => void; onRestored: () => void }) {
  const versions = useData(`workflow-versions:${workflow.id}`, () => listVersions(workflow.id), []);
  const [busy, setBusy] = useState<number | null>(null);
  async function restore(v: number) {
    setBusy(v);
    try {
      await restoreVersion(workflow.id, v);
      toast(`Version ${v} copied into the draft. Publish it to use it.`);
      onRestored();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(null);
    }
  }
  const STATUS: Record<string, string> = { draft: 'Draft', published: 'In use', retired: 'Earlier' };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Earlier versions</DialogTitle>
          <DialogDescription>Restoring copies a version into the draft. Runs already going keep the version they started with.</DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-border">
          {(versions.data ?? []).map((v) => (
            <li key={v.version} className="flex items-center gap-3 py-3">
              <span className="text-sm font-medium text-foreground">Version {v.version}</span>
              <Badge variant={v.status === 'published' ? 'success' : 'outline'}>{STATUS[v.status] ?? v.status}</Badge>
              <span className="text-xs text-muted-foreground">{new Date(v.publishedAt ?? v.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
              {v.status !== 'draft' && <Button className="ml-auto" size="sm" variant="outline" disabled={busy != null} onClick={() => void restore(v.version)}>{busy === v.version ? 'Restoring…' : 'Restore'}</Button>}
            </li>
          ))}
          {versions.data?.length === 0 && <li className="py-3 text-sm text-muted-foreground">No versions yet.</li>}
        </ul>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
