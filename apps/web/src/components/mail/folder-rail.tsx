'use client';

import Link from '@/lib/nav';
import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Icon,
  Label,
  Textarea,
  cn,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { setSignature, type Mailbox } from '@/lib/mail';

export const FOLDERS = [
  { id: 'inbox', label: 'Inbox', icon: 'inbox' },
  { id: 'starred', label: 'Starred', icon: 'star' },
  { id: 'drafts', label: 'Drafts', icon: 'draft' },
  { id: 'sent', label: 'Sent', icon: 'send' },
  { id: 'outgoing', label: 'Outgoing', icon: 'schedule_send' },
  { id: 'archive', label: 'Archive', icon: 'archive' },
  { id: 'junk', label: 'Junk', icon: 'report' },
  { id: 'trash', label: 'Trash', icon: 'delete' },
  { id: 'all', label: 'All mail', icon: 'all_inbox' },
] as const;

export type FolderId = (typeof FOLDERS)[number]['id'];

/** Which count a folder shows: unread for mail folders, the total for drafts and messages still going out. */
function countFor(id: FolderId, counts: Record<string, number>): number {
  if (id === 'all' || id === 'sent') return 0;
  return counts[id] ?? 0;
}

/** Mailbox switcher, Compose and the folders with their counts. */
export function FolderRail({
  boxes,
  box,
  folder,
  counts,
  onBox,
  onFolder,
  onCompose,
  onShortcuts,
  onSignatureSaved,
  className,
}: {
  boxes: Mailbox[];
  box: Mailbox | undefined;
  folder: FolderId;
  counts: Record<string, number>;
  onBox: (id: string) => void;
  onFolder: (id: FolderId) => void;
  onCompose: () => void;
  onShortcuts: () => void;
  onSignatureSaved: () => void;
  className?: string;
}) {
  const [signatureOpen, setSignatureOpen] = useState(false);
  return (
    <nav aria-label="Mail folders" className={cn('flex min-h-0 flex-col gap-3 overflow-y-auto border-r border-border bg-sidebar p-3', className)}>
      <Button size="lg" className="w-full justify-start rounded-xl shadow-md" onClick={onCompose}>
        <Icon name="edit" size={20} />
        Compose
      </Button>
      {boxes.length > 1 ? (
        <div>
          <Label htmlFor="mail-box" className="sr-only">Mailbox</Label>
          <Dropdown id="mail-box" aria-label="Mailbox" size="sm" value={box?.id ?? ''} onChange={onBox}
            options={boxes.map((b) => ({ value: b.id, label: `${b.address}${b.kind === 'shared' ? ' (shared)' : ''}` }))} />
        </div>
      ) : box && <p className="truncate px-2 text-xs text-muted-foreground" title={box.address}>{box.address}</p>}
      {box?.health === 'needs_attention' && (
        <p role="status" className="flex gap-1.5 rounded-md bg-destructive-subtle px-2 py-1.5 text-xs text-destructive-subtle-foreground">
          <Icon name="error" size={16} />
          <span>Needs attention: {box.healthDetail}</span>
        </p>
      )}
      <ul className="space-y-0.5">
        {FOLDERS.map((f) => {
          const n = countFor(f.id, counts);
          const selected = folder === f.id;
          return (
            <li key={f.id}>
              <button
                type="button"
                aria-current={selected ? 'page' : undefined}
                onClick={() => onFolder(f.id)}
                className={cn(
                  'flex h-9 w-full items-center gap-3 rounded-full px-3 text-sm',
                  selected ? 'bg-primary-subtle font-semibold text-primary-subtle-foreground' : 'text-body hover:bg-muted',
                )}
              >
                <Icon name={f.icon} filled={selected} size={20} />
                <span className="flex-1 text-left">{f.label}</span>
                {n > 0 && (
                  <span className={cn('text-xs tabular-nums', f.id === 'inbox' || selected ? 'font-semibold' : 'text-muted-foreground')}>
                    <span className="sr-only">, </span>{n > 999 ? '999+' : n}<span className="sr-only">{f.id === 'drafts' || f.id === 'outgoing' ? '' : ' unread'}</span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto space-y-0.5 border-t border-border pt-2">
        {box?.canManage && (
          <button type="button" onClick={() => setSignatureOpen(true)} className="flex h-8 w-full items-center gap-3 rounded-full px-3 text-sm text-body hover:bg-muted">
            <Icon name="signature" size={18} />Signature
          </button>
        )}
        <button type="button" onClick={onShortcuts} className="flex h-8 w-full items-center gap-3 rounded-full px-3 text-sm text-body hover:bg-muted">
          <Icon name="keyboard" size={18} />Keyboard shortcuts
        </button>
        <Link href="/admin/mail" className="flex h-8 w-full items-center gap-3 rounded-full px-3 text-sm text-body hover:bg-muted">
          <Icon name="mark_email_read" size={18} />Mail setup
        </Link>
      </div>
      {box && <SignatureDialog open={signatureOpen} onOpenChange={setSignatureOpen} box={box} onSaved={onSignatureSaved} />}
    </nav>
  );
}

function SignatureDialog({ open, onOpenChange, box, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; box: Mailbox; onSaved: () => void }) {
  const [text, setText] = useState(box.signature);
  const [saving, setSaving] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await setSignature(box.id, text);
      toast('Signature saved.');
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={(v) => { if (v) setText(box.signature); onOpenChange(v); }}>
      <DialogContent>
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>Signature</DialogTitle>
            <DialogDescription>Added under every message sent from {box.address}.</DialogDescription>
          </DialogHeader>
          <Label htmlFor="mail-signature" className="sr-only">Signature</Label>
          <Textarea id="mail-signature" rows={6} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className="my-4"
            placeholder={'Amara Okafor\nHead of Operations'} />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
