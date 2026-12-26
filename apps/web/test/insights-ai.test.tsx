import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AlertsPage } from '@/components/alerts/alerts-page';
import { BriefingsPage } from '@/components/briefings/briefings-page';
import { StudioPage } from '@/components/studio/studio-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

const state = vi.hoisted(() => ({ calls: [] as { method: string; url: string; body: unknown }[] }));
vi.hoisted(() => {
  const draft = { id: 'd1', rootId: 'r1', version: 1, kind: 'tracker', title: 'Launch tracker', prompt: 'x', content: 'Book venue', sources: [], createdAt: '2026-12-19T08:00:00Z' };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    state.calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
    if (url.endsWith('/api/v1/alerts') && method === 'GET') return json([{ id: 'a1', kind: 'project_overdue', severity: 'critical', title: 'Launch is slipping', detail: '4 of 6 open tasks are overdue.', subjectType: 'project', subjectId: 'p1', projectId: 'p1', firstSeen: '2026-12-18T08:00:00Z', lastSeen: '2026-12-19T08:00:00Z' }]);
    if (url.endsWith('/alerts/a1/dismiss')) return new Response(null, { status: 204 });
    if (url.endsWith('/alerts/scan')) return json({});
    const brief = (over: Record<string, unknown>) => ({
      id: 'b1', period: 'daily', scopeKind: 'company', scopeId: null, scopeName: 'Company', body: 'Work is on track [F1].', facts: 'F1: 12 open tasks', ai: false,
      createdAt: '2026-12-19T08:00:00Z', writerName: 'Amara Okafor', mine: true, scheduled: false, sharedWith: [],
      factList: [{ n: 1, text: 'Work: Open tasks = 12 tasks', value: 12, previous: null, link: '/work/projects' }], ...over,
    });
    const weekly = brief({
      id: 'b2', period: 'weekly', scopeKind: 'project', scopeId: 'p1', scopeName: 'Launch', ai: true,
      body: 'Launch is moving [F1].\nWhat is going well\n- Nine tasks finished [F2].\nRisks and blockers\n- Nothing to report.\nWhere to look next\n- The overdue work [F1].',
      factList: [
        { n: 1, text: 'Work (Launch): overdue tasks = 3', value: 3, previous: null, link: '/insights/dashboards?project=p1&tab=work' },
        { n: 2, text: 'Work (Launch): tasks finished this week = 9 (previous week 4)', value: 9, previous: 4, link: '/insights/dashboards?project=p1&tab=work' },
      ],
    });
    if (url.endsWith('/insights/briefings') && method === 'GET') return json([brief({})]);
    if (url.endsWith('/insights/briefings') && method === 'POST') return json(weekly);
    if (url.endsWith('/insights/briefings/shared')) return json([brief({ id: 'b3', mine: false, writerName: 'Kofi Mensah', scopeKind: 'team', scopeName: 'Platform' })]);
    if (url.endsWith('/insights/briefings/schedules') && method === 'GET') return json([{ id: 's1', period: 'weekly', scopeKind: 'company', scopeId: null, scopeName: 'Company', weekday: 1, atHour: 8, timezone: 'Africa/Lagos', recipients: [{ id: 'm-2', name: 'Kofi Mensah' }], channelId: null, paused: false, nextRunAt: '2026-12-28T07:00:00Z', lastRunAt: null }]);
    if (url.endsWith('/insights/briefings/b2/share')) return json({ ...weekly, sharedWith: [{ id: 'm-2', name: 'Kofi Mensah' }] });
    if (url.endsWith('/api/v1/members')) return json([{ membershipId: 'm-1', name: 'Amara Okafor', kind: 'member', status: 'active' }, { membershipId: 'm-2', name: 'Kofi Mensah', kind: 'member', status: 'active' }]);
    if (url.endsWith('/api/v1/teams')) return json([]);
    if (url.endsWith('/chat/channels')) return json([]);
    if (url.endsWith('/studio/drafts') && method === 'GET') return json([draft]);
    if (url.endsWith('/studio/generate')) return json(draft);
    if (url.endsWith('/versions')) return json([draft]);
    if (url.endsWith('/drafts/d1/tasks')) return json({ created: 2 });
    if (url.includes('/work/projects?archived')) return json([{ id: 'p1', key: 'LAUNCH', name: 'Launch', archived: false, access: 'editor' }, { id: 'p2', key: 'OLD', name: 'Read only', archived: false, access: 'viewer' }]);
    return json({});
  }) as typeof fetch;
});

