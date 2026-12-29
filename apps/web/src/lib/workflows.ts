/* Workflows: versioned graphs of steps (ADR 0042). Shapes come from services/api automation. */
import type { Schema } from '@company-brain/api-client';

import { asList, makeCall, preview } from './api-call';
import { apiUrl } from './company';

const call = makeCall('/api/v1/automation');

export type Workflow = Schema<'Rule'>;
export type WorkflowRun = Schema<'Run'>;
export type WorkflowApproval = Schema<'Approval'>;
export type Graph = Schema<'Graph'>;
export type Step = Schema<'Step'>;
export type StepType = Step['type'];
export type Problem = Schema<'Problem'>;
export type GraphView = Schema<'GraphView'>;
export type Schedule = Schema<'Schedule'>;
export type Catalog = Schema<'Catalog'>;
export type WorkflowVersion = Schema<'Version'>;
export type Trigger = Workflow['trigger'];

export const listWorkflows = () => preview<Workflow[]>([], async () => asList<Workflow>(await call('GET', '/rules')));
export const getWorkflow = (id: string) => call<Workflow>('GET', `/rules/${id}`);
export const createWorkflow = (b: { name: string; trigger: Trigger; schedule?: Schedule; graph: Graph; draft: boolean }) => call<Workflow>('POST', '/rules', b);
export const updateWorkflow = (id: string, b: { name?: string; enabled?: boolean; trigger?: Trigger; schedule?: Schedule }) => call<Workflow>('PATCH', `/rules/${id}`, b);
export const deleteWorkflow = (id: string) => call<void>('DELETE', `/rules/${id}`);
export const getCatalog = () => call<Catalog>('GET', '/catalog');
export const getGraph = (id: string, version?: number) => call<GraphView>('GET', `/rules/${id}/graph${version ? `?version=${version}` : ''}`);
export const saveDraft = (id: string, graph: Graph) => call<GraphView>('PUT', `/rules/${id}/draft`, { graph });
export const discardDraft = (id: string) => call<void>('DELETE', `/rules/${id}/draft`);
export const publishWorkflow = (id: string) => call<Workflow>('POST', `/rules/${id}/publish`);
export const listVersions = (id: string) => preview<WorkflowVersion[]>([], async () => asList<WorkflowVersion>(await call('GET', `/rules/${id}/versions`)));
export const restoreVersion = (id: string, version: number) => call<GraphView>('POST', `/rules/${id}/versions/${version}/restore`);
export const runWorkflow = (id: string) => call<WorkflowRun>('POST', `/rules/${id}/run`, {});
export const listRuns = (ruleId?: string) => preview<WorkflowRun[]>([], async () => asList<WorkflowRun>(await call('GET', `/runs${ruleId ? `?ruleId=${ruleId}` : ''}`)));
export const cancelRun = (id: string) => call<WorkflowRun>('POST', `/runs/${id}/cancel`);
export const listApprovals = () => preview<WorkflowApproval[]>([], async () => asList<WorkflowApproval>(await call('GET', '/approvals')));
export const decideApproval = (id: string, approve: boolean, comment?: string) => call<WorkflowApproval>('POST', `/approvals/${id}`, { approve, comment });

export const webhookUrl = (w: Workflow) => (w.webhookToken ? `${typeof window === 'undefined' ? '' : window.location.origin}${apiUrl(`/api/v1/webhooks/automation/${w.id}/${w.webhookToken}`)}` : null);
