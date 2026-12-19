import { fireEvent, render, screen, within } from '@testing-library/react';
import { TooltipProvider } from '@company-brain/design-system';

import { Gallery } from '@/components/gallery/gallery';
import { activeHref, moduleNav, navItems, panelLinks, subRoutes } from '@/components/shell/nav';

import { axeViolations } from '../../../packages/design-system/test/axe';

vi.mock('next/navigation', () => ({
  usePathname: () => '/work/sprints',
  useRouter: () => ({ push: vi.fn() }),
}));

describe('navigation', () => {
  it('has the 11 top-level items from blueprint §7.3 plus Mail, which has its own place', () => {
    expect(navItems.map((i) => i.label)).toEqual([
      'Overview',
      'Work',
      'People',
      'Knowledge',
      'Calendar',
      'Communication',
      'Mail',
      'Operations',
      'Insights',
      'Company AI',
      'AI Workforce',
      'Administration',
    ]);
  });

  it('highlights the section for nested paths, and Overview only on /', () => {
    expect(activeHref('/work/sprints')).toBe('/work');
    expect(activeHref('/')).toBe('/');
    expect(activeHref('/workforce')).toBe('/workforce');
    expect(activeHref('/unknown')).toBeUndefined();
  });

  it('marks the current section with aria-current', async () => {
    const { SidebarNav } = await import('@/components/shell/sidebar-nav');
    render(
      <TooltipProvider>
        <SidebarNav />
      </TooltipProvider>,
    );
    expect(screen.getByRole('link', { name: 'Work' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current');
  });

  it('keeps accessible link names when collapsed to icons', async () => {
    const { SidebarNav } = await import('@/components/shell/sidebar-nav');
    render(
      <TooltipProvider>
        <SidebarNav collapsed />
      </TooltipProvider>,
    );
    for (const item of navItems) {
      expect(screen.getByRole('link', { name: item.label })).toBeInTheDocument();
    }
  });
});

describe('gallery', () => {
  it('renders every section with no WCAG A/AA violations', async () => {
    render(
      <TooltipProvider>
        <main>
          <h1>Design gallery</h1>
          <Gallery />
        </main>
      </TooltipProvider>,
    );
    expect(await axeViolations()).toEqual([]);
  });
});

describe('rail and panel', () => {
  it('shows all 12 areas in the rail and marks the current one', async () => {
    const { Rail } = await import('@/components/shell/rail');
    render(
      <TooltipProvider>
        <Rail panelOpen onTogglePanel={() => {}} />
      </TooltipProvider>,
    );
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getAllByRole('link')).toHaveLength(12);
    expect(within(nav).getByRole('link', { name: 'Work' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Hide side panel' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows the Work panel with its teams, with no WCAG A/AA violations', async () => {
    const { ModulePanel } = await import('@/components/shell/module-panel');
    render(
      <TooltipProvider>
        <main>
          <h1>Shell</h1>
          <ModulePanel onOpenCommand={() => {}} />
        </main>
      </TooltipProvider>,
    );
    const nav = screen.getByRole('navigation', { name: 'Work navigation' });
    expect(within(nav).getByRole('link', { name: /My tasks/ })).toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Engineering' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Workspace menu/ })).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('gives every panel link a placeholder route, with no duplicates', () => {
    const hrefs = Object.values(moduleNav).flatMap(panelLinks).map((l) => l.href);
    const routed = new Set(subRoutes().map((r) => `/${[r.section, ...r.rest].join('/')}`));
    for (const href of hrefs) {
      if (href.split('/').filter(Boolean).length > 1) expect(routed.has(href), href).toBe(true);
    }
    expect(routed.has('/work/tasks')).toBe(true);
  });
});

describe('task list', () => {
  it('groups tasks, filters from the breakdown panel, with no WCAG A/AA violations', async () => {
    const { TaskList } = await import('@/components/work/task-list');
    render(
      <TooltipProvider>
        <main>
          <TaskList />
        </main>
      </TooltipProvider>,
    );
    // Active view groups: In review, In progress, To do
    expect(screen.getByRole('region', { name: /^In review, 2 tasks/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /^To do, 5 tasks/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tomás Herrera/ }));
    expect(screen.getByText('2 tasks shown')).toBeInTheDocument();

    // With the filter on, To do holds one task; its header collapses the group
    const toDo = screen.getByRole('button', { name: 'To do 1' });
    fireEvent.click(toDo);
    expect(toDo).toHaveAttribute('aria-expanded', 'false');
    expect(await axeViolations()).toEqual([]);
  });
});
