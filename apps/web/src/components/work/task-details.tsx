'use client';

import { useState } from 'react';
import { Button, Dropdown, Field, Input, toast } from '@company-brain/design-system';

import { errorMessage, type Member } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { getFieldValues, getRepeat, listFields, setFieldValue, setRepeat, type CustomField, type FieldValue } from '@/lib/engineering';
import { getEffort, hours, setSchedule, type TaskEffort } from '@/lib/planning';
import { useData } from '@/lib/use-data';
import { confirmFinish, dueLabel, isOverdue, parseTags, PRIORITIES, type Milestone, type StatusDef, type WorkTask } from '@/lib/work';

/** A value that reads as text and becomes a box when it is clicked. Leaving the box saves it; Escape doesn't. */
function Editable({ id, label, value, shown, type = 'text', editable, tone, onSave }: {
  id: string;
  label: string;
  value: string;
  /** How the value reads; the empty wording when there is none. */
  shown: string;
  type?: 'text' | 'date' | 'number';
  editable: boolean;
  tone?: string;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = value ? 'text-foreground' : 'text-muted-foreground';
  return (
    <Field id={id} label={label} layout="row">
      {!editable ? (
        <span id={id} className={`px-3 text-sm ${tone ?? text}`}>{shown}</span>
      ) : draft === null ? (
        <Button id={id} variant="ghost" className={`justify-start truncate px-3 font-normal ${tone ?? text}`} aria-label={`${label}: ${shown}. Change`} onClick={() => setDraft(value)}>
          {shown}
        </Button>
      ) : (
        <Input
          id={id}
          type={type}
          min={type === 'number' ? 0 : undefined}
          step={type === 'number' ? 'any' : undefined}
          autoFocus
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
      )}
    </Field>
  );
}

const REPEATS = [
  { value: 'none', label: 'Never' },
  { value: 'daily', label: 'Every day' },
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
];

/** Everything about a task that isn't writing: status, people, dates, estimate and the project's own fields. */
export function TaskDetails({ task, members, milestones, statuses, editable, onSave }: {
  task: WorkTask;
  members: Member[];
  milestones: Milestone[];
  statuses: StatusDef[];
  editable: boolean;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const effort = useData(`effort-${task.id}`, () => getEffort(task.id), null as TaskEffort | null);
  const fields = useData(`fields-${task.id}`, () => getFieldValues(task.id), [] as FieldValue[]);
  const defs = useData(`field-defs-${task.projectId}`, () => listFields(task.projectId), [] as CustomField[]);
  const repeat = useData(`repeat-${task.id}`, () => getRepeat(task.id).catch(() => null), null as { freq: string; interval: number } | null);
  const e = effort.data && Array.isArray(effort.data.entries) ? effort.data : null;

  async function run(p: Promise<unknown>, reload: () => Promise<void>) {
    try {
      await p;
      await reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  const people = members.filter((m) => m.kind === 'member' && m.status === 'active').map((m) => ({ value: m.membershipId, label: m.name }));
  // An agent, or someone who has left, still shows as who has the task.
  if (task.assigneeId && !people.some((p) => p.value === task.assigneeId)) people.unshift({ value: task.assigneeId, label: task.assigneeName ?? 'Someone who left' });

  return (
    <div className="space-y-1">
      <Field id="task-status" label="Status" layout="row">
        <Dropdown
          id="task-status" quiet disabled={!editable} value={task.status}
          onChange={(v) => confirmFinish(task, statuses.find((s) => s.key === v)?.kind ?? 'unstarted') && void onSave({ status: v })}
          options={statuses.length ? statuses.map((s) => ({ value: s.key, label: s.name })) : [{ value: task.status, label: task.statusName }]}
        />
      </Field>
      <Field id="task-priority" label="Priority" layout="row">
        <Dropdown id="task-priority" quiet disabled={!editable} value={task.priority} onChange={(v) => void onSave({ priority: Number(v) })} options={PRIORITIES.map((p) => ({ value: p.key, label: p.label }))} />
      </Field>
      <Field id="task-assignee" label="Assignee" layout="row">
        <Dropdown id="task-assignee" quiet disabled={!editable} value={task.assigneeId ?? ''} onChange={(v) => void onSave(v ? { assigneeId: v } : { clearAssignee: true })} options={[{ value: '', label: 'No assignee' }, ...people]} />
      </Field>
      <Editable id="task-due" label="Due" type="date" editable={editable} value={task.dueDate ?? ''} shown={dueLabel(task.dueDate, task.statusKind) || 'No date'} tone={isOverdue(task.dueDate, task.statusKind) ? 'font-medium text-destructive' : undefined} onSave={(v) => void onSave(v ? { dueDate: v } : { clearDueDate: true })} />
      {e && (
        <Editable id="task-start" label="Start" type="date" editable={editable} value={e.startDate ?? ''} shown={shortDate(e.startDate) || 'No date'} onSave={(v) => void run(setSchedule(task.id, v ? { startDate: v } : { clearStart: true }), effort.reload)} />
      )}
      <Field id="task-milestone" label="Milestone" layout="row">
        <Dropdown id="task-milestone" quiet disabled={!editable} value={task.milestoneId ?? ''} onChange={(v) => void onSave(v ? { milestoneId: v } : { clearMilestone: true })} options={[{ value: '', label: 'No milestone' }, ...milestones.map((m) => ({ value: m.id, label: m.name }))]} />
      </Field>
      <Editable id="task-tags" label="Tags" editable={editable} value={task.labels.join(', ')} shown={task.labels.join(', ') || 'None'} onSave={(v) => void onSave({ labels: parseTags(v) })} />
      {e && (
        <Editable
          id="task-estimate" label="Estimate (h)" type="number" editable={editable}
          value={e.estimateMinutes ? String(e.estimateMinutes / 60) : ''} shown={e.estimateMinutes ? hours(e.estimateMinutes) : 'Not set'}
          onSave={(v) => void run(setSchedule(task.id, Number(v) > 0 ? { estimateMinutes: Math.max(1, Math.round(Number(v) * 60)) } : { clearEstimate: true }), effort.reload)}
        />
      )}
      {repeat.data?.freq && (
        <Field id="task-repeat" label="Repeats" layout="row">
          <Dropdown id="task-repeat" quiet disabled={!editable} value={repeat.data.freq} onChange={(v) => void run(setRepeat(task.id, v, repeat.data?.interval ?? 1), repeat.reload)} options={REPEATS} />
        </Field>
      )}
      {(Array.isArray(fields.data) ? fields.data : []).map((f) => f.type === 'select' ? (
        <Field key={f.fieldId} id={`task-f-${f.fieldId}`} label={f.name} layout="row">
          <Dropdown
            id={`task-f-${f.fieldId}`} quiet disabled={!editable} value={f.value ?? ''}
            onChange={(v) => void run(setFieldValue(task.id, f.fieldId, v), fields.reload)}
            options={[{ value: '', label: 'Not set' }, ...((defs.data ?? []).find((d) => d.id === f.fieldId)?.options ?? (f.value ? [f.value] : [])).map((o) => ({ value: o, label: o }))]}
          />
        </Field>
      ) : (
        <Editable
          key={f.fieldId} id={`task-f-${f.fieldId}`} label={f.name} editable={editable} type={f.type === 'date' ? 'date' : 'text'}
          value={f.value ?? ''} shown={(f.type === 'date' ? shortDate(f.value) : f.value) || 'Not set'}
          onSave={(v) => void run(setFieldValue(task.id, f.fieldId, v), fields.reload)}
        />
      ))}
      <Field id="task-by" label="Created by" layout="row"><span id="task-by" className="px-3 text-sm text-foreground">{task.createdByName}</span></Field>
    </div>
  );
}
