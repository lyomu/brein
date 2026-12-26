import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@company-brain/design-system';

import { Directory } from '@/components/people/directory';
import { ProfilePage } from '@/components/people/profile-page';
import { TeamsPage } from '@/components/people/teams';
import { parseDirectoryQuery, type PersonCard, type PersonProfile } from '@/lib/people';

import { axeViolations } from '../../../packages/design-system/test/axe';

// The API client captures fetch when its module loads, so the stand-in must exist before any import.
const api = vi.hoisted(() => {
  const state = {
    routes: {} as Record<string, unknown>,
    calls: [] as { method: string; path: string; url: string; body: unknown }[],
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, 'http://localhost').pathname;
    const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
    const raw = input instanceof Request ? await input.clone().text() : (init?.body as string | undefined);
    let body: unknown = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
    state.calls.push({ method, path, url, body });
    const key = `${method} ${path}`;
    const answer = key in state.routes ? state.routes[key] : method === 'GET' ? (state.routes[path] ?? []) : null;
    if (answer === null) return new Response(null, { status: 204 });
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return state;
});

vi.mock('next/navigation', () => ({
  usePathname: () => '/people/directory',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/realtime', () => ({ usePresence: () => null, useOnlineCount: () => 2, useRealtimeEvent: () => undefined }));

function stubApi(routes: Record<string, unknown>) {
  api.routes = routes;
  api.calls = [];
  return api.calls;
}

const card = (id: string, name: string, extra: Partial<PersonCard> = {}): PersonCard => ({
  membershipId: id, name, email: `${id}@acme.example`, jobTitle: null, departmentId: null, departmentName: null, teamId: null, teamName: null,
  organisationId: 'o1', organisationName: 'Acme', locationId: null, locationName: null, timeZone: 'Africa/Nairobi', managerId: null,
  photoFileId: null, pronouns: null, employmentType: null, skills: [], ...extra,
});

const kofi = card('k', 'Kofi Mensah', { jobTitle: 'Engineer', departmentId: 'd1', departmentName: 'Engineering', managerId: 'a',
  skills: [{ skillId: 's1', name: 'Kubernetes', level: 4 }] });

const profile = (extra: Partial<PersonProfile> = {}): PersonProfile => ({
  card: kofi, phone: '+254 700 000 001', bio: 'Backend and payments.', workingHours: '09:00–17:30', startDate: '2024-03-01',
  manager: { membershipId: 'a', name: 'Amara Okafor', jobTitle: 'Head of Engineering', photoFileId: null }, reports: [], teams: [],
  employment: undefined, awayUntil: null, self: false, canEditDetails: false, canEditJob: false, canSeeRecords: false, canEditRecords: false, ...extra,
});

beforeEach(() => window.history.replaceState(null, '', '/'));

describe('profile page', () => {
  it('shows a peer the public profile without documents or employment, and is accessible', async () => {
    stubApi({ '/api/v1/people/k': profile(), '/api/v1/people/k/history': [] });
    const { container } = render(<TooltipProvider><ProfilePage membershipId="k" initialTab="about" /></TooltipProvider>);
    expect(await screen.findByRole('heading', { level: 1, name: /Kofi Mensah/ })).toBeInTheDocument();
    expect(screen.getByText('Backend and payments.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call/ })).toHaveAttribute('href', 'tel:+254700000001');
    expect(screen.getByRole('button', { name: /Message/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Documents' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a skill' })).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: 'Job' }));
    expect(window.location.search).toBe('?tab=job');
    expect(screen.queryByRole('heading', { name: 'Employment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Change job/ })).not.toBeInTheDocument();
  });

  it('lets HR see employment, change a job from a past date, and add a skill', async () => {
    const hr = profile({ employment: { employmentType: 'contractor', employmentStatus: 'notice', employeeNumber: 'E-042' }, canSeeRecords: true,
      canEditRecords: true, canEditJob: true, canEditDetails: true, awayUntil: '2031-03-05' });
    const calls = stubApi({
      '/api/v1/people/k': hr,
      'PUT /api/v1/people/k/job': hr,
      'PUT /api/v1/people/k/skills': [...kofi.skills, { skillId: 's2', name: 'Go', level: 2 }],
      '/api/v1/skills': [{ id: 's2', name: 'Go', people: 3 }],
      '/api/v1/departments': [{ id: 'd1', organisationId: 'o1', parentId: null, name: 'Engineering', members: 3 }],
      '/api/v1/organisations': [{ id: 'o1', name: 'Acme', primary: true, departments: 1, people: 3 }],
      '/api/v1/people': [kofi, card('a', 'Amara Okafor')],
    });
    const { container } = render(<TooltipProvider><ProfilePage membershipId="k" initialTab="job" /></TooltipProvider>);
    expect(await screen.findByRole('heading', { name: 'Employment' })).toBeInTheDocument();
    expect(screen.getByText('Contractor')).toBeInTheDocument();
    expect(screen.getByText(/Out today · back/)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Documents' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Change job/ }));
    const sheet = await screen.findByRole('dialog', { name: /Change Kofi Mensah’s job/ });
    const title = within(sheet).getByLabelText('Job title');
    await user.clear(title);
    await user.type(title, 'Senior Engineer');
    const effective = within(sheet).getByLabelText('Effective from');
    await user.clear(effective);
    await user.type(effective, '2026-12-01');
    await user.type(within(sheet).getByLabelText('Note (optional)'), 'Promotion');
    await user.click(within(sheet).getByRole('button', { name: 'Save change' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/v1/people/k/job')).toBe(true));
    const sent = calls.find((c) => c.method === 'PUT' && c.path === '/api/v1/people/k/job')!.body as Record<string, unknown>;
    expect(sent).toMatchObject({ jobTitle: 'Senior Engineer', effectiveOn: '2026-12-01', note: 'Promotion', employmentType: 'contractor', departmentId: 'd1' });

    await user.click(screen.getByRole('tab', { name: 'About' }));
    await user.click(screen.getByRole('button', { name: 'Add a skill' }));
    await user.click(await screen.findByRole('option', { name: /Go/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/v1/people/k/skills')).toBe(true));
    expect(calls.find((c) => c.path === '/api/v1/people/k/skills' && c.method === 'PUT')!.body).toEqual({
      skills: [{ name: 'Kubernetes', level: 4 }, { name: 'Go', level: 2 }],
    });
  }, 20_000);

  it('shows the job history as a timeline', async () => {
    stubApi({
      '/api/v1/people/k': profile(),
      '/api/v1/people/k/history': [
        { id: 'h2', effectiveOn: '2026-12-01', jobTitle: 'Senior Engineer', changed: ['jobTitle'], recordedByName: 'Alex Morgan', recordedAt: '2026-12-02T10:00:00Z' },
        { id: 'h1', effectiveOn: '2024-03-01', jobTitle: 'Engineer', departmentName: 'Engineering', changed: ['started'], recordedAt: '2024-03-01T10:00:00Z' },
      ],
    });
    render(<TooltipProvider><ProfilePage membershipId="k" initialTab="history" /></TooltipProvider>);
    const timeline = await screen.findByRole('list', { name: 'Job history' });
    expect(within(timeline).getByText('1 December 2026')).toBeInTheDocument();
    expect(within(timeline).getByText(/Senior Engineer/)).toBeInTheDocument();
    expect(within(timeline).getByText('Joined as Engineer in Engineering')).toBeInTheDocument();
  });
});

describe('directory', () => {
  it('reads its choices from the address, switches to a table, filters, and keeps the address in step', async () => {
    expect(parseDirectoryQuery({ view: 'table', group: 'nonsense', skill: 's1' })).toEqual(expect.objectContaining({ view: 'table', group: undefined, skill: 's1' }));
    const calls = stubApi({
      '/api/v1/people': [kofi, card('a', 'Amara Okafor', { departmentName: 'Engineering' })],
      '/api/v1/departments': [{ id: 'd1', organisationId: 'o1', parentId: null, name: 'Engineering', members: 2 }],
      '/api/v1/skills': [{ id: 's1', name: 'Kubernetes', people: 1 }],
      '/api/v1/people/features': { finder: false },
    });
    const { container } = render(<TooltipProvider><Directory initial={{}} /></TooltipProvider>);
    expect(await screen.findByRole('link', { name: /Kofi Mensah/ })).toHaveAttribute('href', '/people/k');
    expect(screen.queryByRole('heading', { name: /Who knows about/ })).not.toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Table' }));
    expect(await screen.findByRole('columnheader', { name: 'Skills' })).toBeInTheDocument();
    expect(window.location.search).toContain('view=table');

    await user.click(screen.getByRole('button', { name: 'Filter by skill' }));
    await user.click(await screen.findByRole('option', { name: /Kubernetes/ }));
    await waitFor(() => expect(window.location.search).toContain('skill=s1'));
    await waitFor(() => expect(calls.some((c) => c.path === '/api/v1/people' && c.url.includes('skillId=s1'))).toBe(true));
  });

  it('offers "who knows about…" only when it is switched on', async () => {
    const calls = stubApi({
      '/api/v1/people': [kofi],
      '/api/v1/people/features': { finder: true },
      'POST /api/v1/people/ask': { people: [{ membershipId: 'k', name: 'Kofi Mensah', jobTitle: 'Engineer', reason: 'Runs the clusters' }] },
    });
    render(<TooltipProvider><Directory initial={{}} /></TooltipProvider>);
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Your question'), 'Kubernetes');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Runs the clusters')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/v1/people/ask')!.body).toEqual({ question: 'Kubernetes' });
  });
});

describe('teams & departments', () => {
  it('shows heads and leads, links to unit pages, and edits a department', async () => {
    const calls = stubApi({
      '/api/v1/departments': [{ id: 'd1', organisationId: 'o1', parentId: null, name: 'Engineering', members: 2, headId: 'a' }],
      '/api/v1/teams': [{ id: 't1', departmentId: 'd1', name: 'Payments', memberIds: ['k'], leadId: 'k' }],
      '/api/v1/organisations': [{ id: 'o1', name: 'Acme', primary: true, departments: 1, people: 2 }],
      '/api/v1/people': [kofi, card('a', 'Amara Okafor')],
      'PUT /api/v1/departments/d1': { id: 'd1', organisationId: 'o1', parentId: null, name: 'Product Engineering', members: 2, headId: 'a' },
    });
    const { container } = render(<TooltipProvider><TeamsPage /></TooltipProvider>);
    expect(await screen.findByRole('link', { name: 'Engineering' })).toHaveAttribute('href', '/people/departments/d1');
    expect(screen.getByRole('link', { name: 'Payments' })).toHaveAttribute('href', '/people/teams/t1');
    expect(await screen.findByText('Head: Amara Okafor')).toBeInTheDocument();
    expect(screen.getByText('Lead: Kofi Mensah')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Actions for Engineering' }));
    await user.click(await screen.findByRole('menuitem', { name: /Edit/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit department' });
    const name = within(dialog).getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Product Engineering');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/v1/departments/d1')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT' && c.path === '/api/v1/departments/d1')!.body).toMatchObject({ name: 'Product Engineering', headId: 'a', parentId: null });
  });
});
