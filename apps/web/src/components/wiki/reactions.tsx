'use client';

import { Icon, Popover, PopoverContent, PopoverTrigger, cn, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { REACTIONS, setReaction, type Reaction } from '@/lib/wiki/social';

/**
 * Emoji reactions on a page (commentId null) or one comment. Each chip toggles the person's own
 * reaction; anyone who can open the page sees the counts, only people who can comment may react.
 */
export function ReactionBar({
  pageId,
  commentId = null,
  reactions,
  canReact,
  onChanged,
}: {
  pageId: string;
  commentId?: string | null;
  reactions: Reaction[];
  canReact: boolean;
  onChanged: () => void;
}) {
  const here = reactions.filter((r) => r.commentId === commentId);
  const name = (emoji: string) => REACTIONS.find((r) => r.emoji === emoji)?.name ?? emoji;

  async function toggle(emoji: string, on: boolean) {
    try {
      await setReaction(pageId, emoji, commentId, on);
      onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  if (here.length === 0 && !canReact) return null;
  return (
    <div role="group" aria-label="Reactions" className="flex flex-wrap items-center gap-1">
      {here.map((r) => (
        <button
          key={r.emoji}
          type="button"
          disabled={!canReact}
          aria-pressed={r.mine}
          aria-label={`${name(r.emoji)}, ${r.count} ${r.count === 1 ? 'reaction' : 'reactions'}${r.mine ? ', you reacted' : ''}`}
          onClick={() => void toggle(r.emoji, !r.mine)}
          className={cn(
            'flex h-6 items-center gap-1 rounded-full border px-2 text-xs hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-100',
            r.mine ? 'border-primary bg-secondary text-foreground' : 'border-border text-body',
          )}
        >
          <span aria-hidden>{r.emoji}</span>
          {r.count}
        </button>
      ))}
      {canReact && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Add a reaction"
              className="flex size-6 items-center justify-center rounded-full border border-border text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <Icon name="add_reaction" size={16} />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-1" aria-label="Choose a reaction">
            <div className="flex gap-0.5">
              {REACTIONS.map((r) => (
                <button
                  key={r.emoji}
                  type="button"
                  aria-label={r.name}
                  onClick={() => void toggle(r.emoji, !here.some((h) => h.emoji === r.emoji && h.mine))}
                  className="flex size-8 items-center justify-center rounded-md text-base hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span aria-hidden>{r.emoji}</span>
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
