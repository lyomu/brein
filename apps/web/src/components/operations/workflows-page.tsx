'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Badge,
  Button,
  DataList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Icon,
  List,
  ListRow,
  Page,
  StatGroup,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { timeAgo } from '@/components/notifications/notification-bell';
import { ActionMenu, rows, StatusBadge, useAct, useTab } from '@/components/records/parts';
import { WorkflowSettings } from '@/components/workflows/workflow-settings';
import { errorMessage } from '@/lib/api';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { scheduleText, triggerLabel } from '@/lib/workflow-graph';
import {
  cancelRun,
  createWorkflow,
  decideApproval,
  deleteWorkflow,
  listApprovals,
  listRuns,
  listWorkflows,
  runWorkflow,
  updateWorkflow,
  type Workflow,
  type WorkflowApproval,
  type WorkflowRun,
} from '@/lib/workflows';

const TABS = ['workflows', 'approvals', 'runs'] as const;

export const RUN_STATUS: Record<string, { label: string; tone: string }> = {
  succeeded: { label: 'Finished', tone: 'done' }, failed: { label: 'Failed', tone: 'overdue' }, waiting: { label: 'Waiting', tone: 'pending' },
  rejected: { label: 'Rejected', tone: 'rejected' }, skipped: { label: 'Skipped', tone: 'closed' }, cancelled: { label: 'Stopped', tone: 'closed' },
};

export function RunStatus({ status }: { status: string }) {
  const s = RUN_STATUS[status];
  return <StatusBadge status={s?.tone ?? status} label={s?.label ?? status} />;
}

const when = (w: Workflow) => (w.trigger === 'schedule' ? scheduleText(w.schedule) : triggerLabel(w.trigger));