vi.mock('@/lib/session', () => ({ useMe: () => ({ user: { membershipId: 'm-1', name: 'Amara Okafor' } }), can: () => true }));

describe('Alerts', () => {
  it('lists alerts and dismisses one', async () => {
    const { container } = render(<AlertsPage />);
    expect(await screen.findByText('Launch is slipping')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss: Launch is slipping' }));
    await waitFor(() => expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/alerts/a1/dismiss'))).toBe(true));
  });
});

describe('Briefings', () => {
  it('lists mine, shared with me and schedules, and flags a facts-only briefing', async () => {
    const { container } = render(<BriefingsPage />);
    expect(await screen.findByText('Facts only')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Work: Open tasks = 12 tasks' })[0]).toHaveAttribute('href', '/work/projects');
    expect(await screen.findByText('Kofi Mensah · 12/19/2026', { exact: false })).toBeInTheDocument();
    expect(await screen.findByText(/Every Monday at 08:00 Africa\/Lagos/)).toBeInTheDocument();
    expect(screen.getByText('Also to Kofi Mensah')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('writes a project briefing and shows it in sections with linked citations and the figures compared', async () => {
    render(<BriefingsPage />);
    await screen.findByText('Facts only');
    await userEvent.click(screen.getByRole('button', { name: 'Write a briefing' }));
    await userEvent.click(screen.getByRole('button', { name: 'Write it' }));
    expect(await screen.findByText('Launch is moving', { exact: false })).toBeInTheDocument();
    expect(state.calls.some((c) => c.method === 'POST' && c.url.endsWith('/insights/briefings') && (c.body as { scopeKind: string }).scopeKind === 'company')).toBe(true);
    expect(screen.getByRole('region', { name: 'What is going well' })).toHaveTextContent('Nine tasks finished');
    const cite = screen.getAllByRole('link', { name: /Fact 2: Work \(Launch\): tasks finished/ })[0]!;
    expect(cite).toHaveAttribute('href', '/insights/dashboards?project=p1&tab=work');
    expect(screen.getByRole('img', { name: '1 figures compared with the period before' })).toBeInTheDocument();
  });

  it('shares a briefing with a person, saying they will see every figure', async () => {
    render(<BriefingsPage />);
    await screen.findByText('Facts only');
    await userEvent.click(screen.getByRole('button', { name: 'Write a briefing' }));
    await userEvent.click(screen.getByRole('button', { name: 'Write it' }));
    await screen.findByText('Launch is moving', { exact: false });
    await userEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(await screen.findByText(/will see every figure in it/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Kofi Mensah' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/b2/share') && JSON.stringify(c.body).includes('m-2'))).toBe(true));
    expect(await screen.findByRole('button', { name: 'Stop sharing with Kofi Mensah' })).toBeInTheDocument();
  });
});

describe('Studio', () => {
  it('opens the draft named in a link from Work → Drafts', async () => {
    render(<StudioPage draft="r1" />);
    expect(await screen.findByText('Book venue')).toBeInTheDocument();
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/studio/drafts/r1/versions'))).toBe(true));
  });

  it('writes a draft and turns a tracker into tasks', async () => {
    const { container } = render(<StudioPage />);
    await userEvent.type(screen.getByLabelText('What it should say'), 'Launch event');
    await userEvent.click(screen.getByRole('button', { name: 'Write draft' }));
    expect(await screen.findByText('Book venue')).toBeInTheDocument();
    const picker = await screen.findByLabelText('Project for the tasks');
    await userEvent.click(picker);
    expect(await screen.findByRole('option', { name: /Launch/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Read only/ })).not.toBeInTheDocument(); // viewers cannot add tasks
    await userEvent.click(screen.getByRole('option', { name: /Launch/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Create tasks' }));
    await waitFor(() => expect(state.calls.some((c) => c.url.endsWith('/drafts/d1/tasks'))).toBe(true));
    expect(await axeViolations(container)).toEqual([]);
  });
});
