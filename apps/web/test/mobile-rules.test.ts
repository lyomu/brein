import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * Company Brain is used on phones like an app (ADR 0039, mobile). Three mistakes break that quietly,
 * because they look fine on a desktop; this test stops them creeping back in.
 */

const src = resolve(__dirname, '../src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

/** Every class string in a file: the text of "…" , '…' and `…` literals that hold Tailwind classes. */
function classStrings(text: string): string[] {
  return [...text.matchAll(/(["'`])((?:(?!\1)[^\n])*)\1/g)].map((m) => m[2]!).filter((s) => /\b(opacity|grid-cols|w)-/.test(s));
}

const all = files(src).map((path) => ({ path: relative(src, path).replaceAll('\\', '/'), text: readFileSync(path, 'utf8') }));

function offenders(test: (cls: string) => boolean, exceptions: Record<string, string> = {}) {
  return all
    .filter((f) => !exceptions[f.path])
    .flatMap((f) => classStrings(f.text).filter(test).map((cls) => `${f.path}: ${cls.slice(0, 120)}`));
}

describe('mobile', () => {
  it('shows on touch screens whatever it reveals on hover', () => {
    // Phones have no hover: an action that only appears on hover can never be reached there.
    const hoverOnly = (cls: string) =>
      /(^|\s)opacity-0(\s|$)/.test(cls) && /group-hover(\/\w+)?:opacity-100/.test(cls) && !/touch:(group-focus-within:)?opacity-100/.test(cls);
    expect(offenders(hoverOnly)).toEqual([]);
  });

  it('starts many-column grids at one column on a phone', () => {
    // Three or more columns don't fit 390px; start at one (or two) and widen from sm, md or lg up.
    const exceptions: Record<string, string> = {
      'components/calendar/month-view.tsx': 'the seven days of a week',
      'components/wiki/blocks/data-views.tsx': 'a calendar block: the seven days of a week',
      'components/chat/emoji-picker.tsx': 'small emoji, eight to a row',
      'components/work/project-bits.tsx': 'small icons, eight to a row',
      'components/work/project-overview.tsx': 'three short numbers',
      'components/wiki/slash-previews.tsx': 'a tiny picture of a table',
      'components/wiki/bubble-toolbar.tsx': 'a small grid of colour swatches',
      'components/shell/mobile-tab-bar.tsx': 'the phone tab bar itself: five tabs',
    };
    const bare = (cls: string) => /(^|\s)grid-cols-[3-9](\s|$)/.test(cls) && !/(sm|md|lg|xl|@\w+):grid-cols-/.test(cls);
    expect(offenders(bare, exceptions)).toEqual([]);
  });

  it('never fixes a width wider than a phone', () => {
    // 24rem (384px) and up overflows a 360-390px screen unless capped or set from a breakpoint up.
    const exceptions: Record<string, string> = {
      'components/mail/message-card.tsx': 'a popover: Popover caps its width at the screen',
    };
    const wide = (cls: string) =>
      /(^|\s)w-(96|\[(2[4-9]|[3-9]\d)rem\]|\[(3[89]\d|[4-9]\d\d)px\])(\s|$)/.test(cls) && !/max-w-/.test(cls);
    expect(offenders(wide, exceptions)).toEqual([]);
  });
});
