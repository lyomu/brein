// @vitest-environment node
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * The type scale (ADR 0039) and the rules that keep screens on it: sizes come from tokens, headings
 * from Heading, forms from Field, and dropdowns from the design system.
 */
const SCALE = { '3xs': 10, '2xs': 11, xs: 12, sm: 13, card: 15, section: 17, title: 22 };
const WIKI = { h4: 14, h3: 16, h2: 20, h1: 24, 'page-title': 40 };
const root = join(__dirname, '..', '..', '..');
const library = join(root, 'packages/design-system/src');
const web = join(root, 'apps/web/src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

/** Every match of a pattern, as `file: text`, in files the filter keeps. */
function find(dirs: string[], pattern: RegExp, keep: (file: string) => boolean = () => true): string[] {
  return dirs.flatMap(files).flatMap((file) => {
    const name = relative(root, file).replaceAll('\\', '/');
    if (!keep(name)) return [];
    return [...readFileSync(file, 'utf8').matchAll(pattern)].map((m) => `${name}: ${m[0].slice(0, 80)}`);
  });
}

const isWiki = (f: string) => /components\/wiki|lib\/wiki|globals\.css$/.test(f);

describe('type scale', () => {
  it('defines exactly the agreed sizes', () => {
    const tokens = readFileSync(join(library, 'styles/tokens.css'), 'utf8');
    const sizes = Object.fromEntries([...tokens.matchAll(/--text-([\w-]+):\s*(\d+)px;/g)].filter((m) => !m[1]!.includes('line-height')).map((m) => [m[1], Number(m[2])]));
    expect(sizes).toEqual({ ...SCALE, ...WIKI });
  });

  it('uses no size outside the scale', () => {
    expect(find([library, web], /\btext-(base|lg|\d?xl)\b|\btext-\[\d+(\.\d+)?(px|rem)\]/g)).toEqual([]);
  });

  it('keeps the smallest size to the names under the rail icons', () => {
    expect(find([web], /\btext-3xs\b/g, (f) => !f.endsWith('shell/rail.tsx'))).toEqual([]);
  });

  it('keeps the wiki sizes inside the wiki', () => {
    expect(find([library, web], /\btext-(page-title|h[1-4])\b/g, (f) => !isWiki(f) && !f.endsWith('tokens.css'))).toEqual([]);
  });
});

describe('screens use the shared components', () => {
  it('takes headings from Heading', () => {
    // The new-task title box is typed into, not a heading, and is sized like the page title on purpose.
    const titleInputs = (f: string) => f.endsWith('work/new-task-dialog.tsx');
    expect(find([web], /<h[1-3][\s>]|\btext-(card|section|title)\b/g, (f) => !isWiki(f)).filter((m) => !(titleInputs(m.split(':')[0]!) && m.endsWith('text-title')))).toEqual([]);
  });

  it('has no hand-written page header bar', () => {
    // The task's reading-pane header (Inbox) is a pane's bar, not a page's.
    expect(find([web], /<(header|div) className="flex h-12 [^"]*border-b[^"]*"/g, (f) => !/chat-page|components\/wiki|work\/task-page/.test(f))).toEqual([]);
  });

  it('has no plain select', () => {
    expect(find([web], /<select[\s>]/g)).toEqual([]);
  });

  it('gives every dropdown option its own value', () => {
    // An empty value belongs only to a fixed choice such as "No release", never to a list of options.
    expect(find([web], /value: '', label: [^'"`\s]/g)).toEqual([]);
  });

  it('puts visibly labelled controls in Field, which sets the gap', () => {
    expect(find([web], /<div(?: className="[^"]*")?>\s*<Label htmlFor=(?![^>]*sr-only)[^>]*>[^<]*<\/Label>\s*<(Input|Textarea|Select|Dropdown|PasswordInput)\b/g)).toEqual([]);
  });

  it('gives password boxes the show button', () => {
    expect(find([web], /<(Input|input)\b[^>]*type="password"/g)).toEqual([]);
  });
});
