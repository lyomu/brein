/* AI skills and tools (orchestrator). Shapes mirror services/api orchestrator. */
import { makeCall, preview } from './api-call';

const call = makeCall('/api/v1/ai');

export interface SkillInfo { name: string; description: string; tools: string[]; maxSteps: number }
export interface ToolInfo { name: string; description: string; kind: 'READ' | 'DRAFT' | 'CHANGE' }
export interface Catalogue { skills: SkillInfo[]; tools: ToolInfo[] }
export interface RunStep { kind: string; name: string; ok: boolean; note: string | null }
export interface RunResult { skill: string; text: string; valid: boolean; problem: string | null; modelCalls: number; steps: RunStep[] }

export const getCatalogue = () => preview<Catalogue>({ skills: [], tools: [] }, () => call<Catalogue>('GET', '/skills'));
export const runSkill = (name: string, input: string) => call<RunResult>('POST', `/skills/${encodeURIComponent(name)}/run`, { input });
