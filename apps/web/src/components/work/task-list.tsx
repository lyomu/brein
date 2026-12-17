'use client';

import { useMemo, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  AvatarPlaceholder,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  Icon,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@company-brain/design-system';

import { priorities, statuses, tasks, type Task } from './sample-tasks';

type View = 'active' | 'backlog' | 'all';
type GroupBy = 'status' | 'assignee' | 'priority';
type Breakdown = 'assignee' | 'label' | 'priority' | 'project';

const views: Record<View, (t: Task) => boolean> = {
  active: (t) => ['todo', 'in_progress', 'in_review'].includes(t.status),
  backlog: (t) => t.status === 'backlog',
  all: () => true,
};

const NO_ASSIGNEE = 'No assignee';
const statusOf = (key: string) => statuses.find((s) => s.key === key)!;
const priorityOf = (key: number) => priorities.find((p) => p.key === key)!;

/** The value a task has for a breakdown or grouping, as a display string. */
function valueOf(t: Task, by: Breakdown | GroupBy): string {
  switch (by) {
    case 'assignee':
      return t.assignee ?? NO_ASSIGNEE;
    case 'priority':
      return priorityOf(t.priority).label;
    case 'status':
      return statusOf(t.status).label;
    case 'label':
      return t.label;
    case 'project':
      return t.project;
  }
}

/** Group order: config order for status and priority, most tasks first for people. */
function groupOrder(list: Task[], by: GroupBy): string[] {
  if (by === 'status') return statuses.map((s) => s.label);
  if (by === 'priority') return priorities.map((p) => p.label);
  const counts = countBy(list, 'assignee');
  return [...counts.keys()];
}

function countBy(list: Task[], by: Breakdown): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of list) m.set(valueOf(t, by), (m.get(valueOf(t, by)) ?? 0) + 1);
  return new Map([...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

/**
 * Pill-style switcher (looks like pill tabs). A group of pressed/unpressed
 * buttons rather than tabs, because it filters one list instead of showing
 * separate tab panels.
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex gap-1 rounded-lg bg-secondary p-1', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            o.value === value ? 'bg-card text-foreground shadow-sm' : 'text-body hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function PersonAvatar({ name }: { name: string | null }) {
  if (!name) return <AvatarPlaceholder size="sm" />;
  return (
    <Avatar size="sm">
      <AvatarFallback name={name} />
    </Avatar>
  );
}

function GroupIcon({ by, value }: { by: GroupBy; value: string }) {
  if (by === 'status') {
    const s = statuses.find((x) => x.label === value)!;
    return <Icon name={s.icon} size={16} className={s.className} />;
  }
  if (by === 'priority') {
    const p = priorities.find((x) => x.label === value)!;
    return <Icon name={p.icon} size={16} className={p.className} />;
  }
  return <PersonAvatar name={value === NO_ASSIGNEE ? null : value} />;
}

function TaskRow({ task }: { task: Task }) {
  const s = statusOf(task.status);
  const p = priorityOf(task.priority);
  return (
    <li className="group flex h-10 items-center gap-3 border-b border-border px-4 text-sm last:border-b-0 hover:bg-secondary/60">
      <Icon name={p.icon} size={16} label={`Priority: ${p.label}`} className={cn('shrink-0', p.className)} />
      <span className="w-16 shrink-0 text-xs text-muted-foreground">{task.id}</span>
      <Icon name={s.icon} size={16} label={`Status: ${s.label}`} className={cn('shrink-0', s.className)} />
      <span className="min-w-0 flex-1 truncate text-foreground">{task.title}</span>
      <span className="hidden shrink-0 items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-body xl:inline-flex">
        <Icon name="deployed_code" size={14} /> {task.project}
      </span>
      <span className="hidden shrink-0 rounded-full border border-border px-2 py-0.5 text-xs text-body lg:inline">{task.label}</span>
      <span className="shrink-0" title={task.assignee ?? NO_ASSIGNEE}>
        <PersonAvatar name={task.assignee} />
        <span className="sr-only">Assignee: {task.assignee ?? NO_ASSIGNEE}</span>
      </span>
      <span className="w-12 shrink-0 text-right text-xs text-muted-foreground">{task.due}</span>
    </li>
  );
}

/**
 * Linear-style task list: view tabs, display options, collapsible groups with
 * counts, compact rows, and a breakdown panel that filters the list.
 */
export function TaskList() {
  const [view, setView] = useState<View>('active');
  const [groupBy, setGroupBy] = useState<GroupBy>('status');
  const [breakdown, setBreakdown] = useState<Breakdown>('assignee');
  const [filter, setFilter] = useState<{ by: Breakdown; value: string } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [panelOpen, setPanelOpen] = useState(true);
  const [starred, setStarred] = useState(false);

  const inView = useMemo(() => tasks.filter(views[view]), [view]);
  const visible = useMemo(
    () => (filter ? inView.filter((t) => valueOf(t, filter.by) === filter.value) : inView),
    [inView, filter],
  );
  const groups = groupOrder(visible, groupBy)
    .map((name) => ({ name, items: visible.filter((t) => valueOf(t, groupBy) === name) }))
    .filter((g) => g.items.length > 0);
  const breakdownRows = countBy(inView, breakdown);

  function toggleGroup(name: string) {
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header: breadcrumb, favourite, main action */}
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="text-muted-foreground">Engineering</span>
          <Icon name="chevron_right" size={16} className="text-faint-foreground" />
          <h1 className="font-semibold text-foreground">Tasks</h1>
        </nav>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Favourite"
          aria-pressed={starred}
          onClick={() => setStarred((s) => !s)}
        >
          <Icon name="star" size={16} filled={starred} className={starred ? '!text-warning' : undefined} />
        </Button>
        <div className="ml-auto">
          <Button size="sm" onClick={() => toast('New task: coming soon.')}>
            <Icon name="add" size={16} /> New task
          </Button>
        </div>
      </div>

      {/* Toolbar: views, filter, display, panel toggle */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <Segmented
          label="Views"
          value={view}
          onChange={setView}
          options={[
            { value: 'active', label: 'Active' },
            { value: 'backlog', label: 'Backlog' },
            { value: 'all', label: 'All tasks' },
          ]}
        />
        {filter && (
          <button
            type="button"
            onClick={() => setFilter(null)}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-primary-subtle px-2.5 text-xs font-medium text-primary-subtle-foreground hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {filter.value}
            <Icon name="close" size={14} label="Clear filter" />
          </button>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Filter" onClick={() => toast('Filters: coming soon.')}>
                <Icon name="filter_list" size={18} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Filter</TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Display options">
                <Icon name="tune" size={18} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel>Group by</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={groupBy} onValueChange={(v) => setGroupBy(v as GroupBy)}>
                <DropdownMenuRadioItem value="status">Status</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="assignee">Assignee</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="priority">Priority</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={panelOpen ? 'Hide breakdown' : 'Show breakdown'}
                aria-pressed={panelOpen}
                onClick={() => setPanelOpen((o) => !o)}
                className="hidden lg:inline-flex"
              >
                <Icon name="right_panel_open" size={18} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Breakdown</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Grouped list */}
        <div className="min-w-0 flex-1 overflow-y-auto p-3">
          {groups.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">No tasks in this view.</p>}
          {groups.map((g) => {
            const isOpen = !collapsed.has(g.name);
            return (
              <section key={g.name} aria-label={`${g.name}, ${g.items.length} tasks`} className="mb-3">
                <div className="flex h-9 items-center gap-2 rounded-md bg-secondary px-2">
                  <button
                    type="button"
                    onClick={() => toggleGroup(g.name)}
                    aria-expanded={isOpen}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded text-left text-sm focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon name={isOpen ? 'expand_more' : 'chevron_right'} size={16} className="text-muted-foreground" />
                    <GroupIcon by={groupBy} value={g.name} />
                    <span className="truncate font-medium text-foreground">{g.name}</span>
                    <span className="text-xs text-muted-foreground">{g.items.length}</span>
                  </button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Add task to ${g.name}`} onClick={() => toast('New task: coming soon.')}>
                    <Icon name="add" size={16} />
                  </Button>
                </div>
                {isOpen && (
                  <ul className="mt-1">
                    {g.items.map((t) => (
                      <TaskRow key={t.id} task={t} />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>

        {/* Breakdown panel: counts by assignee, label, priority or project; click to filter */}
        {panelOpen && (
          <aside aria-label="Breakdown" className="hidden w-72 shrink-0 overflow-y-auto border-l border-border p-3 lg:block">
            <Segmented
              label="Break down by"
              value={breakdown}
              onChange={setBreakdown}
              className="flex w-full"
              options={[
                { value: 'assignee', label: 'Assignees' },
                { value: 'label', label: 'Labels' },
                { value: 'priority', label: 'Priority' },
                { value: 'project', label: 'Projects' },
              ]}
            />
            <ul className="mt-3 space-y-1">
              {[...breakdownRows.entries()].map(([name, count]) => {
                const selected = filter?.by === breakdown && filter.value === name;
                return (
                  <li key={name}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setFilter(selected ? null : { by: breakdown, value: name })}
                      className={cn(
                        'flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                        selected ? 'bg-primary-subtle text-primary-subtle-foreground' : 'text-body hover:bg-secondary',
                      )}
                    >
                      {breakdown === 'assignee' && <PersonAvatar name={name === NO_ASSIGNEE ? null : name} />}
                      {breakdown === 'priority' && (
                        <Icon name={priorities.find((p) => p.label === name)!.icon} size={16} className="text-muted-foreground" />
                      )}
                      {breakdown === 'label' && <Icon name="label" size={16} className="text-muted-foreground" />}
                      {breakdown === 'project' && <Icon name="deployed_code" size={16} className="text-muted-foreground" />}
                      <span className="flex-1 truncate">{name}</span>
                      <span className="text-xs text-muted-foreground">{count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {visible.length} tasks shown
      </p>
    </div>
  );
}
