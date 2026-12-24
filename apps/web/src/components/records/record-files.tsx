'use client';

import { useRef, useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Icon, List, ListRow, Section, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { kb } from '@/lib/chat';
import { shortDate } from '@/lib/dates';
import { addFile, deleteFile, listFiles, recordFileUrl, type FileOwner } from '@/lib/files';
import { useData } from '@/lib/use-data';

import { rows } from './parts';

/** The files kept with one record. */
export function RecordFiles({ type, id, canEdit, title = 'Files' }: { type: FileOwner; id: string; canEdit: boolean; title?: string }) {
  const files = useData(`files-${type}-${id}`, () => listFiles(type, id), []);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const all = rows(files.data);

  async function run(change: () => Promise<unknown>) {
    setBusy(true);
    try {
      await change();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      await files.reload();
    }
  }

  return (
    <Section
      title={title}
      size="card"
      actions={canEdit && (
        <>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            aria-label="Files to add"
            onChange={(e) => {
              const picked = [...(e.target.files ?? [])];
              e.target.value = '';
              void run(async () => { for (const f of picked) await addFile(type, id, f); });
            }}
          />
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => input.current?.click()}><Icon name="attach_file" size={16} /> {busy ? 'Working…' : 'Add file'}</Button>
        </>
      )}
    >
      {files.error && <p role="alert" className="text-sm text-destructive">{files.error}</p>}
      {files.data && all.length === 0 && <p className="text-sm text-muted-foreground">No files yet.</p>}
      {all.length > 0 && (
        <List>
          {all.map((f) => (
            <ListRow
              key={f.id}
              leading={<Icon name="draft" size={18} className="text-muted-foreground" />}
              title={<a href={recordFileUrl(f.id)} download={f.name} className="hover:underline">{f.name}</a>}
              detail={`${kb(f.size)} · ${f.uploadedBy}, ${shortDate(f.createdAt)}${f.scanStatus === 'unscanned' ? ' · not scanned for viruses' : ''}`}
              actions={canEdit && (
                <Button size="icon-sm" variant="ghost" disabled={busy} aria-label={`Remove ${f.name}`} onClick={() => window.confirm(`Remove “${f.name}”? It can't be brought back.`) && void run(() => deleteFile(f.id))}>
                  <Icon name="delete" size={16} />
                </Button>
              )}
            />
          ))}
        </List>
      )}
    </Section>
  );
}

/** The same files in a dialog, for records that have no page of their own. */
export function FilesDialog({ name, onClose, ...files }: { name: string; type: FileOwner; id: string; canEdit: boolean; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{name}</DialogTitle>
          <DialogDescription>Files up to 10 MB each.</DialogDescription>
        </DialogHeader>
        <RecordFiles {...files} />
      </DialogContent>
    </Dialog>
  );
}
