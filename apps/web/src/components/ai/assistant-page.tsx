'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Link, { useRouter } from '@/lib/nav';
import { useSearchParams } from 'next/navigation';
import { hasAiFeature, useMyAi } from '@/lib/ai-controls';
import {
  Button,
  cn,
  EmptyState,
  Heading,
  Icon,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Textarea,
} from '@company-brain/design-system';

import { useNavLayout } from '@/components/shell/nav-layout';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, errorMessage, unwrap } from '@/lib/api';
import {
  announceHistoryChanged,
  askAssistant,
  loadConversation,
  sourceKind,
  type AssistantSource,
  type AssistantTurn,
} from '@/lib/assistant';
import { ChatHistory } from './chat-history';
import { ProposalCard } from './proposal-card';
import { askToAct, getProposal, type Proposal } from '@/lib/proposals';
import { PREVIEW } from '@/lib/host';
import { useData } from '@/lib/use-data';

/** One exchange: the question, and the answer as far as it has arrived. */
interface Exchange {
  id: number;
  question: string;
  sources: AssistantSource[];
  answer: string;
  cited: number[];
  status: 'working' | 'done' | 'stopped' | 'error';
  error?: string;
  /** A request to do something (AA-2): its card, if the AI proposed changes. */
  proposalId?: string | null;
  proposal?: Proposal | null;
}

type Mode = 'ask' | 'act';

const EXAMPLES = ['What is our leave policy?', 'Who works in the Platform team?', 'Where is the Nairobi office?'];

