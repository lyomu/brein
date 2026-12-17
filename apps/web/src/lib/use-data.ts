'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { errorMessage } from './api';
import { PREVIEW } from './host';

/**
 * Loads data with `load`; `reload` loads it again. `key` names what's loaded (reloads when it
 * changes); pass null to skip loading. In preview mode it returns `fallback`.
 */
export function useData<T>(key: string | null, load: () => Promise<T>, fallback: T) {
  const [data, setData] = useState<T | null>(PREVIEW ? fallback : null);
  const [error, setError] = useState<string | null>(null);
  const loader = useRef(load);
  loader.current = load;

  const reload = useCallback(async () => {
    if (PREVIEW || key === null) return;
    try {
      setData(await loader.current());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [key]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, reload };
}
