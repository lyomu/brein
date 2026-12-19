/* The audit log: who did what, newest first. Shapes mirror services/api audit. */
import { asList, makeCall, preview } from './api-call';

const call = makeCall('/api/v1');

export interface AuditEntry {
  id: string;
  occurredAt: string;
  actorType: 'user' | 'platform' | 'system' | string;
  actorName: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: string;
}

export const PAGE = 50;

export function listAudit(opts: { action?: string; actor?: string; before?: string }): Promise<AuditEntry[]> {
  const q = new URLSearchParams({ limit: String(PAGE) });
  if (opts.action?.trim()) q.set('action', opts.action.trim());
  if (opts.actor?.trim()) q.set('actor', opts.actor.trim());
  if (opts.before) q.set('before', opts.before);
  return preview<AuditEntry[]>([], async () => asList<AuditEntry>(await call('GET', `/audit?${q}`)));
}
