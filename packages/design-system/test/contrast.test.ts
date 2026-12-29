// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * WCAG AA text contrast for the token pairs components actually use, in both
 * themes. axe cannot measure contrast in jsdom, so this reads the hex values
 * straight from tokens.css.
 */

const css = readFileSync(fileURLToPath(new URL('../src/styles/tokens.css', import.meta.url)), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!]));
}

const light = block(':root');
const dark = { ...light, ...block('.dark') };

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function ratio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const WIKI = ['grey', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'];

/** [text, background] pairs used for body-size text. */
const textPairs: [string, string][] = [
  ['foreground', 'background'],
  ['foreground', 'card'],
  ['body', 'card'],
  ['muted-foreground', 'background'],
  ['muted-foreground', 'card'],
  ['body', 'secondary'], // neutral badge, pill tabs
  ['primary-foreground', 'primary'],
  ['destructive-foreground', 'destructive'],
  ['primary-subtle-foreground', 'primary-subtle'],
  ['success-subtle-foreground', 'success-subtle'],
  ['warning-subtle-foreground', 'warning-subtle'],
  ['destructive-subtle-foreground', 'destructive-subtle'],
  ['info-subtle-foreground', 'info-subtle'],
  ['primary', 'card'], // outline / link buttons, active tab
  ['sidebar-foreground', 'sidebar'],
  ['sidebar-muted', 'sidebar'], // group headings, rail labels
  ['sidebar-muted', 'shell'], // rail names
  ['sidebar-foreground', 'panel'],
  ['sidebar-muted', 'panel'],
  ['sidebar-foreground-active', 'sidebar-accent'], // selected nav item
  ['sidebar-foreground', 'sidebar-hover'],
  // wiki text colours on the page and on their own highlight, and body text on every highlight
  ...WIKI.flatMap((c): [string, string][] => [
    [`wiki-${c}`, 'background'],
    [`wiki-${c}`, 'card'],
    ['foreground', `wiki-${c}-bg`],
  ]),
  // avatar initials on every person colour
  ...Array.from({ length: 15 }, (_, i): [string, string] => ['avatar-foreground', `avatar-${i + 1}`]),
];

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme', (_name, t) => {
  it.each(textPairs)('%s on %s meets 4.5:1', (fg, bg) => {
    expect(t[fg], fg).toBeDefined();
    expect(t[bg], bg).toBeDefined();
    expect(ratio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
  });

  it('focus ring meets 3:1 against the background (non-text contrast)', () => {
    expect(ratio(t.ring!, t.background!)).toBeGreaterThanOrEqual(3);
  });
});
