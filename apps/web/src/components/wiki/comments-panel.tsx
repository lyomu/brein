'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  EmptyState,
  Icon,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { PersonAvatar } from '@/components/people/person-avatar';
import { timeAgo } from '@/components/notifications/notification-bell';
import { client, errorMessage, unwrap, type WikiComment } from '@/lib/api';
import { PREVIEW } from '@/lib/host';
import { useMe } from '@/lib/session';
import type { Reaction, Suggestion } from '@/lib/wiki/social';

import { ReactionBar } from './reactions';
import { SuggestionList } from './suggestions';

/** Comment threads on a page. Select text first to comment on it. */
export function CommentsPanel({
  open,
  onClose,
  pageId,
  canComment,
  isOwner,
  version,
  quote,
  reactions = [],
  onReactionsChanged = () => {},
  suggestions = [],
  canDecide = false,
  onAcceptSuggestion = () => false,
  onSuggestionsChanged = () => {},
}: {
  open: boolean;
  onClose: () => void;
  pageId: string;
  canComment: boolean;
  isOwner: boolean;
  /** Bumped when someone else changes the comments, to reload. */
  version: number;
  /** The text selected in the page right now. */
  quote: () => string;
  reactions?: Reaction[];
  onReactionsChanged?: () => void;
  suggestions?: Suggestion[];
  /** Editors of an unlocked page may accept or reject suggestions. */
  canDecide?: boolean;
  onAcceptSuggestion?: (s: Suggestion) => boolean;
  onSuggestionsChanged?: () => void;
}) {
  const me = useMe();
  const [comments, setComments] = useState<WikiComment[] | null>(null);
  const [draft, setDraft] = useState('');
  const [quoted, setQuoted] = useState('');
  const [showResolved, setShowResolved] = useState(false);

  const load = async () => {
    if (PREVIEW) return setComments([]);
    try {
      setComments(await unwrap(client.GET('/api/v1/wiki/pages/{id}/comments', { params: { path: { id: pageId } } })));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  useEffect(() => {
    if (open) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pageId, version]);

  useEffect(() => {
    if (open) setQuoted(quote());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function post(body: string, parentId?: string) {
    try {
      await unwrap(
        client.POST('/api/v1/wiki/pages/{id}/comments', {
          params: { path: { id: pageId } },
          body: { body, quote: parentId ? null : quoted || null, parentId: parentId ?? null },
        }),
      );
      if (!parentId) {
        setDraft('');
        setQuoted('');
      }
      await load();
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    }
  }

  async function act(call: Promise<{ response: Response; error?: unknown; data?: unknown }>) {
    try {
      await unwrap(call);
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const threads = (comments ?? []).filter((c) => !c.parentId);
  const replies = (id: string) => (comments ?? []).filter((c) => c.parentId === id);
  const openThreads = threads.filter((t) => !t.resolvedAt);
  const resolved = threads.filter((t) => t.resolvedAt);

  const renderThread = (t: WikiComment) => (
    <li key={t.id} className="space-y-2 rounded-lg border border-border bg-card p-3">
      {t.quote && <blockquote className="border-l-2 border-border pl-2 text-xs text-muted-foreground">{t.quote}</blockquote>}
      {[t, ...replies(t.id)].map((c) => (
        <div key={c.id} className="flex gap-2">
          <PersonAvatar membershipId={c.authorId} name={c.authorName} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="text-xs">
              <span className="font-semibold text-foreground">{c.authorName}</span>{' '}
              <span className="text-muted-foreground">{timeAgo(c.createdAt)}</span>
            </p>
            <p className="text-sm whitespace-pre-wrap text-body">{c.body}</p>
          </div>
          {(c.authorId === me.user.membershipId || isOwner) && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Delete comment"
              onClick={() => void act(client.DELETE('/api/v1/wiki/comments/{id}', { params: { path: { id: c.id } } }))}
            >
              <Icon name="delete" size={16} />
            </Button>
          )}
        </div>
      ))}
      <ReactionBar pageId={pageId} commentId={t.id} reactions={reactions} canReact={canComment} onChanged={onReactionsChanged} />
      {t.resolvedAt && <p className="text-xs text-muted-foreground">Resolved by {t.resolvedBy}</p>}
      {canComment && (
        <div className="flex items-center gap-2">
          {!t.resolvedAt && <ReplyBox onSend={(body) => post(body, t.id)} />}
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              void act(
                client.POST(t.resolvedAt ? '/api/v1/wiki/comments/{id}/reopen' : '/api/v1/wiki/comments/{id}/resolve', {
                  params: { path: { id: t.id } },
                }),
              )
            }
          >
            {t.resolvedAt ? 'Reopen' : 'Resolve'}
          </Button>
        </div>
      )}
    </li>
  );

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Comments</SheetTitle>
          <SheetDescription>Select text on the page before opening comments to comment on it.</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-4">
          {canComment && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim()) void post(draft.trim());
              }}
            >
              {quoted && (
                <div className="flex items-start gap-2 border-l-2 border-primary pl-2 text-xs text-muted-foreground">
                  <span className="flex-1">{quoted}</span>
                  <button type="button" aria-label="Don't quote this text" onClick={() => setQuoted('')}>
                    <Icon name="close" size={14} />
                  </button>
                </div>
              )}
              <Textarea
                aria-label="New comment"
                placeholder="Add a comment…"
                value={draft}
                maxLength={4000}
                onChange={(e) => setDraft(e.target.value)}
              />
              <Button type="submit" size="sm" disabled={!draft.trim()}>
                Comment
              </Button>
            </form>
          )}
          <SuggestionList
            suggestions={suggestions}
            canDecide={canDecide}
            meId={me.user.membershipId}
            onAccept={onAcceptSuggestion}
            onChanged={onSuggestionsChanged}
          />
          {comments && threads.length === 0 && suggestions.every((s) => s.status !== 'open') && (
            <EmptyState icon="chat_bubble" title="No comments yet" description="Questions and suggestions about this page go here." />
          )}
          <ul aria-label="Open comments" className="space-y-2">
            {openThreads.map(renderThread)}
          </ul>
          {resolved.length > 0 && (
            <section className="space-y-2">
              <button
                type="button"
                aria-expanded={showResolved}
                onClick={() => setShowResolved((v) => !v)}
                className="flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
              >
                <Icon name={showResolved ? 'expand_more' : 'chevron_right'} size={16} /> Resolved ({resolved.length})
              </button>
              {showResolved && (
                <ul aria-label="Resolved comments" className="space-y-2">
                  {resolved.map(renderThread)}
                </ul>
              )}
            </section>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function ReplyBox({ onSend }: { onSend: (body: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  return (
    <form
      className="flex flex-1 items-center gap-1"
      onSubmit={async (e) => {
        e.preventDefault();
        if (text.trim() && (await onSend(text.trim()))) setText('');
      }}
    >
      <input
        aria-label="Reply"
        placeholder="Reply…"
        value={text}
        maxLength={4000}
        onChange={(e) => setText(e.target.value)}
        className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </form>
  );
}
