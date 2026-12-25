'use client';

import { useMemo, useState } from 'react';
import { Badge, Button, cn, Icon, Input, Popover, PopoverContent, PopoverTrigger } from '@company-brain/design-system';

import { shortDate } from '@/lib/dates';
import { HEALTH_LABEL, type Health } from '@/lib/portfolios';
import {
  PRIORITIES,
  PROJECT_COLORS,
  PROJECT_ICONS,
  PROJECT_STATUS_ICON,
  priorityOf,
  projectColor,
  type Project,
  type ProjectColor,
} from '@/lib/work';
import { PROJECT_STATUS } from './project-details';
import { HEALTH_TONE } from './project-health';
import { Picker, type PickOption } from './task-pickers';

/** A project's icon in its colour. */
export function ProjectIcon({ icon, color, size = 16, className }: { icon?: string | null; color?: ProjectColor | null; size?: number; className?: string }) {
  return <Icon name={icon || 'deployed_code'} size={size} className={className} style={{ color: projectColor(color) }} />;
}

/** Choose a project's icon and colour, the way Linear does from the big icon. */
export function IconPicker({
  icon,
  color,
  onChange,
  disabled,
  size = 28,
  className,
}: {
  icon?: string | null;
  color?: ProjectColor | null;
  onChange: (patch: { icon?: string; color?: ProjectColor }) => void;
  disabled?: boolean;
  size?: number;
  className?: string;
}) {
  if (disabled) return <ProjectIcon icon={icon} color={color} size={size} className={className} />;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Project icon and colour" className={cn('inline-flex items-center justify-center rounded-md p-1 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring', className)}>
          <ProjectIcon icon={icon} color={color} size={size} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 space-y-3 p-3">
        <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-1.5">
          {PROJECT_COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              role="radio"
              aria-checked={(color ?? 'gray') === c.key}
              aria-label={c.label}
              onClick={() => onChange({ color: c.key })}
              className={cn('size-6 rounded-full ring-offset-2 ring-offset-popover focus-visible:ring-2 focus-visible:ring-ring', (color ?? 'gray') === c.key && 'ring-2 ring-foreground')}
              style={{ background: projectColor(c.key) }}
            />
          ))}
        </div>
        <div role="radiogroup" aria-label="Icon" className="grid grid-cols-8 gap-1">
          {PROJECT_ICONS.map((name) => (
            <button
              key={name}
              type="button"
              role="radio"
              aria-checked={(icon ?? 'deployed_code') === name}
              aria-label={name.replace(/_/g, ' ')}
              onClick={() => onChange({ icon: name })}
              className={cn('inline-flex size-7 items-center justify-center rounded-md hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring', (icon ?? 'deployed_code') === name && 'bg-secondary')}
            >
              <ProjectIcon icon={name} color={color} size={18} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** "5mo", "3w", "2d": how old something is, short, as Linear shows it next to health. */
export function age(iso: string, now = Date.now()): string {
  const days = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000));
  if (days < 1) return 'today';
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

/** The latest update's health, with how long ago it was given. */
export function HealthBadge({ health }: { health: Project['health'] }) {
  if (!health) return <span className="text-xs text-faint-foreground">No updates</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <Badge variant={HEALTH_TONE[health.health]} dot>{HEALTH_LABEL[health.health]}</Badge>
      <span>{age(health.reportedAt)}</span>
    </span>
  );
}

export function PriorityIcon({ priority }: { priority: number }) {
  const p = priorityOf(priority);
  return <Icon name={p.icon} size={16} className={p.className} label={p.label} />;
}

export function StatusIcon({ status, size = 16 }: { status: Project['status']; size?: number }) {
  const s = PROJECT_STATUS_ICON[status];
  return <Icon name={s.icon} size={size} className={s.className} label={PROJECT_STATUS[status]} />;
}

export const projectStatusOptions: PickOption[] = (Object.keys(PROJECT_STATUS) as Project['status'][]).map((s, i) => ({
  value: s,
  label: PROJECT_STATUS[s],
  icon: PROJECT_STATUS_ICON[s].icon,
  iconClass: PROJECT_STATUS_ICON[s].className,
  shortcut: String(i + 1),
}));
export const projectPriorityOptions: PickOption[] = [...PRIORITIES].reverse().map((p) => ({
  value: String(p.key),
  label: p.label,
  icon: p.icon,
  iconClass: p.className,
  shortcut: String(p.key),
}));

/** What the chips row edits. */
export interface ChipValues {
  status: Project['status'];
  priority: number;
  ownerId: string | null;
  memberIds: string[];
  startDate: string | null;
  targetDate: string | null;
  goalIds: string[];
  labels: string[];
}

/** A date in a popover, cleared with one button. */
function DateChip({ label, empty, value, onChange, disabled }: { label: string; empty: string; value: string | null; onChange: (v: string | null) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const chip = (
    <>
      <Icon name="calendar_today" size={16} className="text-muted-foreground" />
      <span className={value ? '' : 'text-muted-foreground'}>{value ? shortDate(value) : empty}</span>
    </>
  );
  if (disabled) return <span className="inline-flex min-h-8 items-center gap-1.5 px-2 text-sm">{chip}</span>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${label}: ${value ? shortDate(value) : 'not set'}`} className={CHIP}>
          {chip}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 space-y-2 p-3">
        <label className="block text-xs font-medium text-muted-foreground" htmlFor={`chip-${label}`}>{label}</label>
        <Input id={`chip-${label}`} type="date" value={value ?? ''} onChange={(e) => e.target.value && onChange(e.target.value)} />
        {value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => { onChange(null); setOpen(false); }}>
            Clear
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

const CHIP =
  'inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md border border-border px-2 text-left text-sm text-foreground hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring';

/**
 * The project's properties as a row of chips, each opening a searchable menu (Linear's project header and
 * new-project form). Status takes 1–5 and priority 0–4 from the keyboard while its menu is open.
 */
export function ProjectChips({
  value,
  onChange,
  people,
  goals,
  editable,
  leadEditable = editable,
  showLabels = true,
}: {
  value: ChipValues;
  onChange: (patch: Partial<ChipValues>) => void;
  people: { id: string; name: string }[];
  goals: { id: string; title: string }[];
  editable: boolean;
  leadEditable?: boolean;
  showLabels?: boolean;
}) {
  const peopleOptions = useMemo(() => people.map((p) => ({ value: p.id, label: p.name, person: true })), [people]);
  const goalOptions = useMemo(() => goals.map((g) => ({ value: g.id, label: g.title, icon: 'flag' })), [goals]);
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name;
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const lead = nameOf(value.ownerId);
  const chosenGoals = goals.filter((g) => value.goalIds.includes(g.id));

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Project properties">
      <Picker label="Status" options={projectStatusOptions} value={value.status} onChange={(v) => onChange({ status: v as Project['status'] })} disabled={!editable} triggerClassName={CHIP}>
        <StatusIcon status={value.status} /> {PROJECT_STATUS[value.status]}
      </Picker>
      <Picker label="Priority" options={projectPriorityOptions} value={String(value.priority)} onChange={(v) => onChange({ priority: Number(v) })} disabled={!editable} triggerClassName={CHIP}>
        <PriorityIcon priority={value.priority} /> {priorityOf(value.priority).label}
      </Picker>
      <Picker label="Lead" options={peopleOptions} value={value.ownerId} onChange={(v) => onChange({ ownerId: v })} disabled={!leadEditable} triggerClassName={CHIP}>
        <Icon name="person" size={16} className="text-muted-foreground" /> <span className={lead ? '' : 'text-muted-foreground'}>{lead ?? 'Lead'}</span>
      </Picker>
      <Picker label="Members" multi options={peopleOptions} value={value.memberIds} onChange={(v) => onChange({ memberIds: toggle(value.memberIds, v) })} disabled={!editable} triggerClassName={CHIP}>
        <Icon name="group" size={16} className="text-muted-foreground" />
        <span className={value.memberIds.length ? '' : 'text-muted-foreground'}>
          {value.memberIds.length === 0 ? 'Members' : value.memberIds.length === 1 ? nameOf(value.memberIds[0]!) ?? '1 member' : `${value.memberIds.length} members`}
        </span>
      </Picker>
      <DateChip label="Start date" empty="Start" value={value.startDate} onChange={(startDate) => onChange({ startDate })} disabled={!editable} />
      <DateChip label="Target date" empty="Target" value={value.targetDate} onChange={(targetDate) => onChange({ targetDate })} disabled={!editable} />
      <Picker label="Initiatives" multi options={goalOptions} value={value.goalIds} onChange={(v) => onChange({ goalIds: toggle(value.goalIds, v) })} disabled={!editable} triggerClassName={CHIP}>
        <Icon name="flag" size={16} className="text-muted-foreground" />
        <span className={chosenGoals.length ? 'truncate' : 'text-muted-foreground'}>
          {chosenGoals.length === 0 ? 'Initiatives' : chosenGoals.length === 1 ? chosenGoals[0]!.title : `${chosenGoals.length} initiatives`}
        </span>
      </Picker>
      {showLabels && (
        <Picker
          label="Tags"
          multi
          options={[...new Set(value.labels)].map((l) => ({ value: l, label: l, icon: 'label' }))}
          value={value.labels}
          onChange={(v) => onChange({ labels: toggle(value.labels, v) })}
          onCreate={(text) => onChange({ labels: [...value.labels, text] })}
          disabled={!editable}
          triggerClassName={CHIP}
        >
          <Icon name="label" size={16} className="text-muted-foreground" />
          <span className={value.labels.length ? '' : 'text-muted-foreground'}>{value.labels.length ? `${value.labels.length} ${value.labels.length === 1 ? "tag" : "tags"}` : "Tags"}</span>
        </Picker>
      )}
      {showLabels && value.labels.length > 0 && (
        <ul aria-label="Tags" className="flex flex-wrap gap-1">
          {value.labels.map((l) => (
            <li key={l}><Badge variant="neutral">{l}</Badge></li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Eight weeks of a project as a sparkline: tasks completed against tasks in scope. One hue for completed,
 * the scope as a faint line, and the numbers beside it in the row.
 */
export function Sparkline({ points, label }: { points: NonNullable<Project['progressSeries']>; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <span className="text-xs text-faint-foreground">—</span>;
  const w = 72;
  const h = 20;
  const max = Math.max(1, ...points.map((p) => p.scope));
  const x = (i: number) => (i / (points.length - 1)) * (w - 4) + 2;
  const y = (v: number) => h - 2 - (v / max) * (h - 4);
  const line = (k: 'scope' | 'completed') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
  const last = points[points.length - 1]!;
  const shown = hover === null ? null : points[hover]!;
  return (
    <span className="relative inline-flex items-center">
      <svg
        width={w}
        height={h}
        role="img"
        aria-label={`${label}: ${last.completed} of ${last.scope} tasks done this week`}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1)))));
        }}
      >
        <path d={line('scope')} fill="none" stroke="var(--color-faint-foreground)" strokeWidth={2} strokeLinecap="round" />
        <path d={line('completed')} fill="none" stroke="var(--color-primary)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        {hover !== null && <circle cx={x(hover)} cy={y(points[hover]!.completed)} r={3} fill="var(--color-primary)" stroke="var(--color-card)" strokeWidth={2} />}
      </svg>
      {shown && (
        <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm">
          Week of {shortDate(shown.week)}: {shown.completed} of {shown.scope} done
        </span>
      )}
    </span>
  );
}

export type { Health };
