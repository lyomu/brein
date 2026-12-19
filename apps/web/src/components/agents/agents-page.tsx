'use client';

import { useState } from 'react';
import { Badge, Button, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  agentRuns, agentStats, createAgent, decideProposal, deleteAgent, listAgents, listProposals, runAgent, updateAgent,
  type Agent, type AgentRun, type AgentSettings, type AgentStats, type Proposal,
} from '@/lib/agents';
import { getCatalogue } from '@/lib/skills';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

const field = 'w-full rounded border border-border bg-background px-2 py-1 text-xs';
const LEVEL: Record<number, string> = { 1: 'Reads and analyses', 2: 'Reads and proposes changes' };
const RUN_TONE: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = { ok: 'success', invalid: 'warning', failed: 'danger', stopped: 'warning', queued: 'neutral', running: 'neutral' };

/** Workforce → Agents and Approvals: who the agents are, what they may use, what they have done, and the changes they propose that wait for a person. */
export function AgentsPage({ initialTab = 'agents' }: { initialTab?: 'agents' | 'approvals' }) {
  const me = useMe();
  const manager = can(me, 'agents.manage');
  const agents = useData('agents', () => listAgents(), []);
  const proposals = useData('agent-proposals', () => listProposals(), []);
  const catalogue = useData('ai-skills', () => getCatalogue(), undefined);
  const [tab, setTab] = useState<'agents' | 'approvals'>(initialTab);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Agent | 'new' | null>(null);

  const list = Array.isArray(agents.data) ? agents.data : [];
  const waiting = (Array.isArray(proposals.data) ? proposals.data : []).filter((p) => p.status === 'pending');
  const chosen = list.find((a) => a.id === selected) ?? list[0] ?? null;
  const tools = Array.isArray(catalogue.data?.tools) ? catalogue.data.tools : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <h1 className="text-sm font-semibold text-foreground">Agents</h1>
        {manager && <Button size="sm" onClick={() => setEditing('new')}>New agent</Button>}
      </header>
      <div role="tablist" aria-label="Agents sections" className="flex gap-1 border-b border-border px-4 py-1">
        <Button role="tab" aria-selected={tab === 'agents'} size="sm" variant={tab === 'agents' ? 'secondary' : 'ghost'} onClick={() => setTab('agents')}>Agents</Button>
        <Button role="tab" aria-selected={tab === 'approvals'} size="sm" variant={tab === 'approvals' ? 'secondary' : 'ghost'} onClick={() => setTab('approvals')}>
          {`Approvals${waiting.length ? ` (${waiting.length})` : ''}`}
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {(agents.error || proposals.error) && <p role="alert" className="mb-2 text-sm text-destructive">{agents.error ?? proposals.error}</p>}
        {tab === 'approvals' ? (
          <Approvals items={Array.isArray(proposals.data) ? proposals.data : []} onChanged={() => void proposals.reload()} />
        ) : editing ? (
          <AgentForm
            agent={editing === 'new' ? null : editing}
            others={list.filter((a) => editing === 'new' || a.id !== editing.id)}
            tools={tools}
            onDone={(saved) => { setEditing(null); if (saved) setSelected(saved); void agents.reload(); }}
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
            <nav aria-label="Agent list">
              {list.length === 0 && <p className="text-xs text-muted-foreground">{manager ? 'No agents yet. Make one with New agent.' : 'No agents have been shared with you yet.'}</p>}
              <ul className="space-y-1">
                {list.map((a) => (
                  <li key={a.id}>
                    <button type="button" aria-current={chosen?.id === a.id} onClick={() => setSelected(a.id)}
                      className={`w-full rounded border px-2 py-1.5 text-left text-xs ${chosen?.id === a.id ? 'border-foreground' : 'border-border'}`}>
                      <span className="block font-semibold text-foreground">{a.name}</span>
                      <span className="block text-muted-foreground">{a.role || 'No role set'}</span>
                      <span className="mt-1 flex gap-1"><Badge variant={a.status === 'active' ? 'success' : 'neutral'}>{a.status}</Badge><Badge variant="outline">{a.shared ? 'Shared' : 'Private'}</Badge></span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            {chosen && <AgentDetail key={chosen.id} agent={chosen} manager={manager} isOwner={chosen.ownerId === me.user.membershipId} onEdit={() => setEditing(chosen)}
              onChanged={() => { void agents.reload(); void proposals.reload(); }} />}
          </div>
        )}
      </div>
    </div>
  );
}

function AgentDetail({ agent, manager, isOwner, onEdit, onChanged }: { agent: Agent; manager: boolean; isOwner: boolean; onEdit: () => void; onChanged: () => void }) {
  const runs = useData(`agent-runs:${agent.id}`, () => agentRuns(agent.id), []);
  const [stats, setStats] = useState<AgentStats | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [latest, setLatest] = useState<AgentRun | null>(null);
  const seesAll = manager || isOwner;

  const run = async () => {
    setBusy(true);
    try {
      setLatest(await runAgent(agent.id, input));
      setInput('');
      void runs.reload();
      onChanged();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const showStats = async () => {
    try { setStats(await agentStats(agent.id)); } catch (e) { toast(errorMessage(e)); }
  };
  const remove = async () => {
    if (!window.confirm(`Delete ${agent.name}? Its run history goes with it.`)) return;
    try { await deleteAgent(agent.id); onChanged(); } catch (e) { toast(errorMessage(e)); }
  };
  const togglePause = async () => {
    try { await updateAgent(agent.id, { status: agent.status === 'active' ? 'paused' : 'active' }); onChanged(); } catch (e) { toast(errorMessage(e)); }
  };

  return (
    <section aria-label={`${agent.name} details`} className="space-y-3">
      <div className="rounded-md border border-border p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">{agent.name}</h2>
            <p className="text-xs text-muted-foreground">{agent.purpose || 'No purpose written.'}</p>
          </div>
          {manager && (
            <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={onEdit}>Edit</Button>
              <Button size="sm" variant="outline" onClick={() => void togglePause()}>{agent.status === 'active' ? 'Pause' : 'Resume'}</Button>
              <Button size="sm" variant="danger" onClick={() => void remove()}>Delete</Button>
            </div>
          )}
        </div>
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
          <div><dt className="inline text-muted-foreground">Owner: </dt><dd className="inline text-foreground">{agent.ownerName}</dd></div>
          <div><dt className="inline text-muted-foreground">Level: </dt><dd className="inline text-foreground">{LEVEL[agent.actionLevel]}</dd></div>
          <div><dt className="inline text-muted-foreground">Tools: </dt><dd className="inline text-foreground">{agent.tools.length ? agent.tools.join(', ') : 'none'}</dd></div>
          <div><dt className="inline text-muted-foreground">Limits: </dt><dd className="inline text-foreground">{agent.maxSteps} steps a run, {agent.dailyRunLimit} runs a day ({agent.runsToday} today)</dd></div>
          <div><dt className="inline text-muted-foreground">Schedule: </dt><dd className="inline text-foreground">{agent.scheduleHours ? `every ${agent.scheduleHours} hours` : 'none'}</dd></div>
          <div><dt className="inline text-muted-foreground">Hands work to: </dt><dd className="inline text-foreground">{agent.delegates.length || 'nobody'}</dd></div>
        </dl>
        <p className="mt-2 text-xs text-muted-foreground">It acts for whoever runs it, or for its owner when it runs on a schedule or from a workflow, and can reach only what that person can. Every change it wants waits for a person to approve.</p>
      </div>

      <div className="space-y-2 rounded-md border border-border p-3">
        <Label htmlFor="agent-input">What should {agent.name} do?</Label>
        <Input id="agent-input" value={input} onChange={(e) => setInput(e.target.value)} />
        <Button size="sm" disabled={busy || !input.trim() || agent.status !== 'active'} onClick={() => void run()}>Run agent</Button>
        {latest && <RunCard run={latest} />}
      </div>

      <div className="space-y-2 rounded-md border border-border p-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">{seesAll ? 'Recent runs' : 'Your recent runs'}</h3>
          {seesAll && <Button size="sm" variant="outline" onClick={() => void showStats()}>How it is doing</Button>}
        </div>
        {stats && (
          <p aria-label="Performance" className="text-xs text-muted-foreground">
            {stats.runs} runs: {stats.succeeded} accepted, {stats.invalid} not accepted, {stats.failed} failed, {stats.stopped} stopped. About {stats.averageModelCalls} model calls a run.
            Proposed {stats.proposals} changes: {stats.approved} approved, {stats.rejected} rejected, {stats.pending} waiting.
          </p>
        )}
        <ul aria-label="Runs" className="space-y-2">
          {(Array.isArray(runs.data) ? runs.data : []).map((r) => <li key={r.id}><RunCard run={r} /></li>)}
        </ul>
        {Array.isArray(runs.data) && runs.data.length === 0 && <p className="text-xs text-muted-foreground">Nothing has run yet.</p>}
      </div>
    </section>
  );
}

function RunCard({ run }: { run: AgentRun }) {
  return (
    <div className="rounded border border-border p-2 text-xs">
      <p className="flex flex-wrap items-center gap-2 text-foreground">
        <Badge variant={RUN_TONE[run.status] ?? 'neutral'}>{run.status}</Badge>
        <span>{run.trigger}{run.depth > 0 ? ` (handed over, level ${run.depth})` : ''} for {run.actingName}</span>
        <span className="text-muted-foreground">{new Date(run.createdAt).toLocaleString()}</span>
      </p>
      <p className="mt-1 text-muted-foreground">Asked: {run.input}</p>
      {run.result && <p className="mt-1 whitespace-pre-wrap text-foreground">{run.result}</p>}
      {run.problem && <p role="status" className="mt-1 text-destructive">{run.problem}</p>}
      {run.steps.length > 0 && (
        <ul aria-label="Steps" className="mt-1 space-y-0.5">
          {run.steps.map((s, i) => <li key={`${s.name}-${i}`} className="text-muted-foreground">{s.kind} {s.name}: {s.ok ? (s.note ?? 'ok') : (s.note ?? 'failed')}</li>)}
        </ul>
      )}
      <p className="mt-1 text-muted-foreground">{run.modelCalls} model call(s){run.proposals ? `, ${run.proposals} change(s) proposed` : ''}.</p>
    </div>
  );
}

function Approvals({ items, onChanged }: { items: Proposal[]; onChanged: () => void }) {
  const [comment, setComment] = useState<Record<string, string>>({});
  const decide = async (p: Proposal, approve: boolean) => {
    try {
      const done = await decideProposal(p.id, approve, comment[p.id]);
      toast(approve ? (done.status === 'approved' ? 'Approved and done.' : `Approved, but it did not go through: ${done.outcome ?? ''}`) : 'Rejected.');
      onChanged();
    } catch (e) {
      toast(errorMessage(e));
    }
  };
  if (items.length === 0) return <p className="text-xs text-muted-foreground">No proposed changes. When an agent wants to change something, it appears here and waits for you.</p>;
  return (
    <ul aria-label="Proposed changes" className="space-y-2">
      {items.map((p) => (
        <li key={p.id} className="rounded-md border border-border p-3 text-xs">
          <p className="flex flex-wrap items-center gap-2 text-foreground"><span className="font-semibold">{p.agentName}</span> proposes: {p.summary}
            <Badge variant={p.status === 'pending' ? 'warning' : p.status === 'approved' ? 'success' : p.status === 'failed' ? 'danger' : 'neutral'}>{p.status}</Badge></p>
          {p.outcome && <p className="mt-1 text-muted-foreground">{p.outcome}</p>}
          {p.decidedByName && <p className="mt-1 text-muted-foreground">Decided by {p.decidedByName}{p.comment ? `: ${p.comment}` : ''}</p>}
          {p.status === 'pending' && p.canDecide && (
            <div className="mt-2 flex flex-wrap items-end gap-2">
              <div className="min-w-48 flex-1"><Label htmlFor={`c-${p.id}`}>Comment (optional)</Label>
                <Input id={`c-${p.id}`} value={comment[p.id] ?? ''} onChange={(e) => setComment({ ...comment, [p.id]: e.target.value })} /></div>
              <Button size="sm" onClick={() => void decide(p, true)} aria-label={`Approve: ${p.summary}`}>Approve</Button>
              <Button size="sm" variant="outline" onClick={() => void decide(p, false)} aria-label={`Reject: ${p.summary}`}>Reject</Button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function AgentForm({ agent, others, tools, onDone }: { agent: Agent | null; others: Agent[]; tools: { name: string; description: string; kind: string }[]; onDone: (savedId: string | null) => void }) {
  const [name, setName] = useState(agent?.name ?? '');
  const [role, setRole] = useState(agent?.role ?? '');
  const [purpose, setPurpose] = useState(agent?.purpose ?? '');
  const [instructions, setInstructions] = useState(agent?.instructions ?? '');
  const [picked, setPicked] = useState<string[]>(agent?.tools ?? []);
  const [level, setLevel] = useState<number>(agent?.actionLevel ?? 1);
  const [shared, setShared] = useState(agent?.shared ?? false);
  const [schedule, setSchedule] = useState(agent?.scheduleHours ? String(agent.scheduleHours) : '');
  const [daily, setDaily] = useState(String(agent?.dailyRunLimit ?? 20));
  const [steps, setSteps] = useState(String(agent?.maxSteps ?? 4));
  const [delegates, setDelegates] = useState<string[]>(agent?.delegates ?? []);
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const save = async () => {
    const body: AgentSettings = {
      name, role, purpose, instructions, tools: picked, actionLevel: level, shared, dailyRunLimit: Number(daily), maxSteps: Number(steps), delegates,
      ...(schedule.trim() ? { scheduleHours: Number(schedule) } : { clearSchedule: true }),
    };
    try {
      const saved = agent ? await updateAgent(agent.id, body) : await createAgent(body);
      toast('Agent saved.');
      onDone(saved.id);
    } catch (e) {
      toast(errorMessage(e));
    }
  };

  return (
    <form aria-label={agent ? `Edit ${agent.name}` : 'New agent'} className="max-w-2xl space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><Label htmlFor="ag-name">Name</Label><Input id="ag-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><Label htmlFor="ag-role">Role</Label><Input id="ag-role" value={role} onChange={(e) => setRole(e.target.value)} /></div>
      </div>
      <div><Label htmlFor="ag-purpose">Purpose</Label><textarea id="ag-purpose" className={field} rows={2} value={purpose} onChange={(e) => setPurpose(e.target.value)} /></div>
      <div><Label htmlFor="ag-instructions">Instructions</Label><textarea id="ag-instructions" className={field} rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} /></div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><Label htmlFor="ag-level">What it may do</Label>
          <select id="ag-level" className={field} value={level} onChange={(e) => setLevel(Number(e.target.value))}>
            <option value={1}>{LEVEL[1]}</option><option value={2}>{LEVEL[2]}</option>
          </select></div>
        <label className="flex items-end gap-2 pb-1 text-xs text-foreground"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />Anyone in the workspace may run it</label>
      </div>
      <fieldset className="space-y-1"><legend className="text-xs font-semibold text-foreground">Tools</legend>
        {tools.map((t) => (
          <label key={t.name} className="flex items-start gap-2 text-xs text-foreground">
            <input type="checkbox" checked={picked.includes(t.name)} onChange={() => setPicked(toggle(picked, t.name))} />
            <span>{t.name} <span className="text-muted-foreground">({t.kind === 'CHANGE' ? 'proposes a change, needs level 2' : t.kind === 'DRAFT' ? 'drafts' : 'reads'}) {t.description}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="grid gap-2 sm:grid-cols-3">
        <div><Label htmlFor="ag-sched">Run every (hours)</Label><Input id="ag-sched" inputMode="numeric" value={schedule} onChange={(e) => setSchedule(e.target.value)} /></div>
        <div><Label htmlFor="ag-daily">Runs a day, at most</Label><Input id="ag-daily" inputMode="numeric" value={daily} onChange={(e) => setDaily(e.target.value)} /></div>
        <div><Label htmlFor="ag-steps">Steps a run, at most</Label><Input id="ag-steps" inputMode="numeric" value={steps} onChange={(e) => setSteps(e.target.value)} /></div>
      </div>
      {others.length > 0 && (
        <fieldset className="space-y-1"><legend className="text-xs font-semibold text-foreground">May hand work to</legend>
          {others.map((o) => (
            <label key={o.id} className="flex items-center gap-2 text-xs text-foreground"><input type="checkbox" checked={delegates.includes(o.id)} onChange={() => setDelegates(toggle(delegates, o.id))} />{o.name}</label>
          ))}
        </fieldset>
      )}
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={!name.trim()}>Save agent</Button><Button type="button" size="sm" variant="outline" onClick={() => onDone(null)}>Cancel</Button></div>
    </form>
  );
}