/** Operations → Workflows: what runs automatically, approvals waiting for you, and what ran. */
export function WorkflowsPage({ tab: initial }: { tab?: string } = {}) {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const router = useRouter();
  const [tab, setTab] = useTab(TABS, initial ?? (manager ? 'workflows' : 'approvals'));
  const workflows = useData(manager ? 'workflows' : null, () => listWorkflows(), []);
  const runs = useData(manager ? 'workflow-runs' : null, () => listRuns(), []);
  const approvals = useData('workflow-approvals', () => listApprovals(), []);
  const act = useAct(workflows.reload, runs.reload, approvals.reload);
  const [creating, setCreating] = useState(false);
  const [rejecting, setRejecting] = useState<WorkflowApproval | null>(null);
  const [log, setLog] = useState<WorkflowRun | null>(null);
  const all = rows(workflows.data);
  const waiting = rows(approvals.data).filter((a) => a.status === 'pending');
  const history = rows(runs.data);

  return (
    <Page
      title="Workflows"
      description="Work that happens by itself: when something happens or on a schedule, check, act, ask for approval or wait."
      actions={manager && <Button size="sm" onClick={() => setCreating(true)}><Icon name="add" size={16} /> New workflow</Button>}
    >
      {manager && (
        <StatGroup
          stats={[
            { label: 'Workflows on', value: all.filter((w) => w.enabled).length, sub: `of ${all.length}` },
            { label: 'Waiting for your approval', value: waiting.length },
            { label: 'Runs waiting', value: history.filter((r) => r.status === 'waiting').length },
            { label: 'Failed recently', value: history.filter((r) => r.status === 'failed').length, sub: 'in the last 100 runs' },
          ]}
        />
      )}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="overflow-x-auto">
          {manager && <TabsTrigger value="workflows">Workflows</TabsTrigger>}
          <TabsTrigger value="approvals">Waiting for you{waiting.length > 0 && <Badge className="ml-2">{waiting.length}</Badge>}</TabsTrigger>
          {manager && <TabsTrigger value="runs">Run history</TabsTrigger>}
        </TabsList>

        {manager && (
          <TabsContent value="workflows">
            {workflows.error && <p role="alert" className="text-sm text-destructive">{workflows.error}</p>}
            <DataList
              label="Workflows"
              rows={all}
              rowKey={(w) => w.id}
              search={(w) => `${w.name} ${when(w)}`}
              filters={[{ key: 'state', label: 'State', options: [{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }, { value: 'draft', label: 'Unpublished changes' }], matches: (w, v) => (v === 'draft' ? w.draftVersion != null : w.enabled === (v === 'on')) }]}
              initialSort={{ key: 'name' }}
              columns={[
                { key: 'name', header: 'Workflow', sort: (w) => w.name.toLowerCase(), cell: (w) => <Link href={`/operations/workflows/${w.id}`} className="font-medium text-foreground hover:underline">{w.name}</Link> },
                { key: 'when', header: 'Starts when', sort: (w) => when(w), cell: (w) => <span className="whitespace-normal">{when(w)}</span> },
                { key: 'state', header: 'State', sort: (w) => (w.enabled ? 0 : 1), cell: (w) => (
                  <span className="flex flex-wrap gap-1">
                    {w.publishedVersion == null && w.draftVersion != null ? <StatusBadge status="new" label="Not published" /> : <StatusBadge status={w.enabled ? 'active' : 'closed'} label={w.enabled ? 'On' : 'Off'} />}
                    {w.draftVersion != null && w.publishedVersion != null && <Badge variant="outline">Unpublished changes</Badge>}
                  </span>
                ) },
                { key: 'steps', header: 'Steps', align: 'right', sort: (w) => w.stepCount, cell: (w) => w.stepCount },
                { key: 'last', header: 'Last run', sort: (w) => w.lastRunAt ?? null, cell: (w) => (w.lastRunAt ? <span className="flex items-center gap-2"><RunStatus status={w.lastRunStatus ?? ''} /> <span className="text-xs text-muted-foreground">{timeAgo(w.lastRunAt)}</span></span> : <span className="text-muted-foreground">Never</span>) },
                { key: 'next', header: 'Next run', sort: (w) => w.nextRunAt ?? null, cell: (w) => (w.nextRunAt ? new Date(w.nextRunAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : <span className="text-muted-foreground">-</span>) },
                { key: 'actions', header: 'Actions', className: 'w-px', cell: (w) => (
                  <ActionMenu
                    label={`Actions for ${w.name}`}
                    actions={[
                      { label: 'Edit', icon: 'edit', onSelect: () => router.push(`/operations/workflows/${w.id}`) },
                      { label: w.enabled ? 'Turn off' : 'Turn on', icon: w.enabled ? 'toggle_off' : 'toggle_on', hidden: w.publishedVersion == null && w.draftVersion != null, onSelect: () => void act(() => updateWorkflow(w.id, { enabled: !w.enabled }), w.enabled ? 'Turned off.' : 'Turned on.') },
                      { label: 'Run now', icon: 'play_arrow', hidden: w.publishedVersion == null && w.draftVersion != null, onSelect: () => void act(async () => { const r = await runWorkflow(w.id); toast(`Ran: ${RUN_STATUS[r.status]?.label ?? r.status}.`); }) },
                      { label: 'Delete', icon: 'delete', onSelect: () => { if (window.confirm(`Delete “${w.name}” and its history? This can't be undone.`)) void act(() => deleteWorkflow(w.id), 'Deleted.'); } },
                    ]}
                  />
                ) },
              ]}
              empty={workflows.data && <EmptyState icon="account_tree" title="No workflows yet" description="Make one to send a notification, make a task or ask for approval when something happens, or on a schedule." cta={{ label: 'New workflow', onClick: () => setCreating(true) }} />}
            />
          </TabsContent>
        )}

        <TabsContent value="approvals">
          {approvals.error && <p role="alert" className="text-sm text-destructive">{approvals.error}</p>}
          {approvals.data && waiting.length === 0 && <EmptyState icon="how_to_reg" title="Nothing waiting for you" description="When a workflow needs your approval, it shows here and in your Inbox." />}
          {waiting.length > 0 && (
            <List>
              {waiting.map((a) => (
                <ListRow
                  key={a.id}
                  title={a.title}
                  detail={`${a.ruleName}, ${timeAgo(a.createdAt)}`}
                  actions={
                    <>
                      <Button size="sm" aria-label={`Approve ${a.title}`} onClick={() => void act(() => decideApproval(a.id, true), 'Approved.')}>Approve</Button>
                      <Button size="sm" variant="outline" aria-label={`Reject ${a.title}`} onClick={() => setRejecting(a)}>Reject</Button>
                    </>
                  }
                />
              ))}
            </List>
          )}
        </TabsContent>

        {manager && (
          <TabsContent value="runs">
            <RunHistory runs={history} workflows={all} onShow={setLog} onStop={(r) => void act(() => cancelRun(r.id), 'Stopped.')} />
          </TabsContent>
        )}
      </Tabs>

      {creating && (
        <WorkflowSettings
          title="New workflow"
          submitLabel="Make and add steps"
          onSubmit={async (s) => {
            const made = await createWorkflow({ ...s, graph: { start: null, steps: [] }, draft: true });
            router.push(`/operations/workflows/${made.id}`);
          }}
          onClose={() => setCreating(false)}
        />
      )}
      {rejecting && <RejectDialog approval={rejecting} onClose={() => setRejecting(null)} onDone={() => void Promise.all([approvals.reload(), runs.reload()])} />}
      {log && <RunLog run={log} onClose={() => setLog(null)} />}
    </Page>
  );
}

/** Every run, newest first, with what each step did. */
export function RunHistory({ runs, workflows, onShow, onStop }: { runs: WorkflowRun[]; workflows?: Workflow[]; onShow: (r: WorkflowRun) => void; onStop: (r: WorkflowRun) => void }) {
  return (
    <DataList
      label="Run history"
      rows={runs}
      rowKey={(r) => r.id}
      search={(r) => `${r.ruleName} ${r.log.join(' ')}`}
      searchPlaceholder="Search runs"
      filters={[
        { key: 'status', label: 'Status', options: Object.entries(RUN_STATUS).map(([value, s]) => ({ value, label: s.label })), matches: (r, v) => r.status === v },
        ...(workflows && workflows.length > 1 ? [{ key: 'wf', label: 'Workflow', options: workflows.map((w) => ({ value: w.id, label: w.name })), matches: (r: WorkflowRun, v: string) => r.ruleId === v }] : []),
      ]}
      columns={[
        { key: 'started', header: 'Started', sort: (r) => r.startedAt, cell: (r) => new Date(r.startedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) },
        { key: 'workflow', header: 'Workflow', sort: (r) => r.ruleName, cell: (r) => <Link href={`/operations/workflows/${r.ruleId}`} className="text-foreground hover:underline">{r.ruleName}</Link> },
        { key: 'version', header: 'Version', cell: (r) => (r.version ? `v${r.version}` : '-') },
        { key: 'status', header: 'Status', sort: (r) => r.status, cell: (r) => <span className="flex flex-col gap-1"><RunStatus status={r.status} />{r.wakeAt && <span className="text-xs text-muted-foreground">until {new Date(r.wakeAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>}</span> },
        { key: 'last', header: 'Last step', cell: (r) => <span className="line-clamp-2 whitespace-normal text-muted-foreground">{r.log[r.log.length - 1] ?? ''}</span> },
        { key: 'actions', header: 'Actions', className: 'w-px', cell: (r) => (
          <span className="flex gap-2">
            <Button size="sm" variant="ghost" aria-label={`Details of the run of ${r.ruleName}`} onClick={() => onShow(r)}>Details</Button>
            {r.status === 'waiting' && <Button size="sm" variant="outline" aria-label={`Stop the run of ${r.ruleName}`} onClick={() => onStop(r)}>Stop</Button>}
          </span>
        ) },
      ]}
      empty={<EmptyState icon="history" title="No runs yet" description="Each time a workflow starts, its steps are recorded here." />}
    />
  );
}

export function RunLog({ run, onClose }: { run: WorkflowRun; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{run.ruleName}</DialogTitle>
          <DialogDescription>Started {new Date(run.startedAt).toLocaleString('en-GB')}{run.version ? `, version ${run.version}` : ''}.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2"><RunStatus status={run.status} />{run.finishedAt && <span className="text-xs text-muted-foreground">ended {timeAgo(run.finishedAt)}</span>}</div>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-body">{run.log.map((l, i) => <li key={i}>{l}</li>)}</ol>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RejectDialog({ approval, onClose, onDone }: { approval: WorkflowApproval; onClose: () => void; onDone: () => void }) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  async function reject(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await decideApproval(approval.id, false, comment.trim() || undefined);
      toast('Rejected.');
      onDone();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={reject} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Reject “{approval.title}”</DialogTitle>
            <DialogDescription>The workflow goes the way set for a rejection, or stops.</DialogDescription>
          </DialogHeader>
          <Field id="reject-why" label={<>Why <span className="font-normal text-muted-foreground">(optional)</span></>}><Textarea id="reject-why" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="danger" disabled={busy}>Reject</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
