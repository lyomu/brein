import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * People are picked one way across the app (ADR 0039): PeoplePicker for several, PersonSelect for one.
 * Screens once built their own lists of tick boxes and plain dropdowns of names, each looking
 * different; this test stops a new one creeping in.
 */

const src = resolve(__dirname, '../src');

/** Files allowed a hand-built list, with the reason. Keep it short. */
const exceptions: Record<string, string> = {
  'components/people/people-picker.tsx': 'the shared picker itself',
};

const handBuilt = [
  // A tick box per person.
  /<Checkbox[^>]*checked=\{[^}]*\.membershipId/,
  // A plain select with one item per person.
  /<SelectItem[^>]*value=\{\w+\.membershipId\}/,
  // A plain dropdown fed the shared people list.
  /<Dropdown[^>]*options=\{[^}]*people\.options/,
  // The record form's plain select fed the people list; use type: 'person'.
  /type: 'select'[^}]*options: (people\.options|reports)\b/,
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

describe('picking people', () => {
  it('uses PeoplePicker or PersonSelect, never a hand-built list', () => {
    const offenders = files(src)
      .map((path) => relative(src, path).replaceAll('\\', '/'))
      .filter((path) => !exceptions[path])
      .filter((path) => {
        const text = readFileSync(join(src, path), 'utf8').replace(/\s+/g, ' ');
        return handBuilt.some((rule) => rule.test(text));
      });
    expect(offenders).toEqual([]);
  });
});
