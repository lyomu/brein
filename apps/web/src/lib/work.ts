/*
 * Projects and tasks. The generated client doesn't know these endpoints until it is next
 * regenerated, so this uses fetch with the same CSRF header (as lib/wiki/social.ts does). Shapes
 * mirror services/api/.../work/Projects and Tasks.
 */
import { ApiError } from './api';
import { csrfToken } from './assistant';
import { shortDate } from './dates';
import { PREVIEW } from './host';
import { apiUrl } from '@/lib/company';

/** A status's key, such as `todo` or `design_review`; each workflow defines its own. */
export type StatusKey = string;
/** What a status means, which is what every feature relies on (see ADR 0018). */
export type Kind = 'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled';
export interface StatusDef {
  key: string;
  name: string;
  kind: Kind;
}
export interface Workflow {
  id: string;
  name: string;
  departmentId: string | null;
  departmentName: string | null;
  isDefault: boolean;
  statuses: StatusDef[];
}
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
  startDate?: string | null;
  targetDate: string | null;
  createdAt?: string;
  /** 0 none, 1 low, 2 medium, 3 high, 4 urgent, as on tasks. */
  priority?: number;
  icon?: string | null;
  color?: ProjectColor | null;
  summary?: string;
  draft?: boolean;
  members?: { id: string; name: string }[];
  goals?: { id: string; title: string }[];
  currentMilestone?: { id: string; name: string; dueDate: string | null } | null;
  health?: { health: 'on_track' | 'at_risk' | 'off_track'; reportedAt: string } | null;
  progressSeries?: { week: string; scope: number; completed: number }[];
}

/** The colours a project's icon can take: the wiki's colour tokens, which have light and dark values. */
export type ProjectColor = 'gray' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink';
export const PROJECT_COLORS: { key: ProjectColor; label: string }[] = [
  { key: 'gray', label: 'Gray' },
  { key: 'red', label: 'Red' },
  { key: 'orange', label: 'Orange' },
  { key: 'yellow', label: 'Yellow' },
  { key: 'green', label: 'Green' },
  { key: 'blue', label: 'Blue' },
  { key: 'purple', label: 'Purple' },
  { key: 'pink', label: 'Pink' },
];
/** CSS colour for a project's icon. */
export const projectColor = (c: ProjectColor | null | undefined) => `var(--wiki-${c === 'gray' || !c ? 'grey' : c})`;
/** Icons a project can wear (the API accepts these and no others). */
export const PROJECT_ICONS = [
  'deployed_code', 'rocket_launch', 'savings', 'payments', 'cloud', 'shield', 'account_balance', 'public', 'hub', 'bolt', 'build', 'campaign',
  'school', 'favorite', 'inventory_2', 'storefront', 'insights', 'groups', 'support_agent', 'code', 'database', 'flag', 'lightbulb', 'calendar_month',
] as const;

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
  statusName: string;
  statusKind: Kind;
  priority: number;
  assigneeType: 'membership' | 'agent' | null;
  assigneeId: string | null;
  assigneeName: string | null;
  dueDate: string | null;
  position: number;
  labels: string[];
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  subtaskCount: number;
  subtasksDone: number;
  access: Access;
  milestoneId: string | null;
  milestoneName: string | null;
  blockedByCount: number;
  createdBy?: string;
  kind?: TaskKind;
  startDate?: string | null;
  sprintId?: string | null;
  sprintName?: string | null;
  commentCount?: number;
  fileCount?: number;
}

/** What sort of work a task is (ADR 0022). */
export type TaskKind = 'task' | 'story' | 'bug' | 'epic';
export const TASK_KINDS: { key: TaskKind; label: string; icon: string; className: string }[] = [
  { key: 'task', label: 'Task', icon: 'check_box', className: 'text-primary' },
  { key: 'story', label: 'Story', icon: 'bookmark', className: 'text-success' },
  { key: 'bug', label: 'Bug', icon: 'bug_report', className: 'text-destructive' },
  { key: 'epic', label: 'Epic', icon: 'bolt', className: 'text-warning' },
];
export const kindOf = (k: TaskKind | undefined) => TASK_KINDS.find((x) => x.key === k) ?? TASK_KINDS[0]!;

