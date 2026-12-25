'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  Button,
  Checkbox,
  cn,
  Dropdown,
  EmptyState,
  Icon,
  Page,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@company-brain/design-system';

import { useCreate } from '@/components/shell/create';
import { shortDate } from '@/lib/dates';
import { HEALTH_LABEL, type Health } from '@/lib/portfolios';
import { useRealtimeEvent } from '@/lib/realtime';
import { useData } from '@/lib/use-data';
import { listProjects, priorityOf, PRIORITIES, type Project } from '@/lib/work';
import { NewProjectDialog } from './new-project-dialog';
import { HealthBadge, PriorityIcon, ProjectIcon, projectStatusOptions, Sparkline, StatusIcon } from './project-bits';
import { PROJECT_STATUS } from './project-details';
import { Picker } from './task-pickers';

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

function writeQuery(q: ProjectsQuery) {
  const sp = new URLSearchParams();
  for (const k of ['status', 'priority', 'lead', 'health'] as const) if (q[k]?.length) sp.set(k, q[k]!.join(','));
  if (q.group && q.group !== 'none') sp.set('group', q.group);
  if (q.sort && q.sort !== 'manual') sp.set('sort', q.sort);
  const s = sp.toString();
  window.history.replaceState(window.history.state, '', `${window.location.pathname}${s ? `?${s}` : ''}`);
}

const percent = (p: Project) => (p.taskCount ? Math.round((100 * p.doneCount) / p.taskCount) : 0);
const HEALTHS: Health[] = ['on_track', 'at_risk', 'off_track'];
const STATUS_ORDER: Project['status'][] = ['active', 'planned', 'paused', 'done', 'cancelled'];

function sortProjects(list: Project[], sort: ProjectsQuery['sort']): Project[] {
  const out = [...list];
  const by = <T,>(f: (p: Project) => T, desc = false) => (a: Project, b: Project) => {
    const x = f(a);
    const y = f(b);
    return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1);
  };
  if (sort === 'name') out.sort(by((p) => p.name.toLowerCase()));
  if (sort === 'target') out.sort(by((p) => p.targetDate ?? '9999'));
  if (sort === 'priority') out.sort(by((p) => (p.priority ? p.priority : -1), true));
  if (sort === 'progress') out.sort(by(percent, true));
  if (sort === 'created') out.sort(by((p) => p.createdAt ?? '', true));
  return out;
}

