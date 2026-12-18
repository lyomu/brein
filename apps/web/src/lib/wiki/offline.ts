/*
 * Keeps wiki edits and chosen pages on this device so a dropped connection or a reload doesn't lose
 * work (p1-24). Everything is keyed by workspace host and person, so one person's copy is never
 * offered to another on a shared browser, and it is wiped on sign-out. It is not encrypted.
 * Without IndexedDB (old browsers, tests) every call quietly does nothing.
 */
import type { WikiPage } from '../api';

const DB = 'cb-offline';
const VERSION = 1;
const PENDING = 'pending';
const PAGES = 'pages';
const MARKED = 'cb-offline-pages';

export type OfflineScope = string;

/** Who the stored data belongs to: this workspace's host and the signed-in person. */
export function offlineScope(membershipId: string): OfflineScope {
  return `${typeof location === 'undefined' ? '' : location.host}|${membershipId}`;
}

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(PENDING);
      req.result.createObjectStore(PAGES);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function run<T>(storeName: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, mode);
      const req = fn(tx.objectStore(storeName));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result ?? null);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

const key = (scope: OfflineScope, pageId: string) => `${scope}|${pageId}`;

/** Unsent edits for one page, as one merged update. Used by LivePage. */
export function pendingStore(scope: OfflineScope, pageId: string) {
  return {
    load: () => run<string>(PENDING, 'readonly', (s) => s.get(key(scope, pageId))),
    save: async (update: string | null) => {
      await run<unknown>(PENDING, 'readwrite', (s) => (update === null ? s.delete(key(scope, pageId)) : s.put(update, key(scope, pageId))) as IDBRequest<unknown>);
    },
  };
}

export async function cachePage(scope: OfflineScope, page: WikiPage): Promise<void> {
  await run(PAGES, 'readwrite', (s) => s.put({ page, savedAt: Date.now() }, key(scope, page.id)));
}

export async function readCachedPage(scope: OfflineScope, pageId: string): Promise<{ page: WikiPage; savedAt: number } | null> {
  return run(PAGES, 'readonly', (s) => s.get(key(scope, pageId)));
}

function markedSet(scope: OfflineScope): Set<string> {
  try {
    const all = JSON.parse(localStorage.getItem(MARKED) ?? '{}') as Record<string, string[]>;
    return new Set(all[scope] ?? []);
  } catch {
    return new Set();
  }
}

export const isAvailableOffline = (scope: OfflineScope, pageId: string) => markedSet(scope).has(pageId);

/** Chooses whether a page is kept on this device for reopening without a connection. */
export async function setAvailableOffline(scope: OfflineScope, page: WikiPage | null, pageId: string, on: boolean): Promise<void> {
  const set = markedSet(scope);
  if (on) set.add(pageId);
  else set.delete(pageId);
  try {
    const all = JSON.parse(localStorage.getItem(MARKED) ?? '{}') as Record<string, string[]>;
    all[scope] = [...set];
    localStorage.setItem(MARKED, JSON.stringify(all));
  } catch {
    /* storage may be unavailable; the choice just isn't remembered */
  }
  if (on && page) await cachePage(scope, page);
  if (!on) await run(PAGES, 'readwrite', (s) => s.delete(key(scope, pageId)));
}

/** Wipes everything kept on this device; called on sign-out. */
export async function clearOffline(): Promise<void> {
  try {
    localStorage.removeItem(MARKED);
  } catch {
    /* nothing to clear */
  }
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
