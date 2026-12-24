import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CreateProvider } from '@/components/shell/create';
import { ProjectsPage } from '@/components/work/projects-page';

import { axeViolations } from '../../../packages/design-system/test/axe';

vi.hoisted(() => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
    if (url.includes('/auth/csrf')) return json({ token: 't' });
    if (url.includes('/work/projects')) {
      return json([{ id: 'p1', key: 'ENG', name: 'Billing rebuild', description: 'Move to the new provider', status: 'active', ownerId: 'm1',
        ownerName: 'Tomas Herrera', workspaceAccess: 'viewer', taskCount: 10, doneCount: 4, labels: ['finance'], archived: false,
        access: 'owner', targetDate: null }]);
    }
    return json({});
  }) as typeof fetch;
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/work/projects', useParams: () => ({}) }));

describe('Projects page', () => {
  it('lists projects and opens the new-project form, with no accessibility problems', async () => {
    const { container } = render(<CreateProvider><ProjectsPage /></CreateProvider>);
    expect(await screen.findByText('Billing rebuild')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: /new project/i }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
