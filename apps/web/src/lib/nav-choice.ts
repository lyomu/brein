import { makeCall } from './api-call';

const call = makeCall('/api/v1/preferences');

/**
 * How a person arranged the menu in one company (B3-7): the order of the areas and the ones moved
 * to More. Saved to their account, so it follows them to any device. It only tidies the menu: roles
 * still decide what someone can open, and a hidden area still opens from search or a link.
 */
export interface NavChoice {
  order: string[];
  hidden: string[];
}

export const DEFAULT_CHOICE: NavChoice = { order: [], hidden: [] };

export const loadNavChoice = () => call<NavChoice>('GET', '/navigation');
export const saveNavChoice = (c: NavChoice) => call<NavChoice>('PUT', '/navigation', c);
export const resetNavChoice = () => call<NavChoice>('DELETE', '/navigation');

export const sameChoice = (a: NavChoice, b: NavChoice) =>
  a.order.join() === b.order.join() && [...a.hidden].sort().join() === [...b.hidden].sort().join();

/**
 * Puts items in the person's order. Items missing from it, such as areas added in a later release,
 * keep their default place next to the item before them, so they always show up.
 */
export function ordered<T extends { id: string }>(items: T[], order: string[]): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out = order.filter((id, n) => byId.has(id) && order.indexOf(id) === n).map((id) => byId.get(id)!);
  items.forEach((item, n) => {
    if (out.includes(item)) return;
    const before = items.slice(0, n).reverse().find((p) => out.includes(p));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, item);
  });
  return out;
}

/** The items to show and the ones in More. Fixed items always show. */
export function arrange<T extends { id: string }>(items: T[], choice: NavChoice, fixed: ReadonlySet<string>): { shown: T[]; more: T[] } {
  const all = ordered(items, choice.order);
  const hidden = (i: T) => choice.hidden.includes(i.id) && !fixed.has(i.id);
  return { shown: all.filter((i) => !hidden(i)), more: all.filter(hidden) };
}
