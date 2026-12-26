'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { errorMessage } from './api';
import { PREVIEW } from './host';

/**
 * Loads data with `load`; `reload` loads it again. `key` names what's loaded (reloads when it
 * changes); pass null to skip loading. In preview mode it returns `fallback`.
 * Only the latest request is kept: an answer that arrives after a newer request started (or after
 * the key changed) is dropped, so a slow reply can't replace newer data.
 */
export function useData<T>(key: string | null, load: () => Promise<T>, fallback: T) {
  const [data, setData] = useState<T | null>(PREVIEW ? fallback : null);
  const [error, setError] = useState<string | null>(null);
  const loader = useRef(load);
  loader.current = load;
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (PREVIEW || key === null) return;
    const ticket = ++latest.current;
    try {
      const value = await loader.current();
      if (ticket !== latest.current) return;
      setData(value);
      setError(null);
    } catch (e) {
      if (ticket !== latest.current) return;
      setError(errorMessage(e));
    }
  }, [key]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, reload };
}
