import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { AiCard } from '@/components/wiki/ai-card';
import { PageMenu } from '@/components/wiki/page-menu';
import type { WikiPage } from '@/lib/api';

import { axeViolations } from '../../../packages/design-system/test/axe';

const calls = vi.hoisted(() => ({ ai: [] as { url: string; body: Record<string, unknown> }[], reply: 'A better sentence.' }));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/ai')) {
      calls.ai.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
      const sse = `event: delta\ndata: {"text":"${calls.reply}"}\n\nevent: done\ndata: {"text":"${calls.reply}"}\n\n`;
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
});

const now = new Date().toISOString();
const page: WikiPage = {
  id: 'p-1', title: 'Handbook', parentId: null, path: [], access: 'owner', workspaceAccess: 'editor', state: null, stateSeq: 0,
  updates: [], children: [], createdBy: 'Amara Okafor', createdAt: now, updatedBy: null, updatedAt: now, archived: false,
  locked: false, lockedBy: null, favourite: false, notifyMode: 'comments', draft: false,
};

describe('wiki AI', () => {
  beforeEach(() => {
    calls.ai.length = 0;
  });

  it('runs a skill, shows the result, and changes nothing until it is accepted', async () => {
    const onClose = vi.fn();
    const { container } = render(
      <AiCard pageId="p-1" editor={null} canEdit task={{ skill: 'improve', scope: 'selection', text: 'me goes', range: { from: 1, to: 8 } }} onClose={onClose} />,
    );
    expect(await screen.findByText('A better sentence.')).toBeInTheDocument();
    expect(calls.ai[0]!.body).toMatchObject({ skill: 'improve', scope: 'selection', text: 'me goes' });
    expect(await screen.findByRole('button', { name: 'Replace' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Insert below' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('offers only Copy for a skill that does not change the page', async () => {
    render(<AiCard pageId="p-1" editor={null} canEdit={false} task={{ skill: 'explain', scope: 'selection', text: 'jargon', range: { from: 1, to: 7 } }} onClose={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Replace' })).not.toBeInTheDocument();
  });

  it('asks for the person\'s own words before running "Edit with AI"', async () => {
    render(<AiCard pageId="p-1" editor={null} canEdit task={{ skill: 'edit', scope: 'selection', text: 'long text', range: { from: 1, to: 9 } }} onClose={() => {}} />);
    expect(calls.ai).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('What should change?'), 'shorter');
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(calls.ai[0]!.body.instruction).toBe('shorter'));
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    render(<AiCard pageId="p-1" editor={null} canEdit task={{ skill: 'explain', scope: 'selection', text: 'x', range: { from: 1, to: 2 } }} onClose={onClose} />);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('adds "Use with AI" to the page menu, with proofread only for editors', async () => {
    const h = { copyLink: vi.fn(), copyContents: vi.fn(), duplicate: vi.fn(), move: vi.fn(), history: vi.fn(), analytics: vi.fn(), notify: vi.fn(), lock: vi.fn(), trash: vi.fn(), exportAs: vi.fn(), importFile: vi.fn(), appearance: vi.fn(), ai: vi.fn() };
    render(
      <TooltipProvider>
        <PageMenu page={page} flags={{ canEdit: false, canLock: false, canDuplicate: false }} appearance={{ font: 'default', small: false, wide: false }} handlers={h} />
      </TooltipProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'More page actions' }));
    await userEvent.click(screen.getByRole('option', { name: /Use with AI/ }));
    expect(screen.getByRole('option', { name: /Summarise page/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Proofread page/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: /Action items/ }));
    expect(h.ai).toHaveBeenCalledWith('actions');
  });
});
