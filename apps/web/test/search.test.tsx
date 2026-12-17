import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SearchPage } from '@/components/search/search-page';
import { CommandCentre } from '@/components/shell/command-centre';
import { sampleSearch } from '@/lib/sample-data';

import { axeViolations } from '../../../packages/design-system/test/axe';

// The API client captures fetch when its module loads, so the stand-in must exist before any import.
const api = vi.hoisted(() => {
  const state = { calls: [] as URL[] };
  const results = [
    { id: 'm-1', type: 'person', title: 'Kofi Mensah', subtitle: 'Backend Engineer · Engineering', link: '/people/directory?q=Kofi%20Mensah' },
    { id: 't-1', type: 'team', title: 'Platform', subtitle: 'Engineering', link: '/people/teams#team-t-1' },
  ];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://localhost');
    state.calls.push(url);
    const types = url.searchParams.getAll('types');
    const body = { query: url.searchParams.get('q'), semantic: false, results: results.filter((r) => !types.length || types.includes(r.type)) };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return state;
});

const nav = vi.hoisted(() => ({ q: 'kof' }));
const push = vi.fn();
const replace = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/search',
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams({ q: nav.q }),
}));

beforeEach(() => {
  api.calls = [];
  push.mockReset();
  replace.mockReset();
  nav.q = 'kof';
});

describe('search page', () => {
  it('opens with the query from the address and lists what the API found', async () => {
    const { container } = render(<SearchPage />);
    const list = await screen.findByRole('list', { name: 'Search results' });
    await waitFor(() => expect(within(list).getAllByRole('link')).toHaveLength(2));
    expect(within(list).getByRole('link', { name: /Kofi Mensah/ })).toHaveAttribute('href', '/people/directory?q=Kofi%20Mensah');
    expect(api.calls.at(-1)?.searchParams.get('q')).toBe('kof');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('narrows to one kind of result', async () => {
    render(<SearchPage />);
    await screen.findByRole('link', { name: /Kofi Mensah/ });
    await userEvent.click(screen.getByRole('button', { name: 'Teams' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: /Kofi Mensah/ })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: /Platform/ })).toBeInTheDocument();
    expect(api.calls.at(-1)?.searchParams.getAll('types')).toEqual(['team']);
  });

  it('asks for a query before searching, and never calls the API for punctuation', async () => {
    nav.q = ' ?! ';
    render(<SearchPage />);
    expect(screen.getByText('Search your workspace', { selector: 'h3, p, div' })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 250));
    expect(api.calls).toHaveLength(0);
  });
});

describe('command centre', () => {
  it('shows matches as you type and opens the one you pick', async () => {
    render(<CommandCentre open onOpenChange={() => {}} />);
    await userEvent.type(screen.getByRole('combobox'), 'kof');
    const option = await screen.findByRole('option', { name: /Kofi Mensah/ });
    await userEvent.click(option);
    expect(push).toHaveBeenCalledWith('/people/directory?q=Kofi%20Mensah');
  });

  it('offers the full results page', async () => {
    render(<CommandCentre open onOpenChange={() => {}} />);
    await userEvent.type(screen.getByRole('combobox'), 'plat');
    await userEvent.click(await screen.findByRole('option', { name: /See all results/ }));
    expect(push).toHaveBeenCalledWith('/search?q=plat');
  });
});

describe('preview search', () => {
  it('matches the start of words in names and context', () => {
    expect(sampleSearch('nai').map((r) => `${r.type}:${r.title}`)).toContain('location:Nairobi office');
    expect(sampleSearch('core', ['department'])).toEqual([]);
    expect(sampleSearch('!!')).toEqual([]);
  });
});