export interface DepLink {
  taskId: string;
  visible: boolean;
  key: string | null;
  title: string | null;
  status: string | null;
  finished: boolean;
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
  editedAt?: string | null;
  /** The person the comment is given to as a small to-do (B1-4). */
  assigneeId?: string | null;
  assigneeName?: string | null;
  /** False once that person leaves or can't open the project, so someone can give it to another. */
  assigneeCanOpen?: boolean;
  resolvedAt?: string | null;
  resolvedByName?: string | null;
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
    res = await fetch(apiUrl(`/api/v1/work${path}`), {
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
export interface NewProject {
  key?: string;
  name?: string;
  description?: string;
  workspaceAccess?: string;
  labels?: string[];
  startDate?: string | null;
  targetDate?: string | null;
  priority?: number;
  icon?: string | null;
  color?: ProjectColor | null;
  summary?: string;
  draft?: boolean;
  memberIds?: string[];
  goalIds?: string[];
}
export const createProject = (p: NewProject) =>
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

/** Which of a project's tasks to show; empty lists mean any. Assignees are ids, or "me" and "none". */
export interface TaskFilter {
  q?: string;
  statuses?: string[];
  assignees?: string[];
  priorities?: number[];
  kinds?: TaskKind[];
  labels?: string[];
  dueFrom?: string;
  dueTo?: string;
  /** A due-date window that moves with the calendar, so a saved view stays right. */
  due?: DueWindow;
}
export type DueWindow = 'overdue' | 'today' | 'week' | 'month';
export const DUE_WINDOWS: { key: DueWindow; label: string }[] = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'today', label: 'Due today' },
  { key: 'week', label: 'Due in the next 7 days' },
  { key: 'month', label: 'Due in the next 30 days' },
];
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** The dates a due window covers, counted from today. */
export function dueRange(w: DueWindow, today = new Date()): { dueFrom?: string; dueTo?: string } {
  const day = (n: number) => isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));
  if (w === 'overdue') return { dueTo: day(-1) };
  if (w === 'today') return { dueFrom: day(0), dueTo: day(0) };
  return { dueFrom: day(0), dueTo: day(w === 'week' ? 7 : 30) };
}
export const filterQuery = (f: TaskFilter = {}) => {
  const q = new URLSearchParams();
  if (f.due) f = { ...f, ...dueRange(f.due) };
  if (f.q?.trim()) q.set('q', f.q.trim());
  for (const [name, values] of [['statuses', f.statuses], ['assignees', f.assignees], ['priorities', f.priorities], ['kinds', f.kinds], ['labels', f.labels]] as const) {
    for (const v of values ?? []) q.append(name, String(v));
  }
  if (f.dueFrom) q.set('dueFrom', f.dueFrom);
  if (f.dueTo) q.set('dueTo', f.dueTo);
  return q;
};
export const isFiltered = (f: TaskFilter) => filterQuery(f).toString() !== '';
export const listTasks = (projectId: string, filter?: TaskFilter) => {
  const q = filterQuery(filter).toString();
  return preview<WorkTask[]>([], () => call('GET', `/projects/${projectId}/tasks${q ? `?${q}` : ''}`));
};
export const myTasks = (includeDone = false) => preview<WorkTask[]>([], () => call('GET', `/my-tasks?includeDone=${includeDone}`));
/** The address of a task's own page. */
export interface Activity {
  id: string;
  actorName: string;
  taskKey: string;
  taskTitle: string;
  projectName: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
}
/** The latest change to each recently changed task, among projects you can open. */
export const recentActivity = (limit = 8) => preview<Activity[]>([], () => call('GET', `/activity?limit=${limit}`));
export const taskHref = (key: string) => `/work/tasks/${key}`;
export const getTaskByKey = (key: string) => call<WorkTask>('GET', `/tasks/by-key/${encodeURIComponent(key)}`);
export const listSubtasks = (projectId: string, parentId: string) => call<WorkTask[]>('GET', `/projects/${projectId}/tasks?parentId=${parentId}`);
export const getTask = (id: string) => call<WorkTask>('GET', `/tasks/${id}`);
export interface NewTask {
  title: string;
  description?: string;
  priority?: number;
  status?: StatusKey;
  parentId?: string;
  assigneeId?: string;
  assigneeType?: 'membership' | 'agent';
  dueDate?: string;
  labels?: string[];
  kind?: TaskKind;
  startDate?: string;
  milestoneId?: string;
  sprintId?: string;
}
export const createTask = (projectId: string, t: NewTask) => call<WorkTask>('POST', `/projects/${projectId}/tasks`, t);
export const updateTask = (id: string, patch: Record<string, unknown>) => call<WorkTask>('PATCH', `/tasks/${id}`, patch);
export const moveTask = (id: string, status: StatusKey, position: number) => call<WorkTask>('POST', `/tasks/${id}/move`, { status, position });
/** Moves the task and its sub-tasks to the trash; restoreTask brings them back. */
export const deleteTask = (id: string) => call<void>('DELETE', `/tasks/${id}`);
export const restoreTask = (id: string) => call<void>('POST', `/trash/${id}/restore`);
/** A task in the trash, with the sub-tasks that went with it; removed for good on removedOn. */
export interface TrashedTask {
  id: string;
  key: string;
  title: string;
  projectId: string;
  projectName: string;
  deletedAt: string;
  deletedByName: string | null;
  subtasks: number;
  removedOn: string;
  canRestore: boolean;
}
export const listTrash = () => call<TrashedTask[]>('GET', '/trash');
export const taskComments = (id: string) => call<TaskComment[]>('GET', `/tasks/${id}/comments`);
export const addTaskComment = (id: string, body: string, assigneeId?: string) =>
  call<TaskComment>('POST', `/tasks/${id}/comments`, assigneeId ? { body, assigneeId } : { body });
