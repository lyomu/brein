/* Estimates, time, timeline, workload, goals, meetings and decisions. Shapes mirror services/api work and meetings. */
import { asList, makeCall, preview } from './api-call';

const work = makeCall('/api/v1/work');
const meet = makeCall('/api/v1/meetings');

export interface TimeEntry { id: string; membershipId: string; personName: string; minutes: number; workedOn: string; note: string }
export interface TaskEffort { startDate: string | null; dueDate: string | null; estimateMinutes: number | null; loggedMinutes: number; entries: TimeEntry[] }
export interface TimelineTask { id: string; key: string; title: string; parentId: string | null; startDate: string | null; dueDate: string | null; statusKind: string; estimateMinutes: number | null; assigneeName: string | null; critical: boolean }
export interface Timeline { tasks: TimelineTask[]; edges: { blockerId: string; blockedId: string }[]; criticalDays: number }
export interface PersonLoad { membershipId: string; name: string; estimatedMinutes: number; unestimatedTasks: number; loggedMinutes: number; busyMinutes: number; leaveMinutes: number; capacityMinutes: number; availableMinutes: number; overloaded: boolean }
export interface WeekLoad { weekStart: string; people: PersonLoad[] }
export interface GoalSummary { id: string; parentId: string | null; level: 'company' | 'department' | 'team' | 'individual'; title: string; ownerId: string; ownerName: string; progress: number; overridden: boolean; archived: boolean; departmentId?: string | null; teamId?: string | null; periodStart: string | null; periodEnd: string | null; health?: 'on_track' | 'at_risk' | 'off_track' | null; lastUpdateAt?: string | null }
export interface KeyLink { type: 'project' | 'task' | 'milestone'; id: string; visible: boolean; label: string | null; progress: number }
export interface KeyResult { id: string; title: string; progress: number; overridden: boolean; links: KeyLink[]; kind?: 'percent' | 'metric'; startValue?: number | null; targetValue?: number | null; currentValue?: number | null; unit?: string }
export interface GoalProject { id: string; visible: boolean; key: string | null; name: string | null }
export interface GoalDetail { goal: GoalSummary; description: string; keyResults: KeyResult[]; projects?: GoalProject[]; portfolios?: { id: string; name: string }[]; canEdit: boolean }
export interface AgendaItem { id: string; title: string; minutes: number | null; ownerName: string | null; done: boolean }
export interface MeetingAction { id: string; title: string; assigneeId?: string | null; assigneeName: string | null; dueDate: string | null; taskId: string | null; taskKey: string | null }
export interface MeetingRef { id: string; eventId: string; title: string; startsAt: string }
export interface MeetingDetail { id: string; eventId: string; title: string; startsAt: string; endsAt: string; notesPageId: string | null; agenda: AgendaItem[]; actions: MeetingAction[]; decisions: { id: string; title: string; status: string; decidedOn: string }[]; canEdit: boolean }
export interface Decision { id: string; title: string; rationale: string; status: 'proposed' | 'decided' | 'superseded'; decidedByName: string; decidedOn: string; meetingId: string | null; meetingTitle: string | null; supersedes?: string | null; followedBy: { taskId: string; key: string; title: string; status: string }[]; hiddenTaskCount: number; canEdit: boolean }

