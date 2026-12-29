/* The person's work queues: Inbox, Reviews and Drafts (ADR 0038). Shapes mirror services/api inbox. */
import { makeCall, preview } from './api-call';

const call = makeCall('/api/v1');

export type QueueView = 'inbox' | 'reviews' | 'drafts';
export type ItemCategory = 'task' | 'approval' | 'review' | 'mention' | 'draft';
export type ItemKind =
  | 'task'
  | 'workflow_approval'
  | 'leave'
  | 'expense'
  | 'wiki_suggestion'
  | 'mention'
  | 'mail_draft'
  | 'mail_reply_draft'
  | 'studio_draft'
  | 'wiki_draft'
  | 'agent_proposal'
  | 'task_comment'
  | 'ai_proposal';

export interface WorkItem { category: ItemCategory; kind: ItemKind; id: string; title: string; detail: string; link: string; at: string; due: string | null }
export interface QueueCounts { inbox: number; reviews: number; drafts: number }
export interface QueueResult { view: QueueView; items: WorkItem[]; counts: QueueCounts; incomplete: boolean }

const empty: QueueCounts = { inbox: 0, reviews: 0, drafts: 0 };

export const workQueue = (view: QueueView) =>
  preview<QueueResult>({ view, items: [], counts: empty, incomplete: false }, () => call<QueueResult>('GET', `/inbox?view=${view}`));
export const queueCounts = () => preview<QueueCounts>(empty, () => call<QueueCounts>('GET', '/inbox/counts'));
/** Mentions come from notifications: reading one clears it from the Inbox too. */
export const markMentionRead = (id: string) => call<void>('POST', `/notifications/${id}/read`, {});

/** Icon and label for each kind of item. */
export const KIND: Record<ItemKind, { icon: string; label: string }> = {
  task: { icon: 'check_circle', label: 'Task' },
  workflow_approval: { icon: 'approval', label: 'Workflow approval' },
  leave: { icon: 'beach_access', label: 'Leave request' },
  expense: { icon: 'payments', label: 'Expense request' },
  wiki_suggestion: { icon: 'rate_review', label: 'Suggested edit' },
  mention: { icon: 'alternate_email', label: 'Mention' },
  mail_draft: { icon: 'drafts', label: 'Mail draft' },
  mail_reply_draft: { icon: 'reply', label: 'Reply draft' },
  studio_draft: { icon: 'edit_note', label: 'Studio draft' },
  wiki_draft: { icon: 'menu_book', label: 'Wiki draft' },
  agent_proposal: { icon: 'smart_toy', label: 'AI proposal' },
  task_comment: { icon: 'assignment_ind', label: 'Comment for you' },
  ai_proposal: { icon: 'auto_awesome', label: 'AI proposal' },
};
