'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  toast,
  type BadgeVariant,
} from '@company-brain/design-system';

import { asPickable } from '@/components/people/people-picker';
import { client, errorMessage, unwrap } from '@/lib/api';
import { sampleDepartments, sampleMembers, sampleTeams } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

/** A list that may still be loading. */
export const rows = <T,>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v : []);

/** "in_progress" as "In progress". */
export const words = (s: string) => {
  const t = s.replaceAll('_', ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* What each status means for the reader: done well, waiting, a problem, or simply a fact. */
const TONES: Record<string, BadgeVariant> = {
  active: 'success', approved: 'success', paid: 'success', received: 'info', won: 'success', converted: 'success', resolved: 'success', done: 'success', submitted: 'info', in_use: 'success',
  pending: 'warning', open: 'info', in_progress: 'warning', contacted: 'info', qualified: 'info', new: 'info', repair: 'warning', expired: 'warning', disputed: 'warning', high: 'warning', overdue: 'danger',
  rejected: 'danger', blocked: 'danger', terminated: 'danger', lost: 'neutral', urgent: 'danger', sent: 'info', accepted: 'success', declined: 'neutral',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge variant={TONES[status] ?? 'neutral'} dot>{label ?? words(status)}</Badge>;
}

export interface MenuAction {
  label: string;
  icon: string;
  onSelect: () => void;
  /** Leave the action out, e.g. when the person may not do it. */
  hidden?: boolean;
}

/** The "…" menu on a row or record. Nothing is shown when there is nothing to do. */
export function ActionMenu({ label, actions }: { label: string; actions: readonly MenuAction[] }) {
  const shown = actions.filter((a) => !a.hidden);
  if (shown.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={label}><Icon name="more_horiz" size={18} /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {shown.map((a) => (
          <DropdownMenuItem key={a.label} onSelect={a.onSelect}><Icon name={a.icon} size={16} /> {a.label}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Facts about a record: a quiet label and its value on each line. */
export function Facts({ items }: { items: readonly { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="space-y-2 text-sm">
      {items.map((i) => (
        <div key={i.label} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3">
          <dt className="text-muted-foreground">{i.label}</dt>
          <dd className="m-0 break-words text-foreground">{i.value || <span className="text-muted-foreground">Not set</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A record's page body: the story on the left, facts on the right; one column on small screens. */
export function RecordLayout({ children, aside }: { children: React.ReactNode; aside: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-8">{children}</div>
      <aside className="space-y-8">{aside}</aside>
    </div>
  );
}

/** Runs a change, reloads what it touched, and says so when it fails. */
export function useAct(...reloads: (() => Promise<void>)[]) {
  return async (change: () => Promise<unknown>, done?: string) => {
    try {
      await change();
      await Promise.all(reloads.map((r) => r()));
      if (done) toast(done);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
}

/** The open tab, kept in the address so a link or a refresh lands on the same one. */
export function useTab<T extends string>(tabs: readonly T[], initial?: string): [T, (tab: string) => void] {
  const linked = useSearchParams()?.get('tab') ?? initial;
  const find = useCallback((t?: string | null) => tabs.find((x) => x === t) ?? tabs[0]!, [tabs]);
  const [tab, setTab] = useState<T>(() => find(linked));
  useEffect(() => setTab(find(linked)), [linked, find]);
  return [tab, (t) => {
    setTab(find(t));
    window.history.replaceState(null, '', `?tab=${t}`);
  }];
}

/** Active members to choose from. */
export function usePeople() {
  const me = useMe();
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const all = rows(members.data).filter((m) => m.kind === 'member' && m.status === 'active');
  const reportsOf = all.filter((m) => m.managerId === me.user.membershipId);
  return {
    all,
    options: all.map((m) => ({ value: m.membershipId, label: m.name })),
    /** For PeoplePicker and PersonSelect, the one way to pick people. */
    pickable: asPickable(all),
    reports: reportsOf.map((m) => ({ value: m.membershipId, label: m.name })),
    reportsPickable: asPickable(reportsOf),
  };
}

export function useTeams() {
  const t = useData('teams', () => unwrap(client.GET('/api/v1/teams')), sampleTeams);
  return rows(t.data).map((x) => ({ value: x.id, label: x.name }));
}

export function useDepartments() {
  const d = useData('departments', () => unwrap(client.GET('/api/v1/departments')), sampleDepartments);
  return rows(d.data).map((x) => ({ value: x.id, label: x.name }));
}