/** Company AI: ask in plain words, get an answer drawn only from what you may read, with its sources. */
export function AssistantPage() {
  const router = useRouter();
  const params = useSearchParams();
  const openId = params.get('c');
  const { layout } = useNavLayout();
  const [historyOpen, setHistoryOpen] = useState(false);
  const conversation = useRef<string | null>(null);
  const status = useData('ai-status', () => unwrap(client.GET('/api/v1/ai/status')), { available: true });
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState<Mode>('ask');
  const abort = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);
  const exchangesRef = useRef<Exchange[]>([]);
  exchangesRef.current = exchanges;
  const busy = exchanges.some((e) => e.status === 'working');

  const patch = useCallback((id: number, change: Partial<Exchange> | ((e: Exchange) => Partial<Exchange>)) => {
    setExchanges((all) => all.map((e) => (e.id === id ? { ...e, ...(typeof change === 'function' ? change(e) : change) } : e)));
  }, []);

  const remember = useCallback(
    (conversationId: string | null | undefined) => {
      if (!conversationId) return;
      // The chat is saved: keep it in the address so a reload comes back to it, and tell the list.
      conversation.current = conversationId;
      router.replace(`/ai?c=${encodeURIComponent(conversationId)}`, { scroll: false });
      announceHistoryChanged();
    },
    [router],
  );

  /** Ask the AI to do something: it proposes changes as a card, and nothing happens until people approve. */
  const act = useCallback(
    async (raw: string) => {
      const request = raw.trim();
      if (!request || exchangesRef.current.some((e) => e.status === 'working')) return;
      const history: AssistantTurn[] = exchangesRef.current
        .filter((e) => e.status === 'done' && e.answer)
        .slice(-4)
        .flatMap((e) => [
          { role: 'user' as const, text: e.question },
          { role: 'assistant' as const, text: e.answer },
        ]);
      const id = nextId.current++;
      setExchanges((all) => [...all, { id, question: request, sources: [], answer: '', cited: [], status: 'working' }]);
      setDraft('');
      setLoadError(null);
      try {
        const outcome = await askToAct(request, history, conversation.current);
        patch(id, { answer: outcome.text, status: 'done', proposal: outcome.proposal, proposalId: outcome.proposal?.id ?? null });
        remember(outcome.conversationId);
      } catch (e) {
        patch(id, { status: 'error', error: errorMessage(e) });
      }
    },
    [patch, remember],
  );

  const ask = useCallback(
    async (raw: string) => {
      const question = raw.trim();
      if (!question || exchangesRef.current.some((e) => e.status === 'working')) return;
      const history: AssistantTurn[] = exchangesRef.current
        .filter((e) => e.status === 'done' && e.answer)
        .slice(-4)
        .flatMap((e) => [
          { role: 'user' as const, text: e.question },
          { role: 'assistant' as const, text: e.answer },
        ]);
      const id = nextId.current++;
      setExchanges((all) => [...all, { id, question, sources: [], answer: '', cited: [], status: 'working' }]);
      setDraft('');
      setLoadError(null);
      const controller = new AbortController();
      abort.current = controller;
      try {
        for await (const event of askAssistant(question, history, controller.signal, conversation.current)) {
          if (event.type === 'sources') patch(id, { sources: event.sources });
          else if (event.type === 'delta') patch(id, (e) => ({ answer: e.answer + event.text }));
          else if (event.type === 'done') {
            patch(id, { answer: event.text, cited: event.cited, status: 'done' });
            remember(event.conversationId);
          }
          else if (event.type === 'error') patch(id, { status: 'error', error: event.message });
        }
        // An aborted stream ends without a done event.
        patch(id, (e) => (e.status === 'working' ? { status: controller.signal.aborted ? 'stopped' : 'error', error: controller.signal.aborted ? undefined : 'The answer was cut off. Try again.' } : {}));
      } catch (e) {
        patch(id, { status: 'error', error: errorMessage(e) });
      } finally {
        abort.current = null;
      }
    },
    [patch, remember],
  );

  // Opening a saved chat from the list (?c=...) shows it; a chat this page just saved is already on screen.
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    if (!openId) {
      if (conversation.current && !abort.current) {
        conversation.current = null;
        setExchanges([]);
      }
      return;
    }
    if (openId === conversation.current) return;
    let current = true;
    conversation.current = openId;
    setExchanges([]);
    loadConversation(openId)
      .then((chat) => {
        if (!current) return;
        const loaded: Exchange[] = [];
        for (let i = 0; i + 1 < chat.messages.length; i += 2) {
          const question = chat.messages[i]!;
          const answer = chat.messages[i + 1]!;
          loaded.push({
            id: nextId.current++,
            question: question.text,
            sources: answer.sources,
            answer: answer.text,
            cited: answer.sources.map((s) => s.number),
            status: 'done',
            proposalId: answer.proposalId ?? null,
          });
        }
        setExchanges(loaded);
        // Cards survive a reload: fetch each one's current state. One that is gone or hidden just doesn't show.
        for (const e of loaded) {
          if (!e.proposalId) continue;
          getProposal(e.proposalId)
            .then((proposal) => current && patch(e.id, { proposal }))
            .catch(() => undefined);
        }
      })
      .catch((e) => {
        if (!current) return;
        conversation.current = null;
        setLoadError(errorMessage(e));
      });
    return () => {
      current = false;
    };
  }, [openId, patch]);

  // A question carried in the address (from the command centre) is asked once, on arrival.
  const initial = params.get('q');
  const asked = useRef(false);
  useEffect(() => {
    if (initial && !openId && !asked.current && status.data?.available) {
      asked.current = true;
      void ask(initial);
    }
  }, [initial, openId, status.data?.available, ask]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [exchanges]);

  const available = PREVIEW || status.data?.available !== false;
  const myAi = useMyAi();
  // AC-1 and AC-3: the role or the workspace's switch can take the assistant away; the server refuses it too.
  const allowed = PREVIEW || (myAi.useAi && hasAiFeature(myAi, 'assistant'));
  const canAct = PREVIEW || (myAi.useAi && hasAiFeature(myAi, 'actions'));
  const send = (text: string) => void (mode === 'act' && canAct ? act(text) : ask(text));

  return (
    <PageContainer className="flex min-h-[calc(100dvh-3.5rem)] max-w-3xl flex-col">
      <PageHeader
        title="Company AI"
        description="Ask in plain words. Answers come only from what you can open, and show where they came from."
        actions={
          <>
            {layout === 'classic' && (
              <Button variant="secondary" size="sm" onClick={() => setHistoryOpen(true)}>
                <Icon name="history" size={16} />
                History
              </Button>
            )}
            {(exchanges.length > 0 || openId) && (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => {
                  conversation.current = null;
                  setExchanges([]);
                  setLoadError(null);
                  router.push('/ai');
                }}
              >
                <Icon name="add" size={16} />
                New chat
              </Button>
            )}
          </>
        }
      />

      {layout === 'classic' && (
        <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
          <SheetContent className="w-full sm:max-w-sm">
            <SheetHeader>
              <SheetTitle>Chat history</SheetTitle>
              <SheetDescription>Only you can see your chats.</SheetDescription>
            </SheetHeader>
            <SheetBody>
              <div className="rounded-lg bg-sidebar p-2">
                <ChatHistory onOpen={() => setHistoryOpen(false)} />
              </div>
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}

      {loadError && (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      )}

      {status.error && (
        <p role="alert" className="text-sm text-destructive">
          {status.error}
        </p>
      )}

      {!allowed ? (
        <EmptyState
          icon="auto_awesome"
          title="Company AI isn’t available to you"
          description={myAi.useAi ? 'This workspace has switched the assistant off.' : 'Your role doesn’t include AI. Ask someone who manages roles.'}
        />
      ) : !available ? (
        <EmptyState
          icon="auto_awesome"
          title="Company AI isn’t set up yet"
          description="An admin needs to connect a model, or this workspace has turned AI off."
        />
      ) : (
        <>
          <p role="status" className="sr-only">
            {exchanges.at(-1)?.status === 'done' ? 'Company AI has answered.' : ''}
          </p>
          <div role="log" aria-live="off" aria-label="Conversation" className="flex-1 space-y-6">
            {exchanges.length === 0 ? (
              <EmptyState
                icon="auto_awesome"
                title="Ask about your company"
                description="Pages, people, teams and places you have access to. If it can’t find an answer, it says so."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {EXAMPLES.map((example) => (
                      <Button key={example} variant="secondary" size="sm" onClick={() => void ask(example)}>
                        {example}
                      </Button>
                    ))}
                  </div>
                }
              />
            ) : (
              exchanges.map((exchange) => (
                <ExchangeView
                  key={exchange.id}
                  exchange={exchange}
                  onProposal={(proposal) => patch(exchange.id, { proposal })}
                />
              ))
            )}
            <div ref={endRef} />
          </div>

          <form
            className="sticky bottom-0 -mx-1 space-y-2 bg-background px-1 pt-2 pb-1"
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
          >
            {canAct && (
              <div role="radiogroup" aria-label="What you want" className="inline-flex rounded-md border border-border p-0.5">
                {(['ask', 'act'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => setMode(m)}
                    className={cn(
                      'rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      mode === m ? 'bg-primary-subtle text-primary' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {m === 'ask' ? 'Ask a question' : 'Ask it to do something'}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-end gap-2">
              <Textarea
                aria-label={mode === 'act' ? 'Ask Company AI to do something' : 'Ask Company AI'}
                placeholder={mode === 'act' ? 'For example: create a task in Website for Amina to update the pricing page…' : 'Ask a question…'}
                rows={2}
                maxLength={2000}
                className="min-h-10 resize-none"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send(draft);
                  }
                }}
              />
              {busy ? (
                <Button type="button" variant="secondary" onClick={() => abort.current?.abort()}>
                  <Icon name="stop_circle" size={18} />
                  Stop
                </Button>
              ) : (
                <Button type="submit" disabled={!draft.trim()}>
                  <Icon name="arrow_upward" size={18} />
                  {mode === 'act' ? 'Propose' : 'Ask'}
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {mode === 'act'
                ? 'Company AI only proposes. Nothing changes until you approve, and the record’s owner too if it isn’t yours.'
                : 'Company AI can make mistakes. Check the sources for anything important.'}
            </p>
          </form>
        </>
      )}
    </PageContainer>
  );
}

function ExchangeView({ exchange, onProposal }: { exchange: Exchange; onProposal: (p: Proposal) => void }) {
  const { question, answer, sources, cited, status, error, proposal } = exchange;
  const shown = sources.filter((s) => cited.includes(s.number));
  return (
    <article aria-label={`Question: ${question}`} aria-busy={status === 'working'} className="space-y-3">
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-lg bg-secondary px-3 py-2 text-sm text-foreground">{question}</p>
      </div>

      <div className="flex gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-primary"
        >
          <Icon name="auto_awesome" size={16} filled />
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          {status === 'working' && !answer && (
            <p role="status" className="text-sm text-muted-foreground">
              {sources.length > 0 ? `Reading ${sources.length} ${sources.length === 1 ? 'source' : 'sources'}…` : 'Searching what you can access…'}
            </p>
          )}
          {answer && (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              <CitedText text={answer} sources={sources} />
            </p>
          )}
          {proposal && <ProposalCard proposal={proposal} onChange={onProposal} />}
          {status === 'stopped' && <p className="text-xs text-muted-foreground">Stopped.</p>}
          {status === 'error' && (
            <p role="alert" className="text-sm text-destructive">
              {error ?? 'Company AI could not answer this. Try again.'}
            </p>
          )}
          {shown.length > 0 && status === 'done' && (
            <section aria-label="Sources">
              <Heading as="h2" size="card" className="mb-1 text-muted-foreground">Sources</Heading>
              <ul className="grid gap-1 sm:grid-cols-2">
                {shown.map((source) => (
                  <li key={source.number}>
                    <SourceCard source={source} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </article>
  );
}

/** Text with any **bold** the model slipped in shown as bold, not as stray asterisks. */
function Plain({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*\n]+\*\*)/g).map((piece, i) =>
        /^\*\*[^*\n]+\*\*$/.test(piece) ? <strong key={i}>{piece.slice(2, -2)}</strong> : <Fragment key={i}>{piece}</Fragment>,
      )}
    </>
  );
}

/** The answer text, with each [n] made a link to the source it names. */
function CitedText({ text, sources }: { text: string; sources: AssistantSource[] }) {
  const parts = text.split(/(\[\d+(?:\s*,\s*\d+)*])/g);
  return (
    <>
      {parts.map((part, i) => {
        const numbers = /^\[(\d+(?:\s*,\s*\d+)*)]$/.exec(part)?.[1]?.split(',').map((n) => Number(n.trim()));
        if (!numbers) return <Plain key={i} text={part} />;
        return (
          <span key={i} className="whitespace-nowrap">
            {numbers.map((n) => {
              const source = sources.find((s) => s.number === n);
              return source ? (
                <Link
                  key={n}
                  href={source.link}
                  aria-label={`Source ${n}: ${source.title}`}
                  title={source.title}
                  className={cn(
                    'mx-px inline-flex min-w-4 items-center justify-center rounded bg-primary-subtle px-1 align-baseline text-xs font-semibold text-primary',
                    'hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring',
                  )}
                >
                  {n}
                </Link>
              ) : null;
            })}
          </span>
        );
      })}
    </>
  );
}

function SourceCard({ source }: { source: AssistantSource }) {
  const kind = sourceKind(source.type);
  return (
    <Link
      href={source.link}
      className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-2 transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex size-6 shrink-0 items-center justify-center rounded bg-primary-subtle text-xs font-semibold text-primary">
        {source.number}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{source.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{source.subtitle ?? kind.label}</span>
      </span>
      <Icon name={kind.icon} size={16} className="shrink-0 text-muted-foreground" />
    </Link>
  );
}
