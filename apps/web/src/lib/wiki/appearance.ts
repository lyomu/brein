'use client';

import { useCallback, useSyncExternalStore } from 'react';

export type WikiFont = 'default' | 'serif' | 'mono';
export type Appearance = { font: WikiFont; small: boolean; wide: boolean };

const KEY = 'cb-wiki-appearance';
const DEFAULT: Appearance = { font: 'default', small: false, wide: false };
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: Appearance } = { raw: null, value: DEFAULT };

function read(): Appearance {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    /* storage can be blocked; the defaults are fine */
  }
  if (raw === cache.raw) return cache.value;
  let value = DEFAULT;
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<Appearance>) : {};
    value = {
      font: parsed.font === 'serif' || parsed.font === 'mono' ? parsed.font : 'default',
      small: parsed.small === true,
      wide: parsed.wide === true,
    };
  } catch {
    /* a damaged value falls back to the defaults */
  }
  cache = { raw, value };
  return value;
}

/** How this person likes wiki pages to look (font, small text, full width), kept in this browser. */
export function useAppearance(): [Appearance, (patch: Partial<Appearance>) => void] {
  const value = useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => void listeners.delete(notify);
    },
    read,
    () => DEFAULT,
  );
  const update = useCallback((patch: Partial<Appearance>) => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch }));
    } catch {
      /* the change still applies for this visit through the listeners below */
    }
    cache = { raw: null, value: { ...read(), ...patch } };
    listeners.forEach((l) => l());
  }, []);
  return [value, update];
}
