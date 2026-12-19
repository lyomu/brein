/* AI agents, their runs and approvals. Shapes mirror services/api agents. */
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1/agents');

export interface Agent {
  id: string; name: string; role: string; purpose: string; instructions: string; tools: string[];
  actionLevel: 1 | 2; shared: boolean; scheduleHours: number | null; dailyRunLimit: number; maxSteps: number;
  delegates: string[]; status: 'active' | 'paused'; ownerId: string; ownerName: string; runsToday: number; createdAt: string;
}
export interface AgentSettings {
  name?: string; role?: string; purpose?: string; instructions?: string; tools?: string[]; actionLevel?: number; shared?: boolean;
  scheduleHours?: number; clearSchedule?: boolean; dailyRunLimit?: number; maxSteps?: number; delegates?: string[]; status?: string;
}
export interface AgentRunStep { kind: string; name: string; ok: boolean; note: string | null }
export interface AgentRun {
  id: string; agentId: string; agentName: string; parentRunId: string | null; depth: number; trigger: string; actingName: string; input: string;
  status: 'queued' | 'running' | 'ok' | 'invalid' | 'failed' | 'stopped'; result: string; problem: string | null; modelCalls: number;
  steps: AgentRunStep[]; proposals: number; createdAt: string; finishedAt: string | null;
}
export interface AgentStats { agentId: string; runs: number; succeeded: number; invalid: number; failed: number; stopped: number; averageModelCalls: number; proposals: number; approved: number; rejected: number; pending: number }
export interface Proposal {
  id: string; agentId: string; agentName: string; runId: string; tool: string; input: Record<string, unknown>; summary: string;
  status: 'pending' | 'approved' | 'rejected' | 'failed' | 'expired'; decidedByName: string | null; decidedAt: string | null; comment: string | null;
  outcome: string | null; createdAt: string; expiresAt: string; canDecide: boolean;
}

export const listAgents = () => preview<Agent[]>([], async () => asList<Agent>(await call('GET', '')));
export const createAgent = (s: AgentSettings) => call<Agent>('POST', '', s);
export const updateAgent = (id: string, s: AgentSettings) => call<Agent>('PATCH', `/${id}`, s);
export const deleteAgent = (id: string) => call<void>('DELETE', `/${id}`);
export const runAgent = (id: string, input: string) => call<AgentRun>('POST', `/${id}/run`, { input });
export const agentRuns = (id: string) => preview<AgentRun[]>([], async () => asList<AgentRun>(await call('GET', `/${id}/runs`)));
export const agentStats = (id: string) => call<AgentStats>('GET', `/${id}/stats`);
export const listProposals = () => preview<Proposal[]>([], async () => asList<Proposal>(await call('GET', '/approvals')));
export const decideProposal = (id: string, approve: boolean, comment?: string) => call<Proposal>('POST', `/approvals/${id}/decision`, { approve, comment });