export const getEffort = (taskId: string) => work<TaskEffort>('GET', `/tasks/${taskId}/effort`);
export const setSchedule = (taskId: string, b: { startDate?: string; clearStart?: boolean; estimateMinutes?: number; clearEstimate?: boolean }) => work<TaskEffort>('PATCH', `/tasks/${taskId}/schedule`, b);
export const logTime = (taskId: string, minutes: number, note?: string) => work<TaskEffort>('POST', `/tasks/${taskId}/time`, { minutes, note });
export const deleteTime = (id: string) => work<void>('DELETE', `/time/${id}`);
export const getTimeline = (projectId: string) => preview<Timeline>({ tasks: [], edges: [], criticalDays: 0 }, () => work('GET', `/projects/${projectId}/timeline`));
export const getWorkload = (from: string, weeks = 4) => preview<WeekLoad[]>([], async () => asList<WeekLoad>(await work('GET', `/workload?from=${from}&weeks=${weeks}`)));
export const listGoals = (includeArchived = false) => preview<GoalSummary[]>([], async () => asList<GoalSummary>(await work('GET', includeArchived ? '/goals?includeArchived=true' : '/goals')));
export const getGoal = (id: string) => work<GoalDetail>('GET', `/goals/${id}`);
export interface GoalActivityEntry { id: string; kind: 'event' | 'update'; action: string; actorId: string | null; actorName: string; at: string; body: string; details: Record<string, unknown>; health: 'on_track' | 'at_risk' | 'off_track' | null; progress: number | null; mine: boolean }
export const goalActivity = (id: string) => preview<GoalActivityEntry[]>([], async () => asList<GoalActivityEntry>(await work('GET', `/goals/${id}/activity`)));
export const checkInGoal = (id: string, b: { health: string; body?: string }) => work<GoalActivityEntry>('POST', `/goals/${id}/updates`, b);
export const createGoal = (b: { level: string; title: string; description?: string; parentId?: string; departmentId?: string; teamId?: string; ownerId?: string; periodStart?: string; periodEnd?: string }) => work<GoalDetail>('POST', '/goals', b);
export const updateGoal = (id: string, b: Record<string, unknown>) => work<GoalDetail>('PATCH', `/goals/${id}`, b);
export const deleteGoal = (id: string) => work<void>('DELETE', `/goals/${id}`);
export const deleteKeyResult = (id: string) => work<GoalDetail>('DELETE', `/key-results/${id}`);
export const unlinkKeyResult = (id: string, type: string, linkId: string) => work<GoalDetail>('DELETE', `/key-results/${id}/links/${type}/${linkId}`);
export const addKeyResult = (goalId: string, title: string, measure: Record<string, unknown> = {}) => work<GoalDetail>('POST', `/goals/${goalId}/key-results`, { title, ...measure });
export const updateKeyResult = (id: string, b: Record<string, unknown>) => work<GoalDetail>('PATCH', `/key-results/${id}`, b);
export const linkKeyResult = (id: string, type: string, linkId: string) => work<GoalDetail>('POST', `/key-results/${id}/links`, { type, id: linkId });

export const listMeetings = (from: Date, to: Date) => preview<MeetingRef[]>([], async () => asList<MeetingRef>(await meet('GET', `?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`)));
export const meetingForEvent = (eventId: string) => meet<MeetingDetail>('GET', `/by-event/${eventId}`);
export const makeMeeting = (eventId: string) => meet<MeetingDetail>('POST', '', { eventId });
export const addAgenda = (id: string, title: string, minutes?: number, ownerId?: string) => meet<MeetingDetail>('POST', `/${id}/agenda`, { title, minutes, ownerId });
export const patchAgenda = (itemId: string, b: { done?: boolean }) => meet<MeetingDetail>('PATCH', `/agenda/${itemId}`, b);
export const deleteAgenda = (itemId: string) => meet<MeetingDetail>('DELETE', `/agenda/${itemId}`);
export const startNotes = (id: string) => meet<MeetingDetail>('POST', `/${id}/notes`, {});
export const addAction = (id: string, title: string, assigneeId?: string, dueDate?: string) => meet<MeetingDetail>('POST', `/${id}/actions`, { title, assigneeId, dueDate });
export const deleteAction = (id: string) => meet<MeetingDetail>('DELETE', `/actions/${id}`);
export const actionToTask = (actionId: string, projectId: string) => meet<MeetingDetail>('POST', `/actions/${actionId}/task`, { projectId });
export const listDecisions = (q = '') => preview<Decision[]>([], async () => asList<Decision>(await meet('GET', `/decisions${q ? `?q=${encodeURIComponent(q)}` : ''}`)));
export const createDecision = (b: { title: string; rationale?: string; status?: string; meetingId?: string; supersedes?: string }) => meet<Decision>('POST', '/decisions', b);
export const updateDecision = (id: string, b: { title?: string; rationale?: string; status?: string }) => meet<Decision>('PATCH', `/decisions/${id}`, b);

export const hours = (minutes: number) => `${Math.round((minutes / 60) * 10) / 10}h`;
export const mondayOf = (d: Date) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