/** Gives a comment to a person; null clears it. */
export const assignTaskComment = (commentId: string, assigneeId: string | null) => call<void>('PUT', `/comments/${commentId}/assignee`, { assigneeId });
export const resolveTaskComment = (commentId: string, resolved: boolean) => call<void>('PUT', `/comments/${commentId}/resolved`, { resolved });
/** An open comment given to the signed-in person. */
export interface AssignedComment {
  id: string;
  taskId: string;
  taskKey: string;
  taskTitle: string;
  projectName: string;
  authorName: string;
  body: string;
  assignedByName: string | null;
  assignedAt: string;
}
export const assignedComments = () => call<AssignedComment[]>('GET', '/comments/assigned');
export const editTaskComment = (commentId: string, body: string) => call<TaskComment>('PATCH', `/comments/${commentId}`, { body });
export const deleteTaskComment = (commentId: string) => call<void>('DELETE', `/comments/${commentId}`);

/** People who hear about a task. */
export interface Followers {
  people: { membershipId: string; name: string }[];
  following: boolean;
}
export const taskFollowers = (id: string) => call<Followers>('GET', `/tasks/${id}/followers`);
export const followTask = (id: string, on: boolean) => call<Followers>(on ? 'PUT' : 'DELETE', `/tasks/${id}/followers/me`);

/** A saved set of filters, grouping and view; personal, or shared with everyone in the project. */
export interface ViewQuery {
  filter?: TaskFilter;
  group?: GroupBy;
  view?: string;
}
export type GroupBy = 'status' | 'assignee' | 'priority' | 'kind' | 'label' | 'none';
export interface SavedView {
  id: string;
  projectId: string;
  name: string;
  query: ViewQuery;
  shared: boolean;
  ownerId: string;
  ownerName: string;
  canEdit: boolean;
  updatedAt: string;
}
export const listViews = (projectId: string) => preview<SavedView[]>([], () => call('GET', `/projects/${projectId}/views`));
export const saveView = (projectId: string, v: { name: string; query: ViewQuery; shared: boolean }) => call<SavedView>('POST', `/projects/${projectId}/views`, v);
export const updateView = (id: string, v: { name?: string; query?: ViewQuery; shared?: boolean }) => call<SavedView>('PATCH', `/views/${id}`, v);
export const deleteView = (id: string) => call<void>('DELETE', `/views/${id}`);

