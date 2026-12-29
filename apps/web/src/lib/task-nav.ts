/*
 * Previous and next on a task's page ("3 / 122"), in the order of the list it was opened from. Lists
 * remember what they showed in this tab; nothing leaves the browser.
 */
import { scopedKey } from '@/lib/company';

const KEY = 'task-nav';

export interface TaskNavList {
  /** Where the list is, to go back to it. */
  href: string;
  label: string;
  keys: string[];
}

export function rememberTaskList(list: TaskNavList) {
  try {
    sessionStorage.setItem(scopedKey(KEY), JSON.stringify({ ...list, keys: list.keys.slice(0, 2000) }));
  } catch {
    // Private mode or full storage: the arrows just don't show.
  }
}

export function taskNeighbours(key: string): { list: TaskNavList; index: number; prev: string | null; next: string | null } | null {
  try {
    const raw = sessionStorage.getItem(scopedKey(KEY));
    if (!raw) return null;
    const list = JSON.parse(raw) as TaskNavList;
    if (!Array.isArray(list.keys)) return null;
    const index = list.keys.indexOf(key);
    if (index === -1) return null;
    return { list, index, prev: list.keys[index - 1] ?? null, next: list.keys[index + 1] ?? null };
  } catch {
    return null;
  }
}

/** True when a key press is typing, so single-letter shortcuts leave it alone. */
export function isTyping(e: KeyboardEvent): boolean {
  const t = e.target;
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.getAttribute('role') === 'combobox';
}

/** True when a shortcut should not fire: typing, a modifier held, or a dialog or menu open. */
export function shortcutBlocked(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.altKey || isTyping(e)) return true;
  if ((e.metaKey || e.ctrlKey) && e.key !== '.') return true;
  return typeof document !== 'undefined' && !!document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]:not([data-shortcuts-ok])');
}
