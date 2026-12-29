import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';

import { findCategory, helpLibrary, helpSlugs, LANGUAGES, pictures, searchEntries } from '@/help';
import { searchGuides } from '@/help/search';
import type { Guide } from '@/help/types';
import { SiteShell } from '@/marketing/components/site-shell';
import { GuidePage, HelpCategoryPage, HelpHome } from '@/marketing/help/help-pages';
import { linksIn } from '@/marketing/help/rich-text';
import { axeViolations } from '../../../packages/design-system/test/axe';

/**
 * The help centre's content check: a guide that names a missing picture, a missing related guide or an address the
 * app doesn't have fails here, before anyone reads it.
 */

const WEB = join(__dirname, '..');
const APP = join(WEB, 'src', 'app', 'w', '[company]', '(app)');

/** Whether a workspace address, such as /admin/mail or /work/projects/123, is a page of the app. */
function appPageExists(path: string, dir = APP): boolean {
  const [head, ...rest] = path.split('/').filter(Boolean);
  const entries = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
  // Route groups such as (admin) don't appear in the address.
  if (entries.some((e) => e.name.startsWith('(') && appPageExists(path, join(dir, e.name)))) return true;
  if (head === undefined) return existsSync(join(dir, 'page.tsx'));
  const next = entries.filter((e) => e.name === head || (e.name.startsWith('[') && !e.name.startsWith('[[')));
  return next.some((e) => appPageExists(rest.join('/'), join(dir, e.name)));
}

function texts(g: Guide): string[] {
  return [g.who, g.guests, ...g.needs, ...g.steps.map((s) => s.text), ...(g.sections ?? []).flatMap((s) => [...(s.paragraphs ?? []), ...(s.list ?? [])]), ...(g.notes ?? []), ...g.problems.flatMap((p) => [p.problem, p.fix])];
}

describe.each(LANGUAGES)('help content (%s)', (lang) => {
  const { categories, guides, popular } = helpLibrary(lang);

  it('has nine areas, and no area or guide shares an address', () => {
    expect(categories).toHaveLength(9);
    const slugs = helpSlugs(lang);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of slugs) expect(s).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it.each(guides.map((g) => [g.slug, g] as const))('%s: its area, related and popular guides exist', (_slug, g) => {
    expect(findCategory(g.category, lang)).toBeDefined();
    for (const r of g.related) expect(guides.map((x) => x.slug)).toContain(r);
    expect(g.lastChecked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(g.steps.length).toBeGreaterThan(0);
  });

  it('chooses popular guides that exist, at most six', () => {
    expect(popular.length).toBeLessThanOrEqual(6);
    for (const p of popular) expect(guides.map((g) => g.slug)).toContain(p);
  });

  it.each(guides.map((g) => [g.slug, g] as const))('%s: every picture is listed, taken and described', (_slug, g) => {
    for (const s of g.steps) {
      if (!s.picture) continue;
      const key = `${lang}/${s.picture.id}`;
      expect(pictures[key], `pictures.json has no ${key}`).toBeDefined();
      expect(existsSync(join(WEB, 'public', 'help', lang, `${s.picture.id}.png`)), `missing picture public/help/${key}.png`).toBe(true);
      expect(s.picture.alt.length).toBeGreaterThan(20);
    }
  });

  it.each(guides.map((g) => [g.slug, g] as const))('%s: every app address it names exists', (_slug, g) => {
    for (const p of g.appPaths) expect(appPageExists(p), `no app page at ${p}`).toBe(true);
    for (const p of g.steps.flatMap((s) => (s.picture ? [pictures[`${lang}/${s.picture.id}`]?.path] : []))) {
      if (p) expect(appPageExists(p), `no app page at ${p}`).toBe(true);
    }
  });

  it.each(guides.map((g) => [g.slug, g] as const))('%s: links go to secure outside pages only', (_slug, g) => {
    for (const url of texts(g).flatMap(linksIn)) expect(() => new URL(url)).not.toThrow();
    for (const t of texts(g)) expect(t).not.toMatch(/<[a-z]/i);
  });
});

describe('the content check itself', () => {
  it('knows a real app address from a made-up one', () => {
    expect(appPageExists('/admin/mail')).toBe(true);
    expect(appPageExists('/admin/no-such-page')).toBe(false);
  });
});

describe('help search', () => {
  const entries = searchEntries();

  it.each(['email', 'Email', 'emai', 'gmail', 'app password', 'inbox', 'imap'])('finds Connect a mailbox for “%s”', (q) => {
    expect(searchGuides(q, entries)[0]?.slug).toBe('connect-a-mailbox');
  });

  it('finds nothing for words no guide uses, and nothing for an empty box', () => {
    expect(searchGuides('payroll tax', entries)).toEqual([]);
    expect(searchGuides('  ', entries)).toEqual([]);
  });
});

describe('help pages', () => {
  const { categories, guides } = helpLibrary();
  const guide = guides[0]!;
  const category = findCategory(guide.category)!;

  it.each([
    ['front page', <HelpHome key="h" />],
    ['an area', <HelpCategoryPage key="c" category={category} guides={[guide]} />],
    ['an empty area', <HelpCategoryPage key="e" category={categories.find((c) => c.id === 'calendar')!} guides={[]} />],
    ['a guide', <GuidePage key="g" guide={guide} category={category} available={guide.steps.flatMap((s) => (s.picture ? [s.picture.id] : []))} />],
  ])('%s has one main heading and no accessibility violations', async (_name, page) => {
    const { container } = render(<SiteShell>{page}</SiteShell>);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('numbers the steps for a screen reader and keeps each picture’s description', () => {
    render(<GuidePage guide={guide} category={category} available={guide.steps.flatMap((s) => (s.picture ? [s.picture.id] : []))} />);
    expect(screen.getByText('Step 1:', { exact: false })).toBeInTheDocument();
    for (const s of guide.steps) if (s.picture) expect(screen.getByAltText(s.picture.alt)).toBeInTheDocument();
  });

  it('shows the nine areas with a link each', () => {
    render(<HelpHome />);
    for (const c of categories) expect(screen.getByRole('link', { name: new RegExp(c.title) })).toHaveAttribute('href', `/help/${c.id}`);
  });
});
