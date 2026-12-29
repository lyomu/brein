/* Custom and scheduled reports. Shapes mirror services/api insights/Reports. */
import { asList, makeCall, preview } from './api-call';
import { apiUrl } from './company';

const call = makeCall('/api/v1/insights/reports');

export interface DatasetInfo { key: string; label: string; groups: string[]; measures: string[]; hasDates: boolean }
export interface Report { id: string; name: string; dataset: string; groupBy: string; measure: string; fromDate: string | null; toDate: string | null; mine: boolean; shared: boolean; schedule: string | null }
export interface ReportResult { name: string; groupBy: string; measure: string; rows: { label: string; value: number }[] }

export const catalogue = () => preview<DatasetInfo[]>([], async () => asList<DatasetInfo>(await call('GET', '/catalogue')));
export const reports = () => preview<Report[]>([], async () => asList<Report>(await call('GET', '')));
export const createReport = (b: { name: string; dataset: string; groupBy: string; measure: string; shared: boolean }) => call<Report>('POST', '', b);
export const deleteReport = (id: string) => call<void>('DELETE', `/${id}`);
export const runReport = (id: string) => call<ReportResult>('GET', `/${id}/run`);
export const scheduleReport = (id: string, frequency: string) => call<Report>('PUT', `/${id}/schedule`, { frequency });
export const exportUrl = (id: string) => apiUrl(`/api/v1/insights/reports/${id}/export`);
