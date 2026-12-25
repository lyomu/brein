'use client';

import { useEffect, useState } from 'react';

import { client, errorMessage, unwrap, type SearchResult, type SearchType } from './api';
import { PREVIEW } from './host';
import { sampleSearch } from './sample-data';

/** How each kind of result is named and drawn, in the order groups are shown. */
export const SEARCH_TYPES: { type: SearchType; label: string; plural: string; icon: string }[] = [
  { type: 'person', label: 'Person', plural: 'People', icon: 'person' },
  { type: 'team', label: 'Team', plural: 'Teams', icon: 'groups' },
  { type: 'department', label: 'Department', plural: 'Departments', icon: 'corporate_fare' },
  { type: 'location', label: 'Place', plural: 'Places', icon: 'location_on' },
  { type: 'page', label: 'Page', plural: 'Pages', icon: 'description' },
  { type: 'project', label: 'Project', plural: 'Projects', icon: 'deployed_code' },
  { type: 'task', label: 'Task', plural: 'Tasks', icon: 'task_alt' },
  { type: 'mail', label: 'Conversation', plural: 'Mail', icon: 'mail' },
  { type: 'customer', label: 'Customer record', plural: 'Customers', icon: 'handshake' },
];

export function searchType(type: SearchType) {
  return SEARCH_TYPES.find((t) => t.type === type) ?? SEARCH_TYPES[0]!;
}

/** True when the query has something to search for (letters or digits). */
export function hasWords(query: string) {
  return /[\p{L}\p{N}]/u.test(query);
}

/**
 * Searches the workspace as you type: waits briefly after the last keystroke, and ignores
 * answers to older queries that arrive late.
 */
export function useSearch(query: string, options: { types?: SearchType[]; limit?: number; delay?: number } = {}) {
  const { types, limit = 20, delay = 150 } = options;
  const typesKey = types?.join(',') ?? '';
  const [state, setState] = useState<{ query: string; results: SearchResult[]; error: string | null }>({
    query: '',
    results: [],
    error: null,
  });
  const q = query.trim();

  useEffect(() => {
    if (!hasWords(q)) {
      setState({ query: q, results: [], error: null });
      return;
    }
    let current = true;
    const wanted = typesKey ? (typesKey.split(',') as SearchType[]) : undefined;
    const timer = setTimeout(async () => {
      try {
        const found = PREVIEW
          ? sampleSearch(q, wanted, limit)
          : (await unwrap(client.GET('/api/v1/search', { params: { query: { q, types: wanted, limit } } }))).results;
        if (current) setState({ query: q, results: found, error: null });
      } catch (e) {
        if (current) setState({ query: q, results: [], error: errorMessage(e) });
      }
    }, delay);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, typesKey, limit, delay]);

  return { ...state, loading: hasWords(q) && state.query !== q };
}