/** Work → Projects: every project the person can see as a table, the way Linear lists them. */
export function ProjectsPage({ initial = {} }: { initial?: ProjectsQuery }) {
  const create = useCreate();
  const router = useRouter();
  const { data, error, reload } = useData('work-projects', () => listProjects(), []);
  const [q, setQ] = useState<ProjectsQuery>(initial);
  const [selected, setSelected] = useState<string[]>([]);
  const [draft, setDraft] = useState<string | null>(initial.draft ?? null);
  useRealtimeEvent((e) => {
    if (e.type === 'work.project_changed') void reload();
  });
  useEffect(() => writeQuery(q), [q]);

  const projects = useMemo(() => (Array.isArray(data) ? data : []), [data]);
  const leads = useMemo(() => [...new Map(projects.map((p) => [p.ownerId, p.ownerName])).entries()].map(([value, label]) => ({ value, label, person: true })), [projects]);
  const shown = useMemo(() => {
    const keep = projects.filter(
      (p) =>
        (!q.status?.length || q.status.includes(p.status)) &&
        (!q.priority?.length || q.priority.includes(String(p.priority ?? 0))) &&
        (!q.lead?.length || q.lead.includes(p.ownerId)) &&
        (!q.health?.length || q.health.includes(p.health?.health ?? 'none')),
    );
    return sortProjects(keep, q.sort);
  }, [projects, q]);
  const groups = useMemo(() => {
    if (!q.group || q.group === 'none') return [{ key: 'all', label: '', items: shown }];
    const m = new Map<string, { key: string; label: string; items: Project[] }>();
    const keyOf = (p: Project) =>
      q.group === 'status' ? [p.status, PROJECT_STATUS[p.status]] : q.group === 'lead' ? [p.ownerId, p.ownerName] : [String(p.priority ?? 0), priorityOf(p.priority ?? 0).label];
    for (const p of shown) {
      const [k, label] = keyOf(p) as [string, string];
      if (!m.has(k)) m.set(k, { key: k, label, items: [] });
      m.get(k)!.items.push(p);
    }
    const order = (k: string) => (q.group === 'status' ? STATUS_ORDER.indexOf(k as Project['status']) : q.group === 'priority' ? -Number(k || 0) || 1 : 0);
    return [...m.values()].sort((a, b) => order(a.key) - order(b.key) || a.label.localeCompare(b.label));
  }, [shown, q.group]);

  const set = (patch: Partial<ProjectsQuery>) => setQ((cur) => ({ ...cur, ...patch }));
  const toggle = (k: 'status' | 'priority' | 'lead' | 'health', v: string) => {
    const cur = q[k] ?? [];
    set({ [k]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  const filtered = Boolean(q.status?.length || q.priority?.length || q.lead?.length || q.health?.length);
  const count = (k: 'status' | 'priority' | 'lead' | 'health') => (q[k]?.length ? ` · ${q[k]!.length}` : '');
  const chip = 'inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border px-2 text-sm hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring';

  return (
    <Page
      title="Projects"
      actions={
        <Button size="sm" onClick={create.project}>
          <Icon name="add" size={16} /> New project
        </Button>
      }
      toolbar={
        <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Filter and display">
          <Picker label="Filter by status" multi options={projectStatusOptions} value={q.status ?? []} onChange={(v) => toggle('status', v)} triggerClassName={chip}>
            <Icon name="filter_list" size={16} className="text-muted-foreground" /> Status{count('status')}
          </Picker>
          <Picker
            label="Filter by priority"
            multi
            options={PRIORITIES.map((p) => ({ value: String(p.key), label: p.label, icon: p.icon, iconClass: p.className }))}
            value={q.priority ?? []}
            onChange={(v) => toggle('priority', v)}
            triggerClassName={chip}
          >
            Priority{count('priority')}
          </Picker>
          <Picker label="Filter by lead" multi options={leads} value={q.lead ?? []} onChange={(v) => toggle('lead', v)} triggerClassName={chip}>
            Lead{count('lead')}
          </Picker>
          <Picker
            label="Filter by health"
            multi
            options={[...HEALTHS.map((h) => ({ value: h, label: HEALTH_LABEL[h] })), { value: 'none', label: 'No updates' }]}
            value={q.health ?? []}
            onChange={(v) => toggle('health', v)}
            triggerClassName={chip}
          >
            Health{count('health')}
          </Picker>
          {filtered && (
            <Button variant="ghost" size="sm" onClick={() => set({ status: [], priority: [], lead: [], health: [] })}>
              Clear filters
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Dropdown
              aria-label="Group by"
              size="sm"
              className="w-40"
              value={q.group ?? 'none'}
              onChange={(v) => set({ group: v as ProjectsQuery['group'] })}
              options={[
                { value: 'none', label: 'No grouping' },
                { value: 'status', label: 'Group by status' },
                { value: 'lead', label: 'Group by lead' },
                { value: 'priority', label: 'Group by priority' },
              ]}
            />
            <Dropdown
              aria-label="Sort by"
              size="sm"
              className="w-40"
              value={q.sort ?? 'manual'}
              onChange={(v) => set({ sort: v as ProjectsQuery['sort'] })}
              options={[
                { value: 'manual', label: 'Newest first' },
                { value: 'name', label: 'Sort by name' },
                { value: 'target', label: 'Sort by target date' },
                { value: 'priority', label: 'Sort by priority' },
                { value: 'progress', label: 'Sort by progress' },
                { value: 'created', label: 'Sort by created' },
              ]}
            />
          </div>
        </div>
      }
    >
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {data && projects.length === 0 && (
        <EmptyState icon="deployed_code" title="No projects yet" description="Start one to give your tasks a home." cta={{ label: 'New project', onClick: create.project }} />
      )}
      {projects.length > 0 && shown.length === 0 && <p className="text-sm text-muted-foreground">No projects match these filters.</p>}
      {shown.length > 0 && (
        <Table aria-label="Projects">
          <TableHeader>
            <TableRow>
              <TableHead className="w-8"><span className="sr-only">Select</span></TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Health</TableHead>
              <TableHead className="w-10"><span className="sr-only">Priority</span></TableHead>
              <TableHead>Lead</TableHead>
              <TableHead>Target date</TableHead>
              <TableHead className="text-right">Tasks</TableHead>
              <TableHead>Status</TableHead>
              <TableHead><span className="sr-only">Progress, last eight weeks</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((g) => (
              <Group key={g.key} label={g.label} items={g.items} selected={selected} onSelect={(id, on) => setSelected((s) => (on ? [...s, id] : s.filter((x) => x !== id)))} onOpen={(id) => router.push(`/work/projects/${id}`)} />
            ))}
          </TableBody>
        </Table>
      )}
      {selected.length > 0 && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {selected.length} selected ·{' '}
          <Button variant="ghost" size="sm" onClick={() => setSelected([])}>Clear selection</Button>
        </p>
      )}
      {draft && <NewProjectDialog draftId={draft} onClose={() => { setDraft(null); void reload(); }} />}
    </Page>
  );
}

function Group({
  label,
  items,
  selected,
  onSelect,
  onOpen,
}: {
  label: string;
  items: Project[];
  selected: string[];
  onSelect: (id: string, on: boolean) => void;
  onOpen: (id: string) => void;
}) {
  return (
    <>
      {label && (
        <TableRow className="bg-secondary/50 hover:bg-secondary/50">
          <TableCell colSpan={9} className="py-1.5 text-xs font-semibold text-body">
            {label} <span className="font-normal text-muted-foreground">{items.length}</span>
          </TableCell>
        </TableRow>
      )}
      {items.map((p) => {
        const on = selected.includes(p.id);
        return (
          <TableRow key={p.id} className="group cursor-pointer" data-state={on ? 'selected' : undefined} onClick={() => onOpen(p.id)}>
            <TableCell onClick={(e) => e.stopPropagation()}>
              <Checkbox
                aria-label={`Select ${p.name}`}
                checked={on}
                onCheckedChange={(v) => onSelect(p.id, v === true)}
                className={cn('opacity-0 focus-visible:opacity-100 group-hover:opacity-100', on && 'opacity-100')}
              />
            </TableCell>
            <TableCell>
              <span className="flex min-w-0 items-center gap-2">
                <ProjectIcon icon={p.icon} color={p.color} />
                <Link href={`/work/projects/${p.id}`} onClick={(e) => e.stopPropagation()} className="truncate font-medium text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                  {p.name}
                </Link>
                {p.currentMilestone && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
                    <Icon name="change_history" size={12} /> {p.currentMilestone.name}
                  </span>
                )}
              </span>
            </TableCell>
            <TableCell><HealthBadge health={p.health ?? null} /></TableCell>
            <TableCell><PriorityIcon priority={p.priority ?? 0} /></TableCell>
            <TableCell>
              <span className="flex items-center gap-1.5 text-sm">
                <Avatar size="sm"><AvatarFallback name={p.ownerName} /></Avatar>
                <span className="hidden truncate xl:inline">{p.ownerName}</span>
              </span>
            </TableCell>
            <TableCell className="text-sm text-body">{p.targetDate ? shortDate(p.targetDate) : <span className="text-faint-foreground">—</span>}</TableCell>
            <TableCell className="text-right text-sm tabular-nums text-body">{p.taskCount}</TableCell>
            <TableCell>
              <span className="inline-flex items-center gap-1.5 text-sm tabular-nums">
                <StatusIcon status={p.status} /> {percent(p)}%
              </span>
            </TableCell>
            <TableCell><Sparkline points={p.progressSeries ?? []} label={`${p.name} progress`} /></TableCell>
          </TableRow>
        );
      })}
    </>
  );
}
