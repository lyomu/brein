import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ProposalCard } from '@/components/ai/proposal-card';
import type { Proposal } from '@/lib/proposals';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[], reply: null as unknown }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/ai',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (input instanceof Request ? input.method : init?.method) ?? 'GET';
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : null });
    return json(state.reply);
  }) as typeof fetch;
});

const card: Proposal = {
  id: 'p1', source: 'assistant', askerId: 'u1', askerName: 'Amara Osei', agentId: null, agentName: null, runId: null,
  conversationId: 'c1', summary: 'Create a task in Website', status: 'waiting', version: 1,
  steps: [
    {
      id: 's1', position: 1, tool: 'create_task', title: 'Create a task', included: true, status: 'waiting',
      outcome: null, link: null, undo: null, canUndo: false, recipients: [], warning: null,
      fields: [
        { key: 'projectId', label: 'Project', value: 'pr1', display: 'Website', editable: false, multiline: false },
        { key: 'title', label: 'Title', value: 'Update the pricing page', display: null, editable: true, multiline: false },
        { key: 'description', label: 'Description', value: 'New prices from January.\nCheck the FAQ too.', display: null, editable: true, multiline: true },
      ],
    },
  ],
  approvals: [
    { position: 1, name: 'Amara Osei', reason: 'Asked for it', decision: null, decidedAt: null, comment: null, current: true },
    { position: 2, name: 'Juma Kariuki', reason: 'Owns Website', decision: null, decidedAt: null, comment: null, current: false },
  ],
  canEdit: true, canDecide: true, canWithdraw: true, canFinish: false, waitingForMe: true, outcome: null,
  createdAt: '2026-12-29T09:00:00Z', expiresAt: '2027-01-05T09:00:00Z', finishedAt: null, outside: false,
};

describe('AI › approval card', () => {
  beforeEach(() => {
    state.calls = [];
    state.reply = null;
  });

  it('shows every field, the full text and who approves, with no accessibility problems', async () => {
    const { container } = render(<ProposalCard proposal={card} onChange={() => undefined} />);
    expect(screen.getByText('Website')).toBeInTheDocument();
    expect(screen.getByText(/New prices from January\.\s+Check the FAQ too\./)).toBeInTheDocument();
    expect(screen.getByText('Juma Kariuki')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve and send on' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('sends the edit with the version it was made on', async () => {
    const onChange = vi.fn();
    state.reply = { ...card, version: 2 };
    render(<ProposalCard proposal={card} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const title = screen.getByLabelText('Title');
    await userEvent.clear(title);
    await userEvent.type(title, 'Update pricing');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const put = state.calls.find((c) => c.method === 'PUT');
    expect(put?.url).toContain('/ai/proposals/p1');
    expect(put?.body).toMatchObject({ version: 1, steps: [{ position: 1, included: true, input: { title: 'Update pricing' } }] });
  });

  it('approves the version on screen, and turns down with a reason', async () => {
    render(<ProposalCard proposal={card} onChange={() => undefined} />);
    state.reply = card;
    await userEvent.click(screen.getByRole('button', { name: 'Approve and send on' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/decision'))).toBe(true));
    expect(state.calls.at(-1)?.body).toMatchObject({ approve: true, version: 1 });

    await userEvent.click(screen.getByRole('button', { name: 'Turn down' }));
    await userEvent.type(screen.getByLabelText('Why (optional)'), 'Not this week');
    await userEvent.click(screen.getByRole('button', { name: 'Turn down' }));
    await waitFor(() => expect(state.calls.at(-1)?.body).toMatchObject({ approve: false, comment: 'Not this week' }));
  });

  it('offers nothing to decide to someone whose turn it isn’t, and links to what was made', () => {
    const done: Proposal = {
      ...card, status: 'done', canEdit: false, canDecide: false, canWithdraw: false,
      steps: [{ ...card.steps[0]!, status: 'done', outcome: 'Created WEB-12', link: '/work/tasks/t9', undo: { kind: 'task', id: 't9' }, canUndo: true }],
    };
    render(<ProposalCard proposal={done} onChange={() => undefined} />);
    expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', expect.stringContaining('/work/tasks/t9'));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
  });

  it('shows who an email reaches, and needs a confirmation before it goes outside the company', async () => {
    const email: Proposal = {
      ...card, summary: 'Send an email', outside: true,
      approvals: [card.approvals[0]!],
      steps: [{
        ...card.steps[0]!, tool: 'send_email', title: 'Send an email', warning: 'Once it’s sent, an email can’t be taken back.',
        fields: [{ key: 'body', label: 'Email', value: 'Thanks, Dana.', display: null, editable: true, multiline: true }],
        recipients: [{ name: 'dana@northwind.test', address: 'dana@northwind.test', outside: true }],
      }],
    };
    state.reply = { ...email, status: 'done' };
    render(<ProposalCard proposal={email} onChange={() => undefined} />);
    expect(screen.getByText(/outside the company/, { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText(/can’t be taken back/)).toBeInTheDocument();
    const approve = screen.getByRole('button', { name: 'Approve' });
    expect(approve).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /I’ve checked who it goes to/ }));
    await userEvent.click(approve);
    await waitFor(() => expect(state.calls.at(-1)?.body).toMatchObject({ approve: true, confirmOutside: true }));
  });

  it('says plainly when it doesn’t know whether a change happened', () => {
    render(<ProposalCard proposal={{ ...card, status: 'unknown', canDecide: false, canEdit: false, canFinish: true }} onChange={() => undefined} />);
    expect(screen.getByText(/We don’t know if this happened/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check and finish' })).toBeInTheDocument();
  });

  it('shows the whole document a template will make, with what is still to be confirmed picked out', () => {
    const step = { ...card.steps[0]!, tool: 'create_client_document', title: 'Create a client document',
      preview: 'Service agreement for Northwind\n\nWe reply within 4 hours. Credits: [to be confirmed: service credits].' };
    render(<ProposalCard proposal={{ ...card, steps: [step] }} onChange={() => undefined} />);
    expect(screen.getByText('The document as it will be saved')).toBeInTheDocument();
    expect(screen.getByText('[to be confirmed: service credits]').tagName).toBe('MARK');
  });
});
