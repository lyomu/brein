/* Portfolios, project templates, risks and status reports. Shapes mirror services/api work/Portfolios and ProjectHealth. */
import { asList, makeCall, preview } from './api-call';
import type { Project } from './work';

const work = makeCall('/api/v1/work');

export type Health = 'on_track' | 'at_risk' | 'off_track';
export const HEALTH_LABEL: Record<Health, string> = { on_track: 'On track', at_risk: 'At risk', off_track: 'Off track' };

export interface PortfolioSummary { id: string; name: string; description: string; ownerId: string; ownerName: string; visibleProjects: number; hiddenProjects: number; openTasks: number; doneTasks: number; openRisks?: number; needAttention?: number; parentId?: string | null; childCount?: number }
export interface PortfolioProject { id: string; key: string; name: string; status: string; taskCount: number; doneCount: number; openRisks: number; health: Health | null; targetDate: string | null }
export interface PortfolioGoal { id: string; title: string; progress: number; archived: boolean }
export interface PortfolioDetail { portfolio: PortfolioSummary; projects: PortfolioProject[]; children?: PortfolioSummary[]; parentName?: string | null; goals?: PortfolioGoal[]; canEdit: boolean }
export interface TemplateSummary { id: string; name: string; description: string; milestoneCount: number; taskCount: number }
export interface Risk { id: string; projectId: string; title: string; description: string; likelihood: number; impact: number; score: number; status: 'open' | 'mitigating' | 'closed'; mitigation: string; ownerId: string | null; ownerName: string | null; updatedAt: string }
/** One change to a risk, newest first. `details.changes` lists edited fields as { field, from, to }. */
export interface RiskEvent { id: string; action: 'risk.created' | 'risk.updated' | 'risk.deleted'; actorName: string; at: string; details: Record<string, unknown> }
/** A saved template in full, to edit. Its author or a manager may change it. */
export interface TemplateMilestone { name: string; description: string; offsetDays: number | null }
export interface TemplateTask { title: string; description: string; priority: number; labels: string[]; parent: number | null; offsetDays: number | null }
export interface TemplateSpec { milestones: TemplateMilestone[]; tasks: TemplateTask[] }
export interface TemplateDetail { id: string; name: string; description: string; spec: TemplateSpec; authorName: string; canEdit: boolean }
export interface StatusReport { id: string; projectId: string; health: Health; summary: string; authorId: string; authorName: string; createdAt: string; milestoneProgress?: { id: string; name: string; percent: number }[] }

export const listPortfolios = () => preview<PortfolioSummary[]>([], async () => asList<PortfolioSummary>(await work('GET', '/portfolios')));
export const getPortfolio = (id: string) => work<PortfolioDetail>('GET', `/portfolios/${id}`);
export const createPortfolio = (b: { name: string; description?: string; ownerId?: string; projectIds?: string[]; parentId?: string; goalIds?: string[] }) => work<PortfolioDetail>('POST', '/portfolios', b);
export const updatePortfolio = (id: string, b: { name?: string; description?: string; ownerId?: string; parentId?: string; clearParent?: boolean; goalIds?: string[] }) => work<PortfolioDetail>('PATCH', `/portfolios/${id}`, b);
export const deletePortfolio = (id: string) => work<void>('DELETE', `/portfolios/${id}`);
export const addToPortfolio = (id: string, projectId: string) => work<PortfolioDetail>('POST', `/portfolios/${id}/projects`, { projectId });
export const removeFromPortfolio = (id: string, projectId: string) => work<PortfolioDetail>('DELETE', `/portfolios/${id}/projects/${projectId}`);

export const listTemplates = () => preview<TemplateSummary[]>([], async () => asList<TemplateSummary>(await work('GET', '/project-templates')));
export const saveAsTemplate = (projectId: string, name: string, description?: string) => work<TemplateSummary>('POST', `/projects/${projectId}/save-as-template`, { name, description });
export const getTemplate = (id: string) => work<TemplateDetail>('GET', `/project-templates/${id}`);
export const updateTemplate = (id: string, b: { name?: string; description?: string; spec?: TemplateSpec }) => work<TemplateDetail>('PATCH', `/project-templates/${id}`, b);
export const deleteTemplate = (id: string) => work<void>('DELETE', `/project-templates/${id}`);
export const startFromTemplate = (templateId: string, key: string, name: string, startDate?: string) => work<Project>('POST', `/project-templates/${templateId}/projects`, { key, name, startDate });

export const listRisks = (projectId: string) => preview<Risk[]>([], async () => asList<Risk>(await work('GET', `/projects/${projectId}/risks`)));
export const addRisk = (projectId: string, b: { title: string; likelihood: number; impact: number; description?: string; mitigation?: string; ownerId?: string }) => work<Risk>('POST', `/projects/${projectId}/risks`, b);
export const updateRisk = (id: string, b: Record<string, unknown>) => work<Risk>('PATCH', `/risks/${id}`, b);
export const deleteRisk = (id: string) => work<void>('DELETE', `/risks/${id}`);
export const riskHistory = (id: string) => work<RiskEvent[]>('GET', `/risks/${id}/history`);
export const listReports = (projectId: string) => preview<StatusReport[]>([], async () => asList<StatusReport>(await work('GET', `/projects/${projectId}/status-reports`)));
export const postReport = (projectId: string, health: Health, summary: string) => work<StatusReport>('POST', `/projects/${projectId}/status-reports`, { health, summary });
