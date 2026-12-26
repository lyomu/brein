'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Avatar, AvatarFallback, Badge, Button, cn, Dropdown, Icon, Input, toast, Tooltip, TooltipContent, TooltipTrigger } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { getBacklog, getFieldValues, getRepeat, listFields, setFieldValue, setRepeat, type Backlog, type CustomField, type FieldValue } from '@/lib/engineering';
import { getEffort, hours, setSchedule, type TaskEffort } from '@/lib/planning';
import { useData } from '@/lib/use-data';
import {
  confirmFinish,
  dueLabel,
  followTask,
  isOverdue,
  KIND_INFO, statusColor,
  kindOf,
  priorityOf,
  taskFollowers,
  type AssignableAgent,
  type Followers,
  type Milestone,
  type StatusDef,
  type WorkTask,
} from '@/lib/work';
import type { MentionPerson } from '@/lib/work-editor';
import { assigneeOptions, kindOptions, parseAssignee, Picker, priorityOptions, statusOptions } from './task-pickers';

export type PropertyKey = 'status' | 'assignee' | 'priority' | 'labels';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-8 grid-cols-[6rem_minmax(0,1fr)] items-center gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A date or number that reads as text and becomes a box when clicked. Leaving the box saves it; Escape doesn't. */
function Editable({ label, value, shown, type = 'text', editable, tone, onSave }: {
  label: string;
  value: string;
  shown: string;
  type?: 'text' | 'date' | 'number';
  editable: boolean;
  tone?: string;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = tone ?? (value ? 'text-foreground' : 'text-muted-foreground');
  if (!editable) return <span className={cn('px-2 text-sm', text)}>{shown}</span>;
  if (draft === null) {
    return (
      <button type="button" aria-label={`${label}: ${shown}. Change`} onClick={() => setDraft(value)} className={cn('inline-flex min-h-8 max-w-full items-center truncate rounded-md px-2 text-left text-sm hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring', text)}>
        {shown}
      </button>
    );
  }
  return (
    <Input
      aria-label={label}
      type={type}
      min={type === 'number' ? 0 : undefined}
      step={type === 'number' ? 'any' : undefined}
      autoFocus
      className="h-8"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(null);
      }}
      onBlur={() => {
        if (draft !== null && draft !== value) onSave(draft);
        setDraft(null);
      }}
    />
  );
}