/** AI agents as assignees: their runs act for whoever gave them the task, and changes wait for approval. */
export interface AssignableAgent {
  id: string;
  name: string;
  role: string;
}
export interface AgentWork {
  runId: string;
  agentId: string;
  agentName: string;
  status: 'queued' | 'running' | 'ok' | 'invalid' | 'failed' | 'stopped';
  result: string;
  problem: string | null;
  proposalsWaiting: number;
  actingName: string;
  createdAt: string;
  finishedAt: string | null;
}
export const assignableAgents = () => preview<AssignableAgent[]>([], () => call('GET', '/agents'));
export const agentWork = (taskId: string) => preview<AgentWork[]>([], () => call('GET', `/tasks/${taskId}/agent-runs`));
export const askAgentAgain = (taskId: string) => call<AgentWork[]>('POST', `/tasks/${taskId}/agent-runs`);
export const taskEvents = (id: string) => call<TaskEvent[]>('GET', `/tasks/${id}/events`);

/** How each kind of status looks and is explained. */
export const KIND_INFO: Record<Kind, { label: string; icon: string; className: string; help: string }> = {
  backlog: { label: 'Backlog', icon: 'pending', className: 'text-faint-foreground', help: 'Ideas and work that is not planned yet.' },
  unstarted: { label: 'Not started', icon: 'radio_button_unchecked', className: 'text-body', help: 'Planned, and ready to be picked up.' },
  started: { label: 'In progress', icon: 'clock_loader_40', className: 'text-warning', help: 'Someone is working on it.' },
  completed: { label: 'Done', icon: 'check_circle', className: 'text-success', help: 'Finished successfully. Counts toward progress.' },
  canceled: { label: 'Cancelled', icon: 'cancel', className: 'text-destructive', help: 'Stopped on purpose. Finished, but not counted as done.' },
};
export const KINDS = Object.keys(KIND_INFO) as Kind[];
/**
 * The colour of a status's icon: its kind's, except that a review or testing step among the started ones is told apart
 * from plain "In progress".
 */
export const statusColor = (kind: Kind, name?: string | null) =>
  kind === 'started' && name && /review|qa\b|test|verif|approv/i.test(name) ? 'text-primary' : KIND_INFO[kind].className;
export const isFinished = (k: Kind) => k === 'completed' || k === 'canceled';
export const firstOfKind = (statuses: StatusDef[], kind: Kind) => statuses.find((s) => s.kind === kind);

/** The API's priority scale: 0 none to 4 urgent. */
export const PRIORITIES: { key: number; label: string; icon: string; className: string }[] = [
  { key: 4, label: 'Urgent', icon: 'release_alert', className: 'text-destructive' },
  { key: 3, label: 'High', icon: 'signal_cellular_alt', className: 'text-body' },
  { key: 2, label: 'Medium', icon: 'signal_cellular_alt_2_bar', className: 'text-body' },
  { key: 1, label: 'Low', icon: 'signal_cellular_alt_1_bar', className: 'text-body' },
  { key: 0, label: 'No priority', icon: 'more_horiz', className: 'text-faint-foreground' },
];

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
export function isOverdue(dueDate: string | null, kind: Kind, today = new Date()): boolean {
  if (!dueDate || isFinished(kind)) return false;
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return new Date(`${dueDate}T00:00:00`) < t;
}

/** "2 Dec", with "overdue" added when it is late (text, not colour alone). */
export function dueLabel(dueDate: string | null, kind: Kind): string {
  if (!dueDate) return '';
  const text = shortDate(dueDate);
  return isOverdue(dueDate, kind) ? `${text}, overdue` : text;
}

/** Asks before finishing a task that is still waiting on others; returns whether to go ahead. */
export function confirmFinish(task: Pick<WorkTask, 'key' | 'blockedByCount'>, toKind: Kind): boolean {
  if (toKind !== 'completed' || task.blockedByCount === 0) return true;
  const n = task.blockedByCount;
  return window.confirm(`${task.key} is blocked by ${n} unfinished ${n === 1 ? 'task' : 'tasks'}. Mark done anyway?`);
}

export const projectStatuses = (projectId: string) => preview<StatusDef[]>([], () => call('GET', `/projects/${projectId}/statuses`));
export const listWorkflows = () => preview<Workflow[]>([], () => call('GET', '/workflows'));
export const createWorkflow = (departmentId: string) => call<Workflow>('POST', '/workflows', { departmentId });
export const saveWorkflow = (
  id: string,
  body: { name?: string; statuses: { key?: string; name: string; kind: Kind }[]; moves?: { key: string; moveTo: string }[] },
) => call<Workflow>('PUT', `/workflows/${id}`, body);
export const deleteWorkflow = (id: string) => call<void>('DELETE', `/workflows/${id}`);

