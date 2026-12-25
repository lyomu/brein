/* The projects list's filters, grouping and sort as they sit in the address bar. Plain code, so the page (a server component) can read them. */

export interface ProjectsQuery {
  status?: string[];
  priority?: string[];
  lead?: string[];
  health?: string[];
  group?: 'none' | 'status' | 'lead' | 'priority';
  sort?: 'manual' | 'name' | 'target' | 'priority' | 'progress' | 'created';
  draft?: string;
}

/** Reads the list's choices from the address bar (the page hands over its searchParams). */
export function parseProjectsQuery(sp: Record<string, string | string[] | undefined>): ProjectsQuery {
  const list = (k: string) => {
    const v = sp[k];
    const s = Array.isArray(v) ? v.join(',') : v;
    return s ? s.split(',').filter(Boolean) : undefined;
  };
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined));
  const group = one('group');
  const sort = one('sort');
  return {
    status: list('status'),
    priority: list('priority'),
    lead: list('lead'),
    health: list('health'),
    group: group === 'status' || group === 'lead' || group === 'priority' ? group : undefined,
    sort: sort === 'name' || sort === 'target' || sort === 'priority' || sort === 'progress' || sort === 'created' ? sort : undefined,
    draft: one('draft'),
  };
}
