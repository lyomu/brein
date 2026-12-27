'use client';

import { useMemo, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  cn,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Icon,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@company-brain/design-system';

import { client, unwrap } from '@/lib/api';
import { sampleMembers } from '@/lib/sample-data';
import { useData } from '@/lib/use-data';
import { assignableAgents, KIND_INFO, statusColor, PRIORITIES, TASK_KINDS, type AssignableAgent, type StatusDef, type TaskKind } from '@/lib/work';
import type { MentionPerson } from '@/lib/work-editor';

export interface PickOption {
  value: string;
  label: string;
  icon?: string;
  iconClass?: string;
  /** Show initials instead of an icon. */
  person?: boolean;
  /** The signed-in person: "(you)" is shown beside the name, never part of it. */
  you?: boolean;
  group?: string;
  hint?: string;
  shortcut?: string;
}

/**
 * A searchable menu in a popover for one property. Single choice closes it; several (labels) keeps
 * it open. Can offer to create what was typed.
 */
export function Picker({
  label,
  options,
  value,
  multi,
  onChange,
  onCreate,
  disabled,
  open: openProp,
  onOpenChange,
  children,
  triggerClassName,
  align = 'start',
  emptyText,
}: {
  label: string;
  options: PickOption[];
  value: string | string[] | null;
  multi?: boolean;
  onChange: (value: string) => void;
  onCreate?: (text: string) => void;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
  triggerClassName?: string;
  align?: 'start' | 'end';
  /** Said when there is nothing to choose and nothing typed, such as a project with no labels yet. */
  emptyText?: string;
}) {
  const [own, setOwn] = useState(false);
  const [search, setSearch] = useState('');
  const open = openProp ?? own;
  const setOpen = (o: boolean) => {
    if (!o) setSearch('');
    (onOpenChange ?? setOwn)(o);
  };
  const chosen = (v: string) => (Array.isArray(value) ? value.includes(v) : value === v);
  const groups = useMemo(() => {
    const m = new Map<string, PickOption[]>();
    for (const o of options) m.set(o.group ?? '', [...(m.get(o.group ?? '') ?? []), o]);
    return [...m.entries()];
  }, [options]);
  const typed = search.trim();
  const canCreate = onCreate && typed && !options.some((o) => o.label.toLowerCase() === typed.toLowerCase());

  return (
    <Popover open={open} onOpenChange={(o) => !disabled && setOpen(o)}>
      <PopoverTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          className={cn(
            'inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md px-2 text-left text-sm text-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent',
            triggerClassName,
          )}
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        className="w-64 p-0"
        onKeyDown={(e) => {
          // Linear's number keys: with nothing typed, a digit picks the option that carries it.
          if (search || e.metaKey || e.ctrlKey || e.altKey) return;
          const hit = options.find((o) => o.shortcut === e.key);
          if (!hit) return;
          e.preventDefault();
          onChange(hit.value);
          if (!multi) setOpen(false);
        }}
      >
        <Command label={label}>
          <CommandInput placeholder={onCreate ? 'Find or create…' : 'Find…'} value={search} onValueChange={setSearch} className="h-9" />
          <CommandList>
            <CommandEmpty>{canCreate ? null : typed ? 'Nothing matches.' : (emptyText ?? (onCreate ? 'Nothing yet. Type to create one.' : 'Nothing to choose yet.'))}</CommandEmpty>
            {groups.map(([group, items]) => (
              <CommandGroup key={group || 'all'} heading={group || undefined}>
                {items.map((o) => (
                  <CommandItem
                    key={o.value}
                    value={`${o.label}${o.you ? ' you' : ''} ${o.value}`}
                    onSelect={() => {
                      onChange(o.value);
                      if (!multi) setOpen(false);
                    }}
                  >
                    {o.person ? (
                      <Avatar size="sm"><AvatarFallback name={o.label} /></Avatar>
                    ) : o.icon ? (
                      <Icon name={o.icon} size={16} className={o.iconClass} />
                    ) : null}
                    <span className="min-w-0 flex-1 truncate">
                      {o.label}
                      {o.you && <span className="text-muted-foreground"> (you)</span>}
                    </span>
                    {o.hint && <span className="text-xs text-muted-foreground">{o.hint}</span>}
                    {o.shortcut && <kbd className="text-xs text-faint-foreground">{o.shortcut}</kbd>}
                    {chosen(o.value) && <Icon name="check" size={16} className="text-primary" label="Chosen" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            {canCreate && (
              <CommandGroup>
                <CommandItem value={`create ${typed}`} onSelect={() => { onCreate!(typed); setSearch(''); }}>
                  <Icon name="add" size={16} /> Create “{typed}”
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Active workspace members to assign and mention, and the agents the signed-in person may give tasks to. */
export function useWorkPeople() {
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const agents = useData('work-agents', () => assignableAgents(), [] as AssignableAgent[]);
  const people: MentionPerson[] = useMemo(
    () => (Array.isArray(members.data) ? members.data : []).filter((m) => m.kind === 'member' && m.status === 'active').map((m) => ({ id: m.membershipId, name: m.name })),
    [members.data],
  );
  const names = useMemo(() => Object.fromEntries((Array.isArray(members.data) ? members.data : []).map((m) => [m.membershipId, m.name])), [members.data]);
  return { people, names, agents: Array.isArray(agents.data) ? agents.data : [] };
}

export const statusOptions = (statuses: StatusDef[]): PickOption[] =>
  statuses.map((s) => ({ value: s.key, label: s.name, icon: KIND_INFO[s.kind].icon, iconClass: statusColor(s.kind, s.name) }));

export const priorityOptions: PickOption[] = PRIORITIES.map((p) => ({ value: String(p.key), label: p.label, icon: p.icon, iconClass: p.className }));

export const kindOptions: PickOption[] = TASK_KINDS.map((k) => ({ value: k.key, label: k.label, icon: k.icon, iconClass: k.className }));

/** People first (you at the top), then agents; an agent's runs act for you. */
export function assigneeOptions(people: MentionPerson[], agents: AssignableAgent[], meId: string): PickOption[] {
  const sorted = [...people].sort((a, b) => (a.id === meId ? -1 : b.id === meId ? 1 : a.name.localeCompare(b.name)));
  return [
    { value: '', label: 'No assignee', icon: 'person_off', iconClass: 'text-muted-foreground' },
    ...sorted.map((p) => ({ value: `membership:${p.id}`, label: p.name, you: p.id === meId, person: true, group: 'People' })),
    ...agents.map((a) => ({ value: `agent:${a.id}`, label: a.name, icon: 'smart_toy', iconClass: 'text-primary', group: 'AI agents', hint: 'Agent' })),
  ];
}

/** "membership:id" or "agent:id" from the assignee picker. */
export function parseAssignee(v: string): { assigneeId: string; assigneeType: 'membership' | 'agent' } | null {
  const [type, id] = v.split(':');
  if (!id || (type !== 'membership' && type !== 'agent')) return null;
  return { assigneeId: id, assigneeType: type };
}

/** A task type's icon; `decorative` where the type is named nearby, such as beside a page's title. */
export function KindIcon({ kind, size = 16, decorative = false }: { kind: TaskKind | undefined; size?: number; decorative?: boolean }) {
  const k = TASK_KINDS.find((x) => x.key === kind) ?? TASK_KINDS[0]!;
  return <Icon name={k.icon} size={size} className={k.className} label={decorative ? undefined : k.label} />;
}
