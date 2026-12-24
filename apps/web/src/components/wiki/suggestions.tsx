'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Heading, Icon, Textarea, toast } from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { timeAgo } from '@/components/notifications/notification-bell';
import { errorMessage } from '@/lib/api';
import { addSuggestion, decideSuggestion, withdrawSuggestion, type Suggestion } from '@/lib/wiki/social';

/** The small card where someone writes what they would change the selected text to. */
export function SuggestCard({
  pageId,
  original,
  onDone,
  onClose,
}: {
  pageId: string;
  original: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const [proposed, setProposed] = useState(original);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => card.current?.focus(), []);

  async function send() {
    setBusy(true);
    try {
      await addSuggestion(pageId, original, proposed.trim(), note.trim());
      toast.success('Suggestion sent.');
      onDone();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div
      ref={card}
      role="dialog"
      aria-label="Suggest an edit"
      tabIndex={-1}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
      className="fixed right-4 bottom-4 z-50 w-96 max-w-[calc(100vw-2rem)] space-y-2 rounded-lg border border-border bg-popover p-3 text-xs text-popover-foreground shadow-overlay focus:outline-none"
    >
      <div className="flex items-center gap-1.5">
        <Icon name="edit_note" size={16} className="text-muted-foreground" />
        <p className="flex-1 font-semibold">Suggest an edit</p>
        <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={16} />
        </Button>
      </div>
      <blockquote className="max-h-20 overflow-y-auto border-l-2 border-border pl-2 text-muted-foreground line-through">{original}</blockquote>
      <Textarea aria-label="Your suggestion" value={proposed} maxLength={4000} rows={4} onChange={(e) => setProposed(e.target.value)} />
      <Textarea aria-label="Why (optional)" placeholder="Why? (optional)" value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} />
      <div className="flex justify-end gap-1.5">
        <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button size="sm" disabled={busy || proposed.trim() === original.trim()} onClick={() => void send()}>
          Suggest
        </Button>
      </div>
    </div>
  );
}

/** The open suggestions on a page, with Accept and Reject for editors. */
export function SuggestionList({
  suggestions,
  canDecide,
  meId,
  onAccept,
  onChanged,
}: {
  suggestions: Suggestion[];
  canDecide: boolean;
  meId: string;
  /** Applies the change through the editor; false when the text has moved, so nothing is accepted. */
  onAccept: (s: Suggestion) => boolean;
  onChanged: () => void;
}) {
  const open = suggestions.filter((s) => s.status === 'open');
  if (open.length === 0) return null;

  async function run(call: () => Promise<unknown>) {
    try {
      await call();
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function accept(s: Suggestion) {
    if (!onAccept(s)) {
      toast.error('That text has changed or moved on the page, so the suggestion was not applied.');
      return;
    }
    await run(() => decideSuggestion(s.id, true));
  }

  return (
    <section aria-label="Suggested edits" className="space-y-2">
      <Heading size="card" className="text-muted-foreground">Suggested edits ({open.length})</Heading>
      <ul className="space-y-2">
        {open.map((s) => (
          <li key={s.id} className="space-y-1.5 rounded-lg border border-border bg-card p-3">
            <div className="flex items-center gap-2 text-xs">
              <PersonAvatar membershipId={s.authorId} name={s.authorName} size="sm" />
              <span className="font-semibold text-foreground">{s.authorName}</span>
              <span className="text-muted-foreground">{timeAgo(s.createdAt)}</span>
            </div>
            <p className="text-xs text-muted-foreground line-through">{s.original}</p>
            <p className="text-sm whitespace-pre-wrap text-foreground">{s.proposed || '(delete this text)'}</p>
            {s.note && <p className="text-xs text-muted-foreground">{s.note}</p>}
            <div className="flex gap-1.5">
              {canDecide && (
                <>
                  <Button size="sm" onClick={() => void accept(s)}>Accept</Button>
                  <Button size="sm" variant="outline" onClick={() => void run(() => decideSuggestion(s.id, false))}>Reject</Button>
                </>
              )}
              {s.authorId === meId && (
                <Button size="sm" variant="ghost" onClick={() => void run(() => withdrawSuggestion(s.id))}>Withdraw</Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