const REPEATS = [
  { value: 'none', label: 'Never' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
];

/** The right-hand panel: every property of a task, each changed in place, plus who follows it. */
export function TaskProperties({ task, statuses, milestones, people, agents, meId, labelChoices, editable, open, onOpen, onSave }: {
  task: WorkTask;
  statuses: StatusDef[];
  milestones: Milestone[];
  people: MentionPerson[];
  agents: AssignableAgent[];
  meId: string;
  labelChoices: string[];
  editable: boolean;
  /** Which picker a keyboard shortcut opened. */
  open: PropertyKey | null;
  onOpen: (key: PropertyKey | null) => void;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const effort = useData(`effort-${task.id}`, () => getEffort(task.id), null as TaskEffort | null);
  const fields = useData(`fields-${task.id}`, () => getFieldValues(task.id), [] as FieldValue[]);
  const defs = useData(`field-defs-${task.projectId}`, () => listFields(task.projectId), [] as CustomField[]);
  const repeat = useData(`repeat-${task.id}`, () => getRepeat(task.id).catch(() => null), null as { freq: string; interval: number } | null);
  const backlog = useData(`backlog-${task.projectId}`, () => getBacklog(task.projectId).catch(() => null), null as Backlog | null);
  const followers = useData(`followers-${task.id}`, () => taskFollowers(task.id), { people: [], following: false } as Followers);
  const e = effort.data && Array.isArray(effort.data.entries) ? effort.data : null;
  const sprints = Array.isArray(backlog.data?.sprints) ? backlog.data.sprints.filter((s) => s.status !== 'completed' || s.id === task.sprintId) : [];

  async function run(p: Promise<unknown>, reload: () => Promise<void>) {
    try {
      await p;
      await reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  const status = statuses.find((s) => s.key === task.status);
  const prio = priorityOf(task.priority);
  const kind = kindOf(task.kind);
  const assigneeValue = task.assigneeId ? `${task.assigneeType ?? 'membership'}:${task.assigneeId}` : '';
  const assignees = assigneeOptions(people, agents, meId);
  // Whoever has it now stays in the list, even an agent that isn't shared with you or someone who left.
  if (task.assigneeId && !assignees.some((o) => o.value === assigneeValue)) {
    assignees.splice(1, 0, { value: assigneeValue, label: task.assigneeName ?? 'Someone who left', person: task.assigneeType !== 'agent', icon: task.assigneeType === 'agent' ? 'smart_toy' : undefined });
  }
  const labels = [...new Set([...labelChoices, ...task.labels])].sort((a, b) => a.localeCompare(b)).map((l) => ({ value: l, label: l, icon: 'label', iconClass: 'text-muted-foreground' }));
  const toggleLabel = (l: string) => void onSave({ labels: task.labels.includes(l) ? task.labels.filter((x) => x !== l) : [...task.labels, l] });
  const f = followers.data ?? { people: [], following: false };

  return (
    <div className="space-y-5">
      <div className="space-y-0.5">
        <h2 className="mb-2 text-xs font-semibold text-muted-foreground uppercase">Properties</h2>
        <Row label="Status">
          <Picker
            label={`Status: ${task.statusName}. Change status (S)`}
            disabled={!editable}
            options={statusOptions(statuses.length ? statuses : [{ key: task.status, name: task.statusName, kind: task.statusKind }])}
            value={task.status}
            open={open === 'status'}
            onOpenChange={(o) => onOpen(o ? 'status' : null)}
            onChange={(v) => confirmFinish(task, statuses.find((s) => s.key === v)?.kind ?? 'unstarted') && void onSave({ status: v })}
          >
            <Icon name={KIND_INFO[status?.kind ?? task.statusKind].icon} size={16} className={statusColor(status?.kind ?? task.statusKind, status?.name ?? task.statusName)} />
            <span className="truncate">{task.statusName}</span>
          </Picker>
        </Row>
        <Row label="Priority">
          <Picker label={`Priority: ${prio.label}. Change priority (P)`} disabled={!editable} options={priorityOptions} value={String(task.priority)}
            open={open === 'priority'} onOpenChange={(o) => onOpen(o ? 'priority' : null)} onChange={(v) => void onSave({ priority: Number(v) })}>
            <Icon name={prio.icon} size={16} className={prio.className} />
            <span className="truncate">{prio.label}</span>
          </Picker>
        </Row>
        <Row label="Assignee">
          <Picker label={`Assignee: ${task.assigneeName ?? 'none'}. Change assignee (A)`} disabled={!editable} options={assignees} value={assigneeValue}
            open={open === 'assignee'} onOpenChange={(o) => onOpen(o ? 'assignee' : null)}
            onChange={(v) => {
              const a = parseAssignee(v);
              void onSave(a ?? { clearAssignee: true });
            }}>
            {task.assigneeId ? (
              task.assigneeType === 'agent' ? (
                <><Icon name="smart_toy" size={16} className="text-primary" /><span className="truncate">{task.assigneeName}</span><Badge variant="info">Agent</Badge></>
              ) : (
                <><Avatar size="sm"><AvatarFallback name={task.assigneeName ?? '?'} /></Avatar><span className="truncate">{task.assigneeName}</span></>
              )
            ) : (
              <span className="text-muted-foreground">No assignee</span>
            )}
          </Picker>
        </Row>
        <Row label="Labels">
          <Picker label={`Labels: ${task.labels.join(', ') || 'none'}. Change labels (L)`} disabled={!editable} multi options={labels} value={task.labels}
            open={open === 'labels'} onOpenChange={(o) => onOpen(o ? 'labels' : null)} onChange={toggleLabel}
            onCreate={(text) => void onSave({ labels: [...task.labels, text.slice(0, 40)] })}>
            {task.labels.length ? (
              <span className="flex flex-wrap gap-1 py-1">{task.labels.map((l) => <Badge key={l} variant="outline">{l}</Badge>)}</span>
            ) : (
              <span className="text-muted-foreground">Add labels</span>
            )}
          </Picker>
        </Row>
        <Row label="Type">
          <Picker label={`Type: ${kind.label}. Change type`} disabled={!editable} options={kindOptions} value={kind.key} onChange={(v) => void onSave({ kind: v })}>
            <Icon name={kind.icon} size={16} className={kind.className} />
            <span>{kind.label}</span>
          </Picker>
        </Row>
        <Row label="Start">
          <Editable label="Start date" type="date" editable={editable} value={task.startDate ?? ''} shown={shortDate(task.startDate ?? null) || 'No date'}
            onSave={(v) => void onSave(v ? { startDate: v } : { clearStartDate: true })} />
        </Row>
        <Row label="Due">
          <Editable label="Due date" type="date" editable={editable} value={task.dueDate ?? ''} shown={dueLabel(task.dueDate, task.statusKind) || 'No date'}
            tone={isOverdue(task.dueDate, task.statusKind) ? 'font-medium text-destructive' : undefined}
            onSave={(v) => void onSave(v ? { dueDate: v } : { clearDueDate: true })} />
        </Row>
        {e && (
          <Row label="Estimate">
            <Editable label="Estimate in hours" type="number" editable={editable} value={e.estimateMinutes ? String(e.estimateMinutes / 60) : ''} shown={e.estimateMinutes ? hours(e.estimateMinutes) : 'Not set'}
              onSave={(v) => void run(setSchedule(task.id, Number(v) > 0 ? { estimateMinutes: Math.max(1, Math.round(Number(v) * 60)) } : { clearEstimate: true }), effort.reload)} />
          </Row>
        )}
      </div>

      <div className="space-y-0.5 border-t border-border pt-4">
        <Row label="Project">
          <Link href={`/work/projects/${task.projectId}`} title={task.projectName} className="flex min-h-8 max-w-full items-center gap-1.5 rounded-md px-2 text-sm text-foreground hover:bg-secondary">
            <Icon name="folder" size={16} className="shrink-0 text-muted-foreground" /> <span className="min-w-0 truncate">{task.projectName}</span>
          </Link>
        </Row>
        <Row label="Milestone">
          <Dropdown id="task-milestone" quiet disabled={!editable} value={task.milestoneId ?? ''} onChange={(v) => void onSave(v ? { milestoneId: v } : { clearMilestone: true })}
            options={[{ value: '', label: 'No milestone' }, ...milestones.map((m) => ({ value: m.id, label: m.name }))]} aria-label="Milestone" />
        </Row>
        {(sprints.length > 0 || task.sprintId) && (
          <Row label="Sprint">
            <Dropdown id="task-sprint" quiet disabled={!editable} value={task.sprintId ?? ''} onChange={(v) => void onSave(v ? { sprintId: v } : { clearSprint: true })}
              options={[{ value: '', label: 'No sprint' }, ...sprints.map((s) => ({ value: s.id, label: s.status === 'active' ? `${s.name} (active)` : s.name }))]} aria-label="Sprint" />
          </Row>
        )}
        {repeat.data?.freq && (
          <Row label="Repeats">
            <Dropdown id="task-repeat" quiet disabled={!editable} value={repeat.data.freq} onChange={(v) => void run(setRepeat(task.id, v, repeat.data?.interval ?? 1), repeat.reload)} options={REPEATS} aria-label="Repeats" />
          </Row>
        )}
        {(Array.isArray(fields.data) ? fields.data : []).map((fv) => (
          <Row key={fv.fieldId} label={fv.name}>
            {fv.type === 'select' ? (
              <Dropdown id={`task-f-${fv.fieldId}`} quiet disabled={!editable} value={fv.value ?? ''} aria-label={fv.name}
                onChange={(v) => void run(setFieldValue(task.id, fv.fieldId, v), fields.reload)}
                options={[{ value: '', label: 'Not set' }, ...((defs.data ?? []).find((d) => d.id === fv.fieldId)?.options ?? (fv.value ? [fv.value] : [])).map((o) => ({ value: o, label: o }))]} />
            ) : (
              <Editable label={fv.name} editable={editable} type={fv.type === 'date' ? 'date' : fv.type === 'number' ? 'number' : 'text'} value={fv.value ?? ''}
                shown={(fv.type === 'date' ? shortDate(fv.value) : fv.value) || 'Not set'} onSave={(v) => void run(setFieldValue(task.id, fv.fieldId, v), fields.reload)} />
            )}
          </Row>
        ))}
        <Row label="Reporter">
          <span className="inline-flex items-center gap-1.5 px-2 text-sm text-foreground"><Avatar size="sm"><AvatarFallback name={task.createdByName} /></Avatar>{task.createdByName}</span>
        </Row>
        <Row label="Created">
          <span className="px-2 text-sm text-body">{shortDate(task.createdAt.slice(0, 10))}</span>
        </Row>
      </div>

      <div className="border-t border-border pt-4">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-xs font-semibold text-muted-foreground uppercase">Followers</h2>
          <Button size="sm" variant={f.following ? 'secondary' : 'outline'} aria-pressed={f.following}
            onClick={() => void run(followTask(task.id, !f.following), followers.reload)}>
            <Icon name={f.following ? 'notifications_active' : 'notifications'} size={16} /> {f.following ? 'Following' : 'Follow'}
          </Button>
        </div>
        {f.people.length > 0 ? (
          <ul aria-label={`${f.people.length} following`} className="flex flex-wrap -space-x-1">
            {f.people.slice(0, 10).map((p) => (
              <li key={p.membershipId}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span tabIndex={0} className="inline-block rounded-full ring-2 ring-card"><Avatar size="sm"><AvatarFallback name={p.name} /></Avatar><span className="sr-only">{p.name}</span></span>
                  </TooltipTrigger>
                  <TooltipContent>{p.name}</TooltipContent>
                </Tooltip>
              </li>
            ))}
            {f.people.length > 10 && <li className="pl-2 text-xs text-muted-foreground">+{f.people.length - 10}</li>}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Nobody follows this task yet.</p>
        )}
      </div>
    </div>
  );
}
