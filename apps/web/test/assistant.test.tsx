import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AssistantPage } from '@/components/ai/assistant-page';
import { CommandCentre } from '@/components/shell/command-centre';
import { readEvents, type AssistantEvent } from '@/lib/assistant';

import { axeViolations } from '../../../packages/design-system/test/axe';

// The API client captures fetch when its module loads, so the stand-in must exist before any import.
const api = vi.hoisted(() => {
  const state = {
    calls: [] as { path: string; method: string; body: unknown }[],
    available: true,
    /** What the next question gets back: SSE text, or a problem to answer with. */
    reply: null as null | { status: number; body: string },
  };
  const sse = (events: [string, unknown][]) => events.map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`).join('');
  const source = { number: 1, type: 'page', title: 'Leave policy', subtitle: 'Handbook', link: '/knowledge/wiki/p-1' };
  const other = { number: 2, type: 'page', title: 'Office hours', subtitle: null, link: '/knowledge/wiki/p-2' };
  state.reply = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://localhost');
    const method = init?.method ?? 'GET';
    state.calls.push({ path: url.pathname, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.pathname === '/api/v1/ai/status') return Response.json({ available: state.available });
    if (url.pathname === '/api/v1/assistant/ask') {
      if (state.reply) return new Response(state.reply.body, { status: state.reply.status, headers: { 'content-type': 'application/json' } });
      const text = 'Everyone gets 25 days [1][2].';
      // Sent in two uneven chunks, to prove events survive being cut anywhere.
      const body = sse([
        ['sources', { sources: [source, other] }],
        ['delta', { text: 'Everyone gets ' }],
        ['delta', { text: '25 days [1][2].' }],
        ['done', { text, cited: [1, 2], grounded: true }],
      ]);
      const cut = Math.floor(body.length / 2);
      const enc = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(enc.encode(body.slice(0, cut)));
            controller.enqueue(enc.encode(body.slice(cut)));
            controller.close();
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );
    }
    if (url.pathname === '/api/v1/search') return Response.json({ query: '', semantic: false, results: [] });
    return Response.json({});
  }) as typeof fetch;
  return state;
});

const nav = vi.hoisted(() => ({ q: null as string | null }));
const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/ai',
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.q ? { q: nav.q } : {}),
}));

beforeEach(() => {
  api.calls = [];
  api.available = true;
  api.reply = null;
  nav.q = null;
  push.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

const asks = () => api.calls.filter((c) => c.path === '/api/v1/assistant/ask');

async function ask(question: string) {
  const box = await screen.findByRole('textbox', { name: 'Ask Company AI' });
  await userEvent.type(box, `${question}{Enter}`);
}

describe('Company AI page', () => {
  it('streams an answer whose citations link to the pages it came from', async () => {
    const { container } = render(<AssistantPage />);
    await ask('How much leave do we get?');

    const first = await screen.findByRole('link', { name: 'Source 1: Leave policy' });
    expect(first).toHaveAttribute('href', '/knowledge/wiki/p-1');
    expect(screen.getByRole('link', { name: 'Source 2: Office hours' })).toHaveAttribute('href', '/knowledge/wiki/p-2');
    expect(screen.getByText(/Everyone gets 25 days/)).toBeInTheDocument();

    // Cited sources are listed under the answer.
    const sources = await screen.findByRole('region', { name: 'Sources' });
    expect(within(sources).getByRole('link', { name: /Leave policy/ })).toHaveAttribute('href', '/knowledge/wiki/p-1');
    expect(asks()[0]!.body).toEqual({ question: 'How much leave do we get?', history: [] });
    expect(await axeViolations(container)).toEqual([]);
  });

  it('sends the conversation so far with a follow-up', async () => {
    render(<AssistantPage />);
    await ask('How much leave do we get?');
    await screen.findByRole('region', { name: 'Sources' });
    await ask('And carry over?');
    await waitFor(() => expect(asks()).toHaveLength(2));
    expect(asks()[1]!.body).toEqual({
      question: 'And carry over?',
      history: [
        { role: 'user', text: 'How much leave do we get?' },
        { role: 'assistant', text: 'Everyone gets 25 days [1][2].' },
      ],
    });
  });

  it('explains a refusal from the API plainly', async () => {
    api.reply = { status: 503, body: JSON.stringify({ code: 'ai_not_configured', detail: 'Company AI is not set up for this workspace yet.' }) };
    render(<AssistantPage />);
    await ask('Anything?');
    expect(await screen.findByRole('alert')).toHaveTextContent('Company AI is not set up for this workspace yet.');
  });

  it('shows the not-set-up state, with nothing to type into, when AI is off', async () => {
    api.available = false;
    render(<AssistantPage />);
    expect(await screen.findByText('Company AI isn’t set up yet')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('asks the question carried in the address, once', async () => {
    nav.q = 'What is our leave policy?';
    render(<AssistantPage />);
    await screen.findByRole('link', { name: 'Source 1: Leave policy' });
    expect(asks()).toHaveLength(1);
    expect(asks()[0]!.body).toMatchObject({ question: 'What is our leave policy?' });
  });

  it('offers example questions that ask on a click, and starts a new chat', async () => {
    render(<AssistantPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'What is our leave policy?' }));
    await screen.findByRole('region', { name: 'Sources' });
    await userEvent.click(screen.getByRole('button', { name: /New chat/ }));
    expect(screen.queryByRole('region', { name: 'Sources' })).not.toBeInTheDocument();
    expect(screen.getByText('Ask about your company')).toBeInTheDocument();
  });
});

describe('command centre', () => {
  it('hands a question to Company AI', async () => {
    render(<CommandCentre open onOpenChange={() => {}} />);
    await userEvent.type(screen.getByRole('combobox'), 'who owns payroll');
    await userEvent.click(await screen.findByRole('option', { name: /Ask: “who owns payroll”/ }));
    expect(push).toHaveBeenCalledWith('/ai?q=who%20owns%20payroll');
  });
});

describe('event stream reader', () => {
  const enc = new TextEncoder();
  const streamOf = (chunks: string[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        chunks.forEach((c) => controller.enqueue(enc.encode(c)));
        controller.close();
      },
    });
  const collect = async (body: ReadableStream<Uint8Array>) => {
    const out: AssistantEvent[] = [];
    for await (const e of readEvents(body)) out.push(e);
    return out;
  };

  it('reads events however the network cuts them, including inside a multi-byte character', async () => {
    const whole = 'event: delta\ndata: {"text":"café ☕"}\n\nevent: done\ndata: {"text":"café ☕","cited":[],"grounded":false}\n\n';
    const bytes = enc.encode(whole);
    const cutInsideCoffee = whole.indexOf('☕') + 1;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const at = enc.encode(whole.slice(0, cutInsideCoffee)).length + 1; // one byte into the three-byte character
        controller.enqueue(bytes.slice(0, at));
        controller.enqueue(bytes.slice(at));
        controller.close();
      },
    });
    const events = await collect(stream);
    expect(events.map((e) => e.type)).toEqual(['delta', 'done']);
    expect(events[0]).toMatchObject({ text: 'café ☕' });
  });

  it('skips noise and keeps going', async () => {
    const events = await collect(streamOf([': ping\n\n', 'event: delta\ndata: not json\n\n', 'event: error\ndata: {"code":"ai_failed","message":"No."}\n\n']));
    expect(events).toEqual([{ type: 'error', code: 'ai_failed', message: 'No.' }]);
  });
});
