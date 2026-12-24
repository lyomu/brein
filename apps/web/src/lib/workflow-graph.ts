/* Pure helpers for editing a workflow graph: names, summaries, order, adding and removing steps. */
import type { Graph, Schedule, Step, StepType, Trigger } from './workflows';

export const TRIGGERS: { value: Trigger; label: string }[] = [
  { value: 'task.created', label: 'A task is created' },
  { value: 'task.status_changed', label: 'A task changes status' },
  { value: 'request.created', label: 'A service request is sent' },
  { value: 'schedule', label: 'On a schedule' },
  { value: 'webhook.received', label: 'An outside system calls it' },
];
export const triggerLabel = (t: string) => TRIGGERS.find((x) => x.value === t)?.label ?? t;

export const STEP_INFO: Record<StepType, { label: string; icon: string; hint: string }> = {
  condition: { label: 'Check', icon: 'call_split', hint: 'Go one way or another' },
  action: { label: 'Do something', icon: 'bolt', hint: 'Notify, make a task, call a webhook' },
  approval: { label: 'Ask for approval', icon: 'how_to_reg', hint: 'Pause until someone decides' },
  wait: { label: 'Wait', icon: 'schedule', hint: 'Pause for a while' },
};

export const ACTIONS: Record<string, string> = {
  notify: 'Send a notification', webhook: 'Call a webhook', create_task: 'Make a task', send_chat_message: 'Post to Slack or Teams', run_agent: 'Ask an AI agent',
};
export const actionLabel = (t: unknown) => ACTIONS[String(t)] ?? String(t ?? 'Action');

export const FIELD_LABELS: Record<string, string> = {
  title: 'Title', key: 'Task key', status: 'Status', statusKind: 'Status group', fromStatus: 'Previous status', priority: 'Priority', projectId: 'Project',
  assigneeId: 'Assignee', taskId: 'Task', requestId: 'Request', formId: 'Form', formName: 'Form name', category: 'Category', requesterId: 'Requester',
  scheduledFor: 'Scheduled time',
};
export const fieldLabel = (f: string) => FIELD_LABELS[f] ?? f;

export const OPS = [
  { value: 'eq', label: 'is' }, { value: 'ne', label: 'is not' }, { value: 'contains', label: 'contains' }, { value: 'gt', label: 'is more than' }, { value: 'lt', label: 'is less than' },
];

/** The arrows a step can have, with the words shown for each. */
export function exitsOf(type: StepType): { key: 'next' | 'yes' | 'no' | 'rejected'; label: string }[] {
  if (type === 'condition') return [{ key: 'yes', label: 'If yes' }, { key: 'no', label: 'If no' }];
  if (type === 'approval') return [{ key: 'next', label: 'If approved' }, { key: 'rejected', label: 'If rejected' }];
  return [{ key: 'next', label: 'Then' }];
}

export interface Condition { field: string; op: string; value: string }
export const conditionsOf = (s: Step): Condition[] => (Array.isArray(s.config.conditions) ? (s.config.conditions as Condition[]) : []);

const opLabel = (op: string) => OPS.find((o) => o.value === op)?.label ?? op;
const WAIT_UNITS: Record<string, [string, string]> = { minutes: ['minute', 'minutes'], hours: ['hour', 'hours'], days: ['day', 'days'] };

/** One line saying what a step does, for the canvas and the list. */
export function summary(s: Step, names: Record<string, string> = {}): string {
  const c = s.config;
  switch (s.type) {
    case 'condition': {
      if (typeof c.label === 'string' && c.label.trim()) return c.label.trim();
      const conds = conditionsOf(s);
      if (conds.length === 0) return 'Nothing to check yet';
      const join = c.match === 'any' ? ' or ' : ' and ';
      return conds.map((x) => `${fieldLabel(x.field)} ${opLabel(x.op)} ${x.value || '(empty)'}`).join(join);
    }
    case 'approval':
      return c.approverId ? `${names[String(c.approverId)] ?? 'Someone'} approves` : 'Choose who approves';
    case 'wait': {
      const n = Number(c.amount) || 0;
      const u = WAIT_UNITS[String(c.unit)] ?? ['', ''];
      return n ? `Wait ${n} ${n === 1 ? u[0] : u[1]}` : 'Say how long';
    }
    default: {
      const t = String(c.type ?? '');
      if (t === 'notify') return c.membershipId ? `Notify ${names[String(c.membershipId)] ?? 'someone'}` : c.payloadField ? `Notify the ${fieldLabel(String(c.payloadField)).toLowerCase()}` : 'Notify someone';
      if (t === 'create_task') return c.title ? `Make task “${String(c.title)}”` : 'Make a task';
      if (t === 'webhook') return c.url ? `Call ${hostOf(String(c.url))}` : 'Call a webhook';
      return t ? actionLabel(t) : 'Choose what to do';
    }
  }
}

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return 'a webhook';
  }
}

