import { makeCall } from './api-call';

const call = makeCall('/api/v1/platform');

export type OpsRow = {
  id: string;
  slug: string;
  name: string;
  plan: string;
  status: string;
  seatLimit: number | null;
  licenceExpiresAt: string | null;
  flags: Record<string, boolean>;
  deletionRequestedAt: string | null;
  deleteAfter: string | null;
  members: number;
  tasks: number;
  aiCostMicros: number;
  aiCalls: number;
  lastActive: string | null;
  outboxPending: number;
  outboxDead: number;
  integrationsFailing: number;
};
export type OpsHealth = {
  schemaVersion: string;
  database: boolean;
  workspaces: number;
  suspended: number;
  outboxPending: number;
  outboxDead: number;
  integrationsFailing: number;
  notes: string[];
};
export type OpsFlag = { key: string; description: string };

export const platformOps = {
  rows: () => call<OpsRow[]>('GET', '/operations'),
  health: () => call<OpsHealth>('GET', '/health'),
  flags: () => call<OpsFlag[]>('GET', '/features'),
  setPlan: (id: string, b: { plan: string; seatLimit: number | null; licenceExpiresAt: string | null }) => call<void>('PUT', `/tenants/${id}/plan`, b),
  setFlags: (id: string, flags: Record<string, boolean>) => call<void>('PUT', `/tenants/${id}/features`, { flags }),
  requestDeletion: (id: string) => call<void>('POST', `/tenants/${id}/deletion`),
  cancelDeletion: (id: string) => call<void>('DELETE', `/tenants/${id}/deletion`),
  deleteNow: (id: string, confirm: string) => call<void>('POST', `/tenants/${id}/delete`, { confirm }),
};
