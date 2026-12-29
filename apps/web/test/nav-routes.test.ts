import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { moduleNav, navItems, panelLinks, sectionLanding } from '@/components/shell/nav';

/**
 * Every menu link must open a real screen, not a placeholder. The menu was once
 * written ahead of the features and pointed at "X is coming" pages; this test
 * stops that drift happening again.
 */

const appDir = resolve(__dirname, '../src/app/w/[company]/(app)');

/** Links allowed to have no page file of their own, with the reason. Keep it short. */
const exceptions: Record<string, string> = {};

const pathOf = (href: string) => href.split(/[?#]/)[0] ?? href;
const pageFile = (href: string) => resolve(appDir, ...pathOf(href).split('/').filter(Boolean), 'page.tsx');
const hasPage = (href: string) => existsSync(pageFile(href));

describe('menu links', () => {
  it('every panel link has a matching route file', () => {
    const hrefs = [...new Set(Object.values(moduleNav).flatMap(panelLinks).map((l) => l.href))];
    const missing = hrefs.filter((h) => !hasPage(h) && !exceptions[h]);
    expect(missing).toEqual([]);
  });

  it('every main menu item has a page, or redirects to a section screen that has one', () => {
    const redirect = readFileSync(resolve(appDir, '[section]/page.tsx'), 'utf8');
    expect(redirect).toContain('redirect(`/w/${company}${sectionLanding(item)}`)');
    for (const item of navItems) {
      if (hasPage(item.href) || exceptions[item.href]) continue;
      const landing = sectionLanding(item);
      expect(hasPage(landing), `${item.href} lands on ${landing}`).toBe(true);
    }
  });

  it('has no placeholder catch-all left behind', () => {
    expect(existsSync(resolve(appDir, '[section]/[...rest]'))).toBe(false);
    expect(readFileSync(resolve(appDir, '[section]/page.tsx'), 'utf8')).not.toMatch(/is coming/);
  });

  it('shows no fixed counts in the menu', () => {
    for (const link of Object.values(moduleNav).flatMap(panelLinks)) {
      expect(link).not.toHaveProperty('count');
    }
  });

  it('lands Work on My tasks and People on the directory', () => {
    const byId = (id: string) => navItems.find((i) => i.id === id)!;
    expect(sectionLanding(byId('work'))).toBe('/work/my-tasks');
    expect(sectionLanding(byId('people'))).toBe('/people/directory');
  });
});
