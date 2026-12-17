'use client';

import { useCallback, useEffect, useState } from 'react';

import { api, errorMessage } from './api';
import { PREVIEW } from './host';

/**
 * Loads an API resource; `reload` fetches it again. Pass null to skip loading. In preview mode
 * it returns `fallback`.
 */
export function useData<T>(path: string | null, fallback: T) {
  const [data, setData] = useState<T | null>(PREVIEW ? fallback : null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (PREVIEW || path === null) return;
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [path]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, reload };
}
