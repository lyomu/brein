'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { errorMessage } from '@/lib/api';

/** Loads once, again on reload(), and again when anything in deps changes; keeps what is on screen while reloading. */
export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[] = []) {
  const latest = useRef(load);
  latest.current = load;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setData(await latest.current());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, ...deps]);
  return { data, error, reload };
}
