import axe from 'axe-core';

/**
 * Runs axe against WCAG 2.x A/AA rules and returns violations.
 *
 * jsdom has no layout or rendering, so axe cannot measure colour contrast
 * here: those checks come back "incomplete", not passed. Contrast is checked
 * separately against the token values (see contrast.test.ts).
 */
export async function axeViolations(node: Element = document.body) {
  const result = await axe.run(node, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: { 'color-contrast': { enabled: false } },
  });
  return result.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
}
