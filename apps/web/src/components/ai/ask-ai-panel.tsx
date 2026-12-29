'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Button,
  Icon,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Textarea,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { hasAiFeature, useMyAi } from '@/lib/ai-controls';
import type { AssistantTurn } from '@/lib/assistant';
import { usePathname } from '@/lib/nav';
import { askToAct, getPageView, pageRef, type PageView, type Proposal } from '@/lib/proposals';

import { ProposalCard } from './proposal-card';

interface Exchange { id: number; request: string; reply: string; proposal: Proposal | null; status: 'working' | 'done' | 'error'; error?: string }

/**
 * "Ask AI" in the top bar (AA-3): a side panel that knows which record the page shows and offers the
 * changes this person could make there. The server checks the record again and suggests only what they
 * may do; nothing changes until they approve the card. Hidden without the AI ability or with actions off.
 */
export function AskAiButton() {
  const ai = useMyAi();
  const [open, setOpen] = useState(false);
  if (!ai.useAi || !hasAiFeature(ai, 'actions')) return null;
  return (
    <>
      <Button variant="ghost" size="sm" className="gap-1.5 px-2" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Icon name="auto_awesome" size={18} />
        <span className="max-sm:sr-only">Ask AI</span>
      </Button>
      {open && <AskAiPanel onClose={() => setOpen(false)} />}
    </>
  );
}

function AskAiPanel({ onClose }: { onClose: () => void }) {
  const path = usePathname();
  const ref = pageRef(path);
  const refKey = ref ? `${ref.kind}:${ref.id}` : '';
  const [view, setView] = useState<PageView | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const conversation = useRef<string | null>(null);
  const nextId = useRef(1);
  const box = useRef<HTMLTextAreaElement>(null);
  const busy = exchanges.some((e) => e.status === 'working');

  // A new page starts afresh: its own record, suggestions and conversation.
  useEffect(() => {
    let live = true;
    setView(null);
    setViewError(null);
    setExchanges([]);
    conversation.current = null;
    getPageView(ref)
      .then((v) => { if (live) setView(v); })
      .catch((e) => { if (live) setViewError(errorMessage(e)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refKey stands for ref
  }, [refKey]);

  const patch = (id: number, p: Partial<Exchange>) => setExchanges((all) => all.map((e) => (e.id === id ? { ...e, ...p } : e)));

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const request = draft.trim();
    if (!request || busy) return;
    const history: AssistantTurn[] = exchanges.filter((x) => x.status === 'done').slice(-4)
      .flatMap((x) => [{ role: 'user' as const, text: x.request }, { role: 'assistant' as const, text: x.reply }]);
    const id = nextId.current++;
    setExchanges((all) => [...all, { id, request, reply: '', proposal: null, status: 'working' }]);
    setDraft('');
    try {
      // Only a record the server could check is sent with the request.
      const context = view?.kind && view.id ? { kind: view.kind, id: view.id } : null;
      const out = await askToAct(request, history, conversation.current, context);
      conversation.current = out.conversationId;
      patch(id, { reply: out.text, proposal: out.proposal, status: 'done' });
    } catch (err) {
      patch(id, { status: 'error', error: errorMessage(err) });
    }
  }

  function start(prompt: string) {
    setDraft(prompt);
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(prompt.length, prompt.length);
    });
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="flex w-full flex-col sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Ask AI</SheetTitle>
          <SheetDescription>
            {view?.title ? <>About <span className="font-medium text-foreground">{view.title}</span>. Nothing changes until you approve it.</> : 'Ask for something to be done. Nothing changes until you approve it.'}
          </SheetDescription>
        </SheetHeader>
        <SheetBody className="flex-1 space-y-4 overflow-y-auto">
          {viewError && <p role="alert" className="text-sm text-destructive">{viewError}</p>}
          {view && view.suggestions.length > 0 && exchanges.length === 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground">You could ask to</p>
              <ul className="mt-2 flex flex-wrap gap-2" aria-label="Suggestions">
                {view.suggestions.map((s) => (
                  <li key={`${s.tool}-${s.label}`}>
                    <Button type="button" size="sm" variant="outline" onClick={() => start(s.prompt)}>{s.label}</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {view && view.suggestions.length === 0 && exchanges.length === 0 && (
            <p className="text-sm text-muted-foreground">There is nothing you can change here, but you can still ask for something elsewhere.</p>
          )}
          <ol className="space-y-4" aria-live="polite">
            {exchanges.map((x) => (
              <li key={x.id} className="space-y-2">
                <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-lg bg-primary-subtle px-3 py-2 text-sm text-primary-subtle-foreground">{x.request}</p>
                {x.status === 'working' && <p className="text-sm text-muted-foreground">Working it out…</p>}
                {x.status === 'error' && <p role="alert" className="text-sm text-destructive">{x.error}</p>}
                {x.status === 'done' && <p className="whitespace-pre-wrap text-sm">{x.reply}</p>}
                {x.proposal && <ProposalCard proposal={x.proposal} onChange={(p) => patch(x.id, { proposal: p })} />}
              </li>
            ))}
          </ol>
        </SheetBody>
        <SheetFooter>
          <form onSubmit={send} className="flex w-full items-end gap-2">
            <label htmlFor="ask-ai-request" className="sr-only">What should be done?</label>
            <Textarea
              id="ask-ai-request"
              ref={box}
              rows={2}
              maxLength={2000}
              className="flex-1"
              placeholder="What should be done?"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) void send(e); }}
            />
            <Button type="submit" disabled={busy || !draft.trim()} aria-label="Send">
              <Icon name="send" size={18} />
            </Button>
          </form>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
