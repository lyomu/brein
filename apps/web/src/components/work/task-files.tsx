'use client';

import { useState } from 'react';
import { Button, cn, Icon, toast, Tooltip, TooltipContent, TooltipTrigger } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { kb } from '@/lib/chat';
import { shortDate } from '@/lib/dates';
import { addFile, deleteFile, listFiles, MAX_FILE_BYTES, recordFileUrl, type RecordFile } from '@/lib/files';
import { useData } from '@/lib/use-data';
import { apiUrl } from '@/lib/company';
import { pictureUrl } from '@/lib/work-editor';

const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
export const isPicture = (f: Pick<RecordFile, 'contentType'>) => PICTURE_TYPES.includes(f.contentType);

const ICONS: [RegExp, string][] = [
  [/pdf/, 'picture_as_pdf'],
  [/sheet|excel|csv/, 'table_chart'],
  [/word|document|text/, 'description'],
  [/zip|compressed|tar/, 'folder_zip'],
  [/video/, 'movie'],
  [/audio/, 'audio_file'],
];
const iconFor = (type: string) => ICONS.find(([re]) => re.test(type))?.[1] ?? 'draft';

/** A task's files, and uploading more. */
export function useTaskFiles(taskId: string) {
  const files = useData(`files-task-${taskId}`, () => listFiles('task', taskId), [] as RecordFile[]);
  const [busy, setBusy] = useState(0);
  async function upload(picked: File[]): Promise<RecordFile[]> {
    const done: RecordFile[] = [];
    setBusy((n) => n + picked.length);
    for (const f of picked) {
      try {
        if (f.size > MAX_FILE_BYTES) throw new Error(`${f.name} is larger than 10 MB.`);
        done.push(await addFile('task', taskId, f));
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        setBusy((n) => n - 1);
      }
    }
    await files.reload();
    return done;
  }
  return { files: Array.isArray(files.data) ? files.data : [], loaded: files.data !== null, reload: files.reload, upload, uploading: busy };
}

/** The attachments grid: pictures as thumbnails, other files as cards. Drop files anywhere on it to add them. */
export function TaskFiles({ files, uploading, editable, onUpload, onRemoved }: {
  files: RecordFile[];
  uploading: number;
  editable: boolean;
  onUpload: (files: File[]) => void;
  onRemoved: () => Promise<void>;
}) {
  const [over, setOver] = useState(false);
  async function remove(f: RecordFile) {
    if (!window.confirm(`Remove “${f.name}”? It can't be brought back.`)) return;
    try {
      await deleteFile(f.id);
      await onRemoved();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  if (files.length === 0 && uploading === 0) return null;
  return (
    <section
      aria-label={`Attachments, ${files.length}`}
      onDragOver={(e) => {
        if (!editable || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        setOver(false);
        const picked = [...e.dataTransfer.files];
        if (picked.length) onUpload(picked);
      }}
      className={cn('rounded-lg', over && 'ring-2 ring-ring')}
    >
      <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
        Attachments <span className="text-xs font-normal text-muted-foreground">{files.length}</span>
      </h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2">
        {files.map((f) => (
          <li key={f.id} className="group relative overflow-hidden rounded-md border border-border bg-card">
            <a href={recordFileUrl(f.id)} download={f.name} className="block focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <div className="flex h-24 items-center justify-center bg-secondary/60">
                {isPicture(f) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={apiUrl(pictureUrl(f.id))} alt="" loading="lazy" className="size-full object-cover" />
                ) : (
                  <Icon name={iconFor(f.contentType)} size={32} className="text-muted-foreground" />
                )}
              </div>
              <div className="px-2 py-1.5">
                <p className="truncate text-xs font-medium text-foreground" title={f.name}>{f.name}</p>
                <p className="truncate text-2xs text-muted-foreground">
                  {kb(f.size)} · {shortDate(f.createdAt)}
                  {f.scanStatus === 'unscanned' && ' · not scanned'}
                </p>
              </div>
            </a>
            {editable && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button size="icon-sm" variant="secondary" aria-label={`Remove ${f.name}`} onClick={() => void remove(f)}
                    className="absolute top-1 right-1 opacity-0 touch:opacity-100 group-hover:opacity-100 focus-visible:opacity-100">
                    <Icon name="delete" size={16} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Remove</TooltipContent>
              </Tooltip>
            )}
          </li>
        ))}
        {uploading > 0 && (
          <li role="status" className="flex h-[8.5rem] items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
            Uploading {uploading}…
          </li>
        )}
      </ul>
    </section>
  );
}
