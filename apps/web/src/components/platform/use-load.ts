'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { errorMessage } from '@/lib/api';

/** Loads once and again on reload(); keeps what is on screen while reloading. */
export function useLoad<T>(load: () => Promise<T>) {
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
  }, [reload]);
  return { data, error, reload };
}
