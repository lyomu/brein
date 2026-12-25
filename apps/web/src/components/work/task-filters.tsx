'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  Field,
  Icon,
  Input,
  Switch,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  deleteView,
  DUE_WINDOWS,
  PRIORITIES,
  saveView,
  TASK_KINDS,
  updateView,
  type GroupBy,
  type SavedView,
  type StatusDef,
  type TaskFilter,
  type TaskKind,
  type ViewQuery,
} from '@/lib/work';
import type { MentionPerson } from '@/lib/work-editor';

export const GROUPS: { key: GroupBy; label: string }[] = [
  { key: 'status', label: 'Status' },
  { key: 'assignee', label: 'Assignee' },
  { key: 'priority', label: 'Priority' },
  { key: 'kind', label: 'Type' },
  { key: 'label', label: 'Label' },
  { key: 'none', label: 'No grouping' },
];

const toggle = <T,>(list: T[] | undefined, v: T) => ((list ?? []).includes(v) ? (list ?? []).filter((x) => x !== v) : [...(list ?? []), v]);
const keep = (e: Event) => e.preventDefault();

/** Filter by status, assignee, priority, type, label and due date. Choices combine: all must hold. */
export function FilterMenu({ filter, onChange, statuses, people, labels, meId }: {
  filter: TaskFilter;
  onChange: (f: TaskFilter) => void;
  statuses: StatusDef[];
  people: MentionPerson[];
  labels: string[];
  meId: string;
}) {
  const set = (patch: Partial<TaskFilter>) => onChange({ ...filter, ...patch });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm"><Icon name="filter_list" size={16} /> Filter</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><Icon name="radio_button_checked" size={16} /> Status</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {statuses.map((s) => (
              <DropdownMenuCheckboxItem key={s.key} checked={filter.statuses?.includes(s.key) ?? false} onSelect={keep} onCheckedChange={() => set({ statuses: toggle(filter.statuses, s.key) })}>{s.name}</DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><Icon name="person" size={16} /> Assignee</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
            <DropdownMenuCheckboxItem checked={filter.assignees?.includes('me') ?? false} onSelect={keep} onCheckedChange={() => set({ assignees: toggle(filter.assignees, 'me') })}>Me</DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem checked={filter.assignees?.includes('none') ?? false} onSelect={keep} onCheckedChange={() => set({ assignees: toggle(filter.assignees, 'none') })}>No assignee</DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            {people.filter((p) => p.id !== meId).map((p) => (
              <DropdownMenuCheckboxItem key={p.id} checked={filter.assignees?.includes(p.id) ?? false} onSelect={keep} onCheckedChange={() => set({ assignees: toggle(filter.assignees, p.id) })}>{p.name}</DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><Icon name="signal_cellular_alt" size={16} /> Priority</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {PRIORITIES.map((p) => (
              <DropdownMenuCheckboxItem key={p.key} checked={filter.priorities?.includes(p.key) ?? false} onSelect={keep} onCheckedChange={() => set({ priorities: toggle(filter.priorities, p.key) })}>{p.label}</DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><Icon name="category" size={16} /> Type</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {TASK_KINDS.map((k) => (
              <DropdownMenuCheckboxItem key={k.key} checked={filter.kinds?.includes(k.key) ?? false} onSelect={keep} onCheckedChange={() => set({ kinds: toggle<TaskKind>(filter.kinds, k.key) })}>{k.label}</DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={labels.length === 0}><Icon name="label" size={16} /> Label</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
            {labels.map((l) => (
              <DropdownMenuCheckboxItem key={l} checked={filter.labels?.includes(l) ?? false} onSelect={keep} onCheckedChange={() => set({ labels: toggle(filter.labels, l) })}>{l}</DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger><Icon name="event" size={16} /> Due date</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={filter.due ?? ''} onValueChange={(v) => set({ due: (v || undefined) as TaskFilter['due'] })}>
              <DropdownMenuRadioItem value="">Any time</DropdownMenuRadioItem>
              {DUE_WINDOWS.map((w) => <DropdownMenuRadioItem key={w.key} value={w.key}>{w.label}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The filters that are on, each removable on its own. */
export function FilterChips({ filter, onChange, statuses, names }: { filter: TaskFilter; onChange: (f: TaskFilter) => void; statuses: StatusDef[]; names: Record<string, string> }) {
  const chips: { key: string; label: string; clear: () => void }[] = [];
  const nameOf = (a: string) => (a === 'me' ? 'Me' : a === 'none' ? 'No assignee' : names[a] ?? 'Someone');
  if (filter.statuses?.length) chips.push({ key: 'status', label: `Status: ${filter.statuses.map((s) => statuses.find((x) => x.key === s)?.name ?? s).join(', ')}`, clear: () => onChange({ ...filter, statuses: [] }) });
  if (filter.assignees?.length) chips.push({ key: 'assignee', label: `Assignee: ${filter.assignees.map(nameOf).join(', ')}`, clear: () => onChange({ ...filter, assignees: [] }) });
  if (filter.priorities?.length) chips.push({ key: 'priority', label: `Priority: ${filter.priorities.map((p) => PRIORITIES.find((x) => x.key === p)?.label).join(', ')}`, clear: () => onChange({ ...filter, priorities: [] }) });
  if (filter.kinds?.length) chips.push({ key: 'kind', label: `Type: ${filter.kinds.map((k) => TASK_KINDS.find((x) => x.key === k)?.label).join(', ')}`, clear: () => onChange({ ...filter, kinds: [] }) });
  if (filter.labels?.length) chips.push({ key: 'label', label: `Label: ${filter.labels.join(', ')}`, clear: () => onChange({ ...filter, labels: [] }) });
  if (filter.due) chips.push({ key: 'due', label: DUE_WINDOWS.find((w) => w.key === filter.due)?.label ?? 'Due', clear: () => onChange({ ...filter, due: undefined }) });
  if (chips.length === 0) return null;
  return (
    <ul aria-label="Filters on" className="flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <li key={c.key} className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-secondary/60 py-0.5 pr-0.5 pl-2.5 text-xs text-foreground">
          <span className="truncate">{c.label}</span>
          <button type="button" aria-label={`Remove filter ${c.label}`} onClick={c.clear} className="rounded-full p-0.5 hover:bg-secondary"><Icon name="close" size={14} /></button>
        </li>
      ))}
      <li><Button variant="ghost" size="sm" onClick={() => onChange({ q: filter.q })}>Clear all</Button></li>
    </ul>
  );
}

export function GroupMenu({ group, onChange }: { group: GroupBy; onChange: (g: GroupBy) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm"><Icon name="view_agenda" size={16} /> Group: {GROUPS.find((g) => g.key === group)?.label}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Group the list by</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={group} onValueChange={(v) => onChange(v as GroupBy)}>
          {GROUPS.map((g) => <DropdownMenuRadioItem key={g.key} value={g.key}>{g.label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Saved views: pick one, save what you see now, update, rename, share or delete. */
export function ViewsMenu({ projectId, views, current, query, canShare, onPick, onChanged }: {
  projectId: string;
  views: SavedView[];
  current: SavedView | null;
  query: ViewQuery;
  canShare: boolean;
  onPick: (v: SavedView | null) => void;
  onChanged: (v?: SavedView | null) => Promise<void>;
}) {
  const [dialog, setDialog] = useState<'save' | 'rename' | null>(null);
  const mine = views.filter((v) => !v.shared);
  const shared = views.filter((v) => v.shared);
  async function run(p: Promise<unknown>, after?: SavedView | null) {
    try {
      await p;
      await onChanged(after);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm" aria-label={`Saved views: ${current?.name ?? 'all tasks'}`}>
            <Icon name="bookmarks" size={16} /> {current?.name ?? 'All tasks'} <Icon name="expand_more" size={16} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuItem onSelect={() => onPick(null)}><Icon name="list" size={16} /> All tasks</DropdownMenuItem>
          {mine.length > 0 && <DropdownMenuSeparator />}
          {mine.length > 0 && <DropdownMenuLabel>Your views</DropdownMenuLabel>}
          {mine.map((v) => <DropdownMenuItem key={v.id} onSelect={() => onPick(v)}><Icon name={v.id === current?.id ? 'check' : 'bookmark'} size={16} /> {v.name}</DropdownMenuItem>)}
          {shared.length > 0 && <DropdownMenuSeparator />}
          {shared.length > 0 && <DropdownMenuLabel>Shared with the project</DropdownMenuLabel>}
          {shared.map((v) => (
            <DropdownMenuItem key={v.id} onSelect={() => onPick(v)}>
              <Icon name={v.id === current?.id ? 'check' : 'group'} size={16} /> <span className="min-w-0 flex-1 truncate">{v.name}</span>
              <span className="text-2xs text-muted-foreground">{v.ownerName}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setDialog('save')}><Icon name="bookmark_add" size={16} /> Save as a new view…</DropdownMenuItem>
          {current?.canEdit && (
            <>
              <DropdownMenuItem onSelect={() => void run(updateView(current.id, { query }), current)}><Icon name="save" size={16} /> Update “{current.name}”</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog('rename')}><Icon name="edit" size={16} /> Rename or share…</DropdownMenuItem>
              <DropdownMenuItem variant="danger" onSelect={() => window.confirm(`Delete the view “${current.name}”?`) && void run(deleteView(current.id), null)}><Icon name="delete" size={16} /> Delete view</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog && (
        <ViewDialog
          title={dialog === 'save' ? 'Save this view' : 'Rename or share'}
          initialName={dialog === 'rename' ? current?.name ?? '' : ''}
          initialShared={dialog === 'rename' ? current?.shared ?? false : false}
          canShare={canShare && (dialog === 'save' || current?.ownerId !== undefined)}
          onClose={() => setDialog(null)}
          onSave={async (name, isShared) => {
            try {
              const v = dialog === 'save' ? await saveView(projectId, { name, query, shared: isShared }) : await updateView(current!.id, { name, shared: isShared });
              setDialog(null);
              await onChanged(v);
            } catch (e) {
              toast.error(errorMessage(e));
            }
          }}
        />
      )}
    </>
  );
}

function ViewDialog({ title, initialName, initialShared, canShare, onClose, onSave }: {
  title: string;
  initialName: string;
  initialShared: boolean;
  canShare: boolean;
  onClose: () => void;
  onSave: (name: string, shared: boolean) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [shared, setShared] = useState(initialShared);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void onSave(name.trim(), shared); }}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Keeps the filters, grouping and layout you see now.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <Field id="view-name" label="Name">
              <Input id="view-name" autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="My open bugs" />
            </Field>
            <label className="flex items-center justify-between gap-3 text-sm text-body">
              <span>
                Share with everyone in the project
                {!canShare && <span className="block text-xs text-muted-foreground">Only the project’s editors can share views.</span>}
              </span>
              <Switch checked={shared} disabled={!canShare} onCheckedChange={setShared} aria-label="Share with everyone in the project" />
            </label>
            {shared && <Badge variant="info">Everyone who can open the project will see it</Badge>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!name.trim()}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
