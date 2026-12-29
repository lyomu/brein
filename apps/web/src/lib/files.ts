/* Files kept with a business record. Shapes come from services/api files. */
import type { Schema } from '@company-brain/api-client';

import { ApiError } from './api';
import { asList, makeCall, preview } from './api-call';
import { csrfToken } from './assistant';
import { apiUrl } from '@/lib/company';

const files = makeCall('/api/v1/files');

export type RecordFile = Schema<'RecordFile'>;
export type FileOwner = 'vendor' | 'invoice' | 'order' | 'customer' | 'contract' | 'asset' | 'expense' | 'task' | 'request' | 'person' | 'person_photo' | 'wiki_page';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const listFiles = (type: FileOwner, id: string) => preview<RecordFile[]>([], async () => asList<RecordFile>(await files('GET', `/on/${type}/${id}`)));
export const deleteFile = (id: string) => files<void>('DELETE', `/${id}`);
export const recordFileUrl = (id: string) => apiUrl(`/api/v1/files/${id}`);

/** The file's bytes are the request body. Answers with the file as stored. */
export async function addFile(type: FileOwner, id: string, file: File): Promise<RecordFile> {
  if (file.size > MAX_FILE_BYTES) throw new ApiError(400, 'file_too_large', `${file.name} is larger than 10 MB.`);
  const token = await csrfToken();
  const query = new URLSearchParams({ name: file.name, ...(file.type ? { contentType: file.type } : {}) });
  const r = await fetch(apiUrl(`/api/v1/files/on/${type}/${id}?${query}`), {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/octet-stream', ...(token ? { 'x-xsrf-token': token } : {}) },
    body: file,
  });
  if (r.ok) return (await r.json()) as RecordFile;
  const problem = (await r.json().catch(() => ({}))) as { code?: string; detail?: string };
  throw new ApiError(r.status, problem.code ?? 'error', problem.detail ?? 'The file did not upload.');
}
