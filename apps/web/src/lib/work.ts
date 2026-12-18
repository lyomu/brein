/*
 * Projects and tasks. The generated client doesn't know these endpoints until it is next
 * regenerated, so this uses fetch with the same CSRF header (as lib/wiki/social.ts does). Shapes
 * mirror services/api/.../work/Projects and Tasks.
 */
import { ApiError } from './api';
import { csrfToken } from './assistant';
import { PREVIEW } from './host';

export type StatusKey = 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';
export type Access = 'viewer' | 'commenter' | 'editor' | 'owner';

export interface Project {
  id: string;
  key: string;
  name: string;
  description: string;
  status: 'planned' | 'active' | 'paused' | 'done' | 'cancelled';
  ownerId: string;
  ownerName: string;
  workspaceAccess: 'none' | 'viewer' | 'commenter' | 'editor';
  taskCount: number;
  doneCount: number;
  labels: string[];
  archived: boolean;
  access: Access;
  targetDate: string | null;
}

export interface WorkTask {
  id: string;
  projectId: string;
  projectKey: string;
  projectName: string;
  number: number;
  key: string;
  parentId: string | null;
  title: string;
  description: string;
  status: StatusKey;
  priority: number;
  assigneeType: 'membership' | 'agent' | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  position: number;
  labels: string[];
  createdByName: string;
  subtaskCount: number;
  subtasksDone: number;
  access: Access;
  milestoneId: string | null;
  milestoneName: string | null;
  blockedByCount: number;
}

export interface DepLink {
  taskId: string;
  visible: boolean;
  key: string | null;
  title: string | null;
  status: StatusKey | null;
  projectId: string | null;
  projectName: string | null;
}
export interface Dependencies {
  blockedBy: DepLink[];
  blocks: DepLink[];
}
export interface Milestone {
  id: string;
  projectId: string;
  name: string;
  description: string;
  dueDate: string | null;
  status: 'open' | 'reached';
  reachedAt: string | null;
  taskCount: number;
  doneCount: number;
  overdue: boolean;
}