/** Wiki pages attached to a project, and the projects a page belongs to. */
export interface ProjectDocument {
  pageId: string;
  title: string;
}
export interface LinkedProject {
  projectId: string;
  key: string;
  name: string;
}
export const listDocuments = (projectId: string) => preview<ProjectDocument[]>([], () => call('GET', `/projects/${projectId}/documents`));
export const attachDocument = (projectId: string, pageId: string) => call<ProjectDocument>('POST', `/projects/${projectId}/documents`, { pageId });
export const detachDocument = (projectId: string, pageId: string) => call<void>('DELETE', `/projects/${projectId}/documents/${pageId}`);
export const projectsOfPage = (pageId: string) => preview<LinkedProject[]>([], () => call('GET', `/pages/${pageId}/projects`));

/** The AI project manager: drafts and a proposed plan. Nothing is written until the person creates tasks. */
export interface ProposedTask {
  title: string;
  description: string;
  priority: number;
  subtasks: string[];
}
export type DraftKind = 'summary' | 'status' | 'standup';
export const projectDraft = (projectId: string, kind: DraftKind) => call<{ text: string }>('POST', `/projects/${projectId}/ai/draft`, { kind });
export const projectPlan = (projectId: string, brief: string) => call<{ tasks: ProposedTask[] }>('POST', `/projects/${projectId}/ai/plan`, { brief });

// ---- Projects, the Linear-style rebuild (ADR 0016 update, December 2026) ----

export const listProjectDrafts = () => preview<Project[]>([], () => call('GET', '/projects/drafts'));
export const discardProjectDraft = (id: string) => call<void>('DELETE', `/projects/${id}/draft`);

export interface ProgressSlice { id: string | null; name: string; scope: number; completed: number }
export interface ProjectProgress {
  scope: number;
  started: number;
  completed: number;
  byAssignee: ProgressSlice[];
  byLabel: ProgressSlice[];
  byMilestone: ProgressSlice[];
  series: { day: string; scope: number; completed: number }[];
  targetDate: string | null;
}
export const projectProgress = (id: string) => call<ProjectProgress>('GET', `/projects/${id}/progress`);

export interface ProjectActivityEntry {
  id: string;
  kind: 'event' | 'update' | 'comment';
  action: string;
  actorId: string | null;
  actorName: string;
  at: string;
  body: string;
  details: Record<string, unknown>;
  health: 'on_track' | 'at_risk' | 'off_track' | null;
  mine: boolean;
}
export const projectActivity = (id: string, limit = 100) => call<ProjectActivityEntry[]>('GET', `/projects/${id}/activity?limit=${limit}`);
export const commentOnProject = (id: string, body: string) => call<ProjectActivityEntry>('POST', `/projects/${id}/comments`, { body });
export const deleteProjectComment = (id: string, commentId: string) => call<void>('DELETE', `/projects/${id}/comments/${commentId}`);

export interface ProjectAgentTurn { role: 'person' | 'agent'; text: string }
export interface ProjectProposal {
  name: string;
  summary: string;
  description: string;
  priority: number;
  startDate: string | null;
  targetDate: string | null;
  milestones: { name: string; description: string; dueDate: string | null }[];
}
export const workFeatures = () => preview({ projectAgent: false }, () => call<{ projectAgent: boolean }>('GET', '/features'));
export const askProjectAgent = (turns: ProjectAgentTurn[]) =>
  call<{ question: string | null; proposal: ProjectProposal | null }>('POST', '/projects/agent', { turns });

export const PROJECT_STATUS_ICON: Record<Project['status'], { icon: string; className: string }> = {
  planned: { icon: 'radio_button_unchecked', className: 'text-muted-foreground' },
  active: { icon: 'clock_loader_40', className: 'text-warning' },
  paused: { icon: 'pause_circle', className: 'text-muted-foreground' },
  done: { icon: 'check_circle', className: 'text-primary' },
  cancelled: { icon: 'cancel', className: 'text-faint-foreground' },
};
