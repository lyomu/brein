/* Task tools and engineering planning. Shapes mirror services/api work (TaskExtras, Engineering, CodeLinks). */
import { asList, makeCall, preview } from './api-call';

const work = makeCall('/api/v1/work');

export interface BacklogItem { id: string; key: string; title: string; kind: 'task' | 'story' | 'bug' | 'epic'; severity: string | null; priority: number; statusKind: string; sprintId: string | null; releaseId: string | null; epicId: string | null; epicKey: string | null }
export interface Sprint { id: string; name: string; goal: string; startsOn: string | null; endsOn: string | null; status: 'planned' | 'active' | 'completed'; taskCount: number; doneCount: number }
export interface Release { id: string; name: string; releasedOn: string | null; status: 'planned' | 'released'; taskCount: number; doneCount: number }
export interface Backlog { items: BacklogItem[]; sprints: Sprint[]; releases: Release[] }
export interface ChecklistItem { id: string; text: string; done: boolean }
export interface FieldValue { fieldId: string; name: string; type: string; value: string | null }
export interface Repo { id: string; provider: 'github' | 'gitlab'; repo: string; secret: string | null }
export interface CodeLink { id: string; provider: string; kind: string; url: string; title: string; state: string }

const empty: Backlog = { items: [], sprints: [], releases: [] };
export const getBacklog = (projectId: string) => preview<Backlog>(empty, () => work('GET', `/projects/${projectId}/backlog`));
export const classify = (taskId: string, b: Record<string, unknown>) => work<Backlog>('PATCH', `/tasks/${taskId}/classify`, b);
export const createSprint = (projectId: string, name: string, goal?: string) => work<Backlog>('POST', `/projects/${projectId}/sprints`, { name, goal });
export const setSprintStatus = (id: string, status: string) => work<Backlog>('PATCH', `/sprints/${id}`, { status });
export const assignSprint = (taskId: string, id: string | null) => work<Backlog>('PUT', `/tasks/${taskId}/sprint`, { id });
export const createRelease = (projectId: string, name: string) => work<Backlog>('POST', `/projects/${projectId}/releases`, { name });
export const markReleased = (id: string) => work<Backlog>('POST', `/releases/${id}/release`, {});
export const assignRelease = (taskId: string, id: string | null) => work<Backlog>('PUT', `/tasks/${taskId}/release`, { id });
export const bulk = (b: { taskIds: string[]; status?: string; priority?: number; addLabel?: string; sprintId?: string; delete?: boolean }) =>
  work<{ changed: number; skipped: number }>('POST', '/tasks/bulk', b);

export const getChecklist = async (taskId: string) => asList<ChecklistItem>(await work('GET', `/tasks/${taskId}/checklist`));
export const addChecklist = (taskId: string, text: string) => work<ChecklistItem[]>('POST', `/tasks/${taskId}/checklist`, { text });
export const tickChecklist = (id: string, done: boolean) => work<ChecklistItem[]>('PATCH', `/checklist/${id}`, { done });
export const deleteChecklist = (id: string) => work<ChecklistItem[]>('DELETE', `/checklist/${id}`);
export const getFieldValues = async (taskId: string) => asList<FieldValue>(await work('GET', `/tasks/${taskId}/fields`));
export interface CustomField { id: string; name: string; type: 'text' | 'number' | 'date' | 'select'; options: string[] }
export const listFields = async (projectId: string) => asList<CustomField>(await work('GET', `/projects/${projectId}/fields`));
export const addField = (projectId: string, b: { name: string; type: CustomField['type']; options?: string[] }) => work<CustomField[]>('POST', `/projects/${projectId}/fields`, b);
export const setFieldValue = (taskId: string, fieldId: string, value: string) => work<FieldValue[]>('PUT', `/tasks/${taskId}/fields/${fieldId}`, { value });
export const getRepeat = (taskId: string) => work<{ freq: string; interval: number }>('GET', `/tasks/${taskId}/repeat`);
export const setRepeat = (taskId: string, freq: string, interval: number) => work<{ freq: string; interval: number }>('PUT', `/tasks/${taskId}/repeat`, { freq, interval });
export const getRepos = async (projectId: string) => asList<Repo>(await work('GET', `/projects/${projectId}/repos`));
export const connectRepo = (projectId: string, provider: string, repo: string) => work<Repo>('POST', `/projects/${projectId}/repos`, { provider, repo });
export const getCodeLinks = async (taskId: string) => asList<CodeLink>(await work('GET', `/tasks/${taskId}/code`));