/** Steps in reading order: from the first step along its arrows (yes before no), then any not connected. */
export function ordered(g: Graph): Step[] {
  const byId = new Map(g.steps.map((s) => [s.id, s]));
  const seen = new Set<string>();
  const out: Step[] = [];
  const walk = (id?: string | null) => {
    const s = id ? byId.get(id) : undefined;
    if (!s || seen.has(s.id)) return;
    seen.add(s.id);
    out.push(s);
    for (const e of exitsOf(s.type)) walk(s[e.key]);
  };
  walk(g.start);
  for (const s of g.steps) if (!seen.has(s.id)) out.push(s);
  return out;
}

export const newId = (g: Graph) => {
  let n = g.steps.length + 1;
  while (g.steps.some((s) => s.id === `s${n}`)) n++;
  return `s${n}`;
};

const STARTER: Record<StepType, Record<string, unknown>> = {
  condition: { conditions: [{ field: '', op: 'eq', value: '' }], match: 'all' },
  action: { type: 'notify', message: '' },
  approval: { title: 'Approval needed' },
  wait: { amount: 1, unit: 'days' },
};

/** Adds a step. With `after`, it is put on that step's arrow, and whatever the arrow led to now follows the new step. */
export function addStep(g: Graph, type: StepType, after?: { id: string; exit: 'next' | 'yes' | 'no' | 'rejected' }): { graph: Graph; id: string } {
  const id = newId(g);
  const from = after ? g.steps.find((s) => s.id === after.id) : undefined;
  const last = g.steps.reduce((y, s) => Math.max(y, s.y ?? 0), -140);
  const step: Step = { id, type, config: { ...STARTER[type] }, x: from ? (from.x ?? 0) + (after?.exit === 'no' || after?.exit === 'rejected' ? 260 : 0) : 0, y: from ? (from.y ?? 0) + 140 : last + 140 };
  const onward = from && after ? from[after.exit] ?? null : null;
  if (onward) step[exitsOf(type)[0]!.key] = onward;
  const steps = g.steps.map((s) => (from && after && s.id === from.id ? { ...s, [after.exit]: id } : s));
  return { graph: { start: g.start ?? id, steps: [...steps, step] }, id };
}

/** Removes a step and every arrow to it. If it was the first step, the step it led to becomes first. */
export function removeStep(g: Graph, id: string): Graph {
  const gone = g.steps.find((s) => s.id === id);
  const steps = g.steps.filter((s) => s.id !== id).map((s) => {
    const copy = { ...s };
    for (const k of ['next', 'yes', 'no', 'rejected'] as const) if (copy[k] === id) copy[k] = null;
    return copy;
  });
  const onward = gone ? exitsOf(gone.type).map((e) => gone[e.key]).find(Boolean) ?? null : null;
  const start = g.start === id ? onward ?? steps[0]?.id ?? null : g.start;
  return { start, steps };
}

export const updateStep = (g: Graph, id: string, change: Partial<Step>): Graph => ({ ...g, steps: g.steps.map((s) => (s.id === id ? { ...s, ...change } : s)) });

/** Places steps that have no position yet, row by row from the first step. */
export function laidOut(g: Graph): Graph {
  if (g.steps.every((s) => s.x != null && s.y != null)) return g;
  const depth = new Map<string, number>();
  const byId = new Map(g.steps.map((s) => [s.id, s]));
  const queue: [string, number][] = g.start ? [[g.start, 0]] : [];
  while (queue.length) {
    const [id, d] = queue.shift()!;
    if (depth.has(id)) continue;
    depth.set(id, d);
    const s = byId.get(id);
    if (s) for (const e of exitsOf(s.type)) if (s[e.key]) queue.push([s[e.key]!, d + 1]);
  }
  const perRow = new Map<number, number>();
  return {
    ...g,
    steps: g.steps.map((s) => {
      if (s.x != null && s.y != null) return s;
      const d = depth.get(s.id) ?? perRow.size;
      const col = perRow.get(d) ?? 0;
      perRow.set(d, col + 1);
      return { ...s, x: col * 280, y: d * 140 };
    }),
  };
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const WEEKDAYS = DAYS.map((d, i) => ({ value: String(i + 1), label: d }));

export function scheduleText(s?: Schedule | null) {
  if (!s) return 'No time set';
  const at = `at ${s.time}`;
  if (s.frequency === 'weekly') return `Every ${DAYS[(s.weekday ?? 1) - 1]} ${at}`;
  if (s.frequency === 'monthly') return `On day ${s.day} of each month ${at}`;
  return `Every day ${at}`;
}

export const localZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};
