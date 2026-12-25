import type { Schema } from '@company-brain/api-client';

import { makeCall } from './api-call';

/* Platform console, stage 6 (ADR 0043): revenue, licences and installs, releases, this install's check-in, custom domains. */
const call = makeCall('/api/v1/platform');

export type RevenueView = Schema<'RevenueView'>;
export type RevenueMonth = Schema<'RevenueMonth'>;
export type LicenceRow = Schema<'LicenceRow'>;
export type LicenceRecorded = Schema<'LicenceRecorded'>;
export type InstallRow = Schema<'InstallRow'>;
export type ReleaseRow = Schema<'ReleaseRow'>;
export type InstallStatus = Schema<'InstallStatus'>;
export type DomainRow = Schema<'DomainRow'>;

export const extensions = {
  revenue: (months: number) => call<RevenueView>('GET', `/revenue?months=${months}`),
  licences: () => call<LicenceRow[]>('GET', '/licences'),
  recordLicence: (licence: string, notes: string, reason: string) => call<LicenceRecorded>('POST', '/licences', { licence, notes, reason }),
  retireLicence: (id: string, reason: string) => call<void>('POST', `/licences/${id}/retire`, { reason }),
  installs: () => call<InstallRow[]>('GET', '/installs'),
  releases: () => call<ReleaseRow[]>('GET', '/releases'),
  publishRelease: (version: string, notes: string, reason: string) => call<ReleaseRow>('POST', '/releases', { version, notes, reason }),
  install: () => call<InstallStatus>('GET', '/install'),
  checkInNow: () => call<InstallStatus>('POST', '/install/check-in'),
  domains: (id: string) => call<DomainRow[]>('GET', `/workspaces/${id}/domains`),
  addDomain: (id: string, domain: string, reason: string) => call<DomainRow>('POST', `/workspaces/${id}/domains`, { domain, reason }),
  checkDomain: (id: string, domainId: string) => call<DomainRow>('POST', `/workspaces/${id}/domains/${domainId}/check`),
  removeDomain: (id: string, domainId: string, reason: string) => call<void>('POST', `/workspaces/${id}/domains/${domainId}/remove`, { reason }),
};

export const percent = (rate: number | null | undefined) => (rate == null ? '—' : `${(rate * 100).toFixed(1)}%`);

/** "2026-12" as "Dec 2026". */
export const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