export interface TaskComment {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface TaskEvent {
  id: string;
  actorName: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = method === 'GET' ? undefined : await csrfToken();
  let res: Response;
  try {
    res = await fetch(`/api/v1/work${path}`, {
      method,
      credentials: 'same-origin',
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { 'x-xsrf-token': token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Something went wrong. Check your connection and try again.');
  }
  if (!res.ok) {
    const problem = (await res.json().catch(() => ({}))) as { code?: string; detail?: string };
    throw new ApiError(res.status, problem.code ?? 'error', problem.detail ?? 'That did not work. Try again.');
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const preview = <T>(v: T, real: () => Promise<T>) => (PREVIEW ? Promise.resolve(v) : real());

export const listProjects = (archived = false) => preview<Project[]>([], () => call('GET', `/projects?archived=${archived}`));
export const getProject = (id: string) => call<Project>('GET', `/projects/${id}`);
export const createProject = (p: { key: string; name: string; description?: string; workspaceAccess?: string; labels?: string[] }) =>
  call<Project>('POST', '/projects', p);
export const updateProject = (id: string, p: Record<string, unknown>) => call<Project>('PATCH', `/projects/${id}`, p);
export const archiveProject = (id: string, archive: boolean) => call<void>('POST', `/projects/${id}/${archive ? 'archive' : 'restore'}`);

export interface ProjectGrant {
  subjectType: 'membership' | 'team';
  subjectId: string;
  name: string;
  relation: Access;
}
export interface ProjectSharing {
  workspaceAccess: Project['workspaceAccess'];
  grants: ProjectGrant[];
  access: Access;
}
export const getSharing = (id: string) => call<ProjectSharing>('GET', `/projects/${id}/sharing`);
/** Replaces who has access; the server keeps at least one owner. */
export const putSharing = (id: string, workspaceAccess: Project['workspaceAccess'], grants: Pick<ProjectGrant, 'subjectType' | 'subjectId' | 'relation'>[]) =>
  call<ProjectSharing>('PUT', `/projects/${id}/sharing`, { workspaceAccess, grants });

export const listTasks = (projectId: string) => preview<WorkTask[]>([], () => call('GET', `/projects/${projectId}/tasks`));
export const myTasks = (includeDone = false) => preview<WorkTask[]>([], () => call('GET', `/my-tasks?includeDone=${includeDone}`));
export const getTask = (id: string) => call<WorkTask>('GET', `/tasks/${id}`);
export const createTask = (projectId: string, t: { title: string; status?: StatusKey; parentId?: string; assigneeId?: string }) =>
  call<WorkTask>('POST', `/projects/${projectId}/tasks`, t);
export const updateTask = (id: string, patch: Record<string, unknown>) => call<WorkTask>('PATCH', `/tasks/${id}`, patch);
export const moveTask = (id: string, status: StatusKey, position: number) => call<WorkTask>('POST', `/tasks/${id}/move`, { status, position });
export const deleteTask = (id: string) => call<void>('DELETE', `/tasks/${id}`);
export const taskComments = (id: string) => call<TaskComment[]>('GET', `/tasks/${id}/comments`);
export const addTaskComment = (id: string, body: string) => call<TaskComment>('POST', `/tasks/${id}/comments`, { body });
export const taskEvents = (id: string) => call<TaskEvent[]>('GET', `/tasks/${id}/events`);

export const STATUSES: { key: StatusKey; label: string; icon: string; className: string }[] = [
  { key: 'backlog', label: 'Backlog', icon: 'radio_button_unchecked', className: 'text-faint-foreground' },
  { key: 'todo', label: 'To do', icon: 'radio_button_unchecked', className: 'text-muted-foreground' },
  { key: 'in_progress', label: 'In progress', icon: 'clock_loader_40', className: 'text-warning' },
  { key: 'in_review', label: 'In review', icon: 'clock_loader_80', className: 'text-success' },
  { key: 'done', label: 'Done', icon: 'check_circle', className: 'text-primary' },
  { key: 'cancelled', label: 'Cancelled', icon: 'cancel', className: 'text-faint-foreground' },
];

/** The API's priority scale: 0 none to 4 urgent. */
export const PRIORITIES: { key: number; label: string; icon: string; className: string }[] = [
  { key: 4, label: 'Urgent', icon: 'release_alert', className: 'text-destructive' },
  { key: 3, label: 'High', icon: 'signal_cellular_alt', className: 'text-body' },
  { key: 2, label: 'Medium', icon: 'signal_cellular_alt_2_bar', className: 'text-body' },
  { key: 1, label: 'Low', icon: 'signal_cellular_alt_1_bar', className: 'text-body' },
  { key: 0, label: 'No priority', icon: 'more_horiz', className: 'text-faint-foreground' },
];

export const statusOf = (k: StatusKey) => STATUSES.find((s) => s.key === k)!;
/** Tags typed as "Customer, Q1" become a clean list. */
export const parseTags = (text: string) => [...new Set(text.split(',').map((t) => t.trim()).filter(Boolean))];

export const priorityOf = (k: number) => PRIORITIES.find((p) => p.key === k) ?? PRIORITIES[4]!;
export const canEdit = (a: Access) => a === 'editor' || a === 'owner';

/** A position between two neighbours (either may be absent) for a card dropped between them. */
export function positionBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 1;
  if (before === null) return after! - 1;
  if (after === null) return before + 1;
  return (before + after) / 2;
}

export const taskDependencies = (id: string) => call<Dependencies>('GET', `/tasks/${id}/dependencies`);
export const addBlocker = (id: string, blockedByTaskId: string) => call<void>('POST', `/tasks/${id}/dependencies`, { blockedByTaskId });
export const removeBlocker = (id: string, blockerId: string) => call<void>('DELETE', `/tasks/${id}/dependencies/${blockerId}`);
export const listMilestones = (projectId: string) => preview<Milestone[]>([], () => call('GET', `/projects/${projectId}/milestones`));
export const createMilestone = (projectId: string, m: { name: string; description?: string; dueDate?: string }) =>
  call<Milestone>('POST', `/projects/${projectId}/milestones`, m);
export const updateMilestone = (id: string, patch: Record<string, unknown>) => call<Milestone>('PATCH', `/milestones/${id}`, patch);
export const deleteMilestone = (id: string) => call<void>('DELETE', `/milestones/${id}`);

/** A due date is overdue when it has passed and the task is still open. */
export function isOverdue(dueDate: string | null, status: StatusKey, today = new Date()): boolean {
  if (!dueDate || status === 'done' || status === 'cancelled') return false;
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return new Date(`${dueDate}T00:00:00`) < t;
}

/** "Dec 2", with "overdue" added when it is late (text, not colour alone). */
export function dueLabel(dueDate: string | null, status: StatusKey): string {
  if (!dueDate) return '';
  const d = new Date(`${dueDate}T00:00:00`);
  const text = d.toLocaleDateString('en', { month: 'short', day: 'numeric' });
  return isOverdue(dueDate, status) ? `${text}, overdue` : text;
}

/** Asks before finishing a task that is still waiting on others; returns whether to go ahead. */
export function confirmFinish(task: Pick<WorkTask, 'key' | 'blockedByCount'>, to: StatusKey): boolean {
  if (to !== 'done' || task.blockedByCount === 0) return true;
  const n = task.blockedByCount;
  return window.confirm(`${task.key} is blocked by ${n} unfinished ${n === 1 ? 'task' : 'tasks'}. Mark done anyway?`);
}
