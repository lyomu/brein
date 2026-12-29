import { makeCall } from './api-call';
import type { AssistantTurn } from './assistant';

const call = makeCall('/api/v1');

/** One field of a proposed change, as the card shows it. Ids aren't editable; ask again to change the record. */
export interface ProposalField {
  key: string;
  label: string;
  value: string;
  display: string | null;
  editable: boolean;
  multiline: boolean;
}

/** Someone a change reaches. `outside`: not a member of this workspace. */
export interface ProposalRecipient {
  name: string;
  address: string | null;
  outside: boolean;
}

export interface ProposalStep {
  id: string;
  position: number;
  tool: string;
  title: string;
  fields: ProposalField[];
  included: boolean;
  status: 'waiting' | 'done' | 'failed' | 'skipped' | 'unknown';
  outcome: string | null;
  link: string | null;
  undo: { kind: string; id: string } | null;
  canUndo: boolean;
  recipients: ProposalRecipient[];
  /** Such as that a sent message can't be taken back. */
  warning: string | null;
  /** The full text the step will save, such as a client document filled from its template. */
  preview?: string | null;
}

export interface ProposalApprover {
  position: number;
  /** Null for an owner's turn nobody has decided yet. */
  name: string | null;
  reason: string;
  decision: 'approved' | 'rejected' | null;
  decidedAt: string | null;
  comment: string | null;
  current: boolean;
}

/** A change the AI proposed, waiting for people's approval (ADR 0054). */
export interface Proposal {
  id: string;
  source: 'assistant' | 'agent';
  askerId: string;
  askerName: string;
  agentId: string | null;
  agentName: string | null;
  runId: string | null;
  conversationId: string | null;
  summary: string;
  status: 'waiting' | 'running' | 'unknown' | 'done' | 'failed' | 'rejected' | 'expired' | 'withdrawn';
  version: number;
  steps: ProposalStep[];
  approvals: ProposalApprover[];
  canEdit: boolean;
  canDecide: boolean;
  canWithdraw: boolean;
  canFinish: boolean;
  waitingForMe: boolean;
  outcome: string | null;
  createdAt: string;
  expiresAt: string;
  finishedAt: string | null;
  /** It sends to people outside the company: approving needs `confirmOutside`. */
  outside: boolean;
}

export interface StepEdit {
  position: number;
  input: Record<string, string>;
  included: boolean;
}

export const getProposal = (id: string) => call<Proposal>('GET', `/ai/proposals/${encodeURIComponent(id)}`);
export const listProposals = (list: 'mine' | 'reviews' | 'agents' | 'open') => call<Proposal[]>('GET', `/ai/proposals?list=${list}`);
export const editProposal = (id: string, version: number, steps: StepEdit[]) =>
  call<Proposal>('PUT', `/ai/proposals/${encodeURIComponent(id)}`, { version, steps });
export const decideProposal = (id: string, approve: boolean, version: number, comment?: string, confirmOutside = false) =>
  call<Proposal>('POST', `/ai/proposals/${encodeURIComponent(id)}/decision`, { approve, version, comment: comment || null, confirmOutside });
export const withdrawProposal = (id: string) => call<Proposal>('POST', `/ai/proposals/${encodeURIComponent(id)}/withdraw`, {});
export const finishProposal = (id: string) => call<Proposal>('POST', `/ai/proposals/${encodeURIComponent(id)}/finish`, {});

/** What an action request led to: the reply, and the card when the AI proposed changes. */
export interface ActOutcome {
  conversationId: string;
  text: string;
  proposal: Proposal | null;
}

/** context: the record open on the page; the server checks it again and never trusts it. */
export const askToAct = (request: string, history: AssistantTurn[], conversationId: string | null, context?: PageRef | null) =>
  call<ActOutcome>('POST', '/assistant/act', { request, history, conversationId, contextKind: context?.kind ?? null, contextId: context?.id ?? null });

// ---- Ask AI from any page (AA-3)
export type PageKind = 'project' | 'task' | 'customer' | 'contract' | 'quote' | 'page';
export interface PageRef { kind: PageKind; id: string }
export interface PageSuggestion { tool: string; label: string; prompt: string }
export interface PageView { kind: PageKind | null; id: string | null; title: string | null; suggestions: PageSuggestion[] }

const ROUTES: [RegExp, PageKind][] = [
  [/^\/work\/projects\/([0-9a-f-]{36})(?:\/|$)/i, 'project'],
  [/^\/work\/tasks\/([A-Za-z][A-Za-z0-9]*-\d+)(?:\/|$)/, 'task'],
  [/^\/operations\/crm\/contracts\/([0-9a-f-]{36})(?:\/|$)/i, 'contract'],
  [/^\/operations\/crm\/quotes\/([0-9a-f-]{36})(?:\/|$)/i, 'quote'],
  [/^\/operations\/crm\/([0-9a-f-]{36})(?:\/|$)/i, 'customer'],
  [/^\/knowledge\/wiki\/([0-9a-f-]{36})(?:\/|$)/i, 'page'],
];

/** The record a page shows, from its address without the company; null on pages that show no one record. */
export function pageRef(path: string): PageRef | null {
  for (const [re, kind] of ROUTES) {
    const m = re.exec(path);
    if (m?.[1]) return { kind, id: m[1] };
  }
  return null;
}

export const getPageView = (ref: PageRef | null) =>
  call<PageView>('GET', ref ? `/assistant/page?kind=${ref.kind}&id=${encodeURIComponent(ref.id)}` : '/assistant/page');
