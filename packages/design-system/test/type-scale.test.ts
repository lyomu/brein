// @vitest-environment node
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Product rule: no text larger than 12px. Hierarchy comes from weight and colour. The one
 * exception is the wiki's page title and in-page headings (ADR 0013), which only wiki files use.
 */
const MAX_PX = 12;
const WIKI_SIZES = /^(page-title|h[1-4])$/;
const root = join(__dirname, '..', '..', '..');
const sourceDirs = [join(root, 'packages/design-system/src'), join(root, 'apps/web/src')];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

describe('type scale', () => {
  it('defines no font size above 12px', () => {
    const tokens = readFileSync(join(root, 'packages/design-system/src/styles/tokens.css'), 'utf8');
    const sizes = [...tokens.matchAll(/--text-([\w-]+?):\s*(\d+(?:\.\d+)?)px;/g)]
      .filter((m) => !m[0].includes('line-height') && !WIKI_SIZES.test(m[1]!))
      .map((m) => Number(m[2]));
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) expect(size).toBeLessThanOrEqual(MAX_PX);
  });

  it('uses no text size class or arbitrary size above 12px', () => {
    const offenders: string[] = [];
    for (const file of sourceDirs.flatMap(files)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\btext-(base|lg|\d?xl)\b/g)) offenders.push(`${file}: ${m[0]}`);
      for (const m of text.matchAll(/\btext-\[(\d+(?:\.\d+)?)(px|rem)\]/g)) {
        const px = m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
        if (px > MAX_PX) offenders.push(`${file}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the wiki-only sizes inside wiki files', () => {
    const offenders: string[] = [];
    for (const file of sourceDirs.flatMap(files)) {
      if (/[\\/](wiki|globals\.css$)/.test(file.slice(root.length)) || /tokens\.css$/.test(file)) continue;
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\btext-(page-title|h[1-4])\b/g)) offenders.push(`${file}: ${m[0]}`);
    }
    expect(offenders).toEqual([]);
  });

  it('caps wiki headings at 40px', () => {
    const tokens = readFileSync(join(root, 'packages/design-system/src/styles/tokens.css'), 'utf8');
    const wiki = [...tokens.matchAll(/--text-(page-title|h[1-4]):\s*(\d+)px;/g)].map((m) => Number(m[2]));
    expect(wiki).toHaveLength(5);
    for (const size of wiki) expect(size).toBeLessThanOrEqual(40);
  });
});
