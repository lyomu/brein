'use client';

import { useEffect, useRef, useState } from 'react';
import Link from '@/lib/nav';
import { Icon } from '@company-brain/design-system';

import { listConversations, sampleConversations } from '@/lib/assistant';
import { channelIcon, listChannels, type Channel } from '@/lib/chat';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { listProjects, type Project } from '@/lib/work';

import { useCreate } from './create';
import { PanelItem } from './panel-item';
import { scopedKey } from '@/lib/company';

const CLOSED_KEY = 'cb.nav.overview.closed';
const SHOWN = 5;

function readClosed(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(scopedKey(CLOSED_KEY)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const rowClass =
  'flex h-8 w-full items-center gap-3 rounded-md px-2.5 text-left text-sm text-sidebar-muted transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground-active focus-visible:ring-2 focus-visible:ring-ring';

/** The "add" row that ends each section: a link, or a button that opens a form. */
function AddRow({ label, href, onClick }: { label: string; href?: string; onClick?: () => void }) {
  const inside = <><Icon name="add" size={18} /> <span className="truncate">{label}</span></>;
  return <li>{href ? <Link href={href} className={rowClass}>{inside}</Link> : <button type="button" onClick={onClick} className={rowClass}>{inside}</button>}</li>;
}

function Section({ id, title, allHref, more, failed, open, onToggle, children }: {
  id: string;
  title: string;
  allHref: string;
  /** There are more than the rows shown. */
  more: boolean;
  failed: boolean;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={`nav-${id}`} className="mt-4">
      <button
        id={`nav-${id}`}
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-7 w-full items-center gap-1 rounded-md px-2.5 text-left text-xs font-medium text-sidebar-muted transition-colors hover:text-sidebar-foreground-active focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex-1 truncate">{title}</span>
        <Icon name={open ? 'expand_more' : 'chevron_right'} size={16} />
      </button>
      {open && (
        <ul className="space-y-0.5">
          {failed && <li role="status" className="px-2.5 py-1 text-xs text-sidebar-muted">Could not load this list.</li>}
          {children}
          {more && <li><Link href={allHref} className={rowClass}><Icon name="more_horiz" size={18} /> <span className="truncate">See all</span></Link></li>}
        </ul>
      )}
    </section>
  );
}

/** Work still going on: the person's own projects first, then the rest they can see. */
export function openProjects(all: Project[], meId: string): Project[] {
  return all
    .filter((p) => !p.archived && !p.draft && p.status !== 'done' && p.status !== 'cancelled')
    .sort((a, b) => Number(b.ownerId === meId) - Number(a.ownerId === meId) || a.name.localeCompare(b.name));
}

/** Unread first, then the latest to be talked in. Muted conversations don't count as unread. */
export function liveChannels(all: Channel[], direct: boolean): Channel[] {
  const unread = (c: Channel) => Number(c.unread > 0 && !c.muted);
  return all
    .filter((c) => c.joined && !c.archived && (c.kind !== 'channel') === direct)
    .sort((a, b) => unread(b) - unread(a) || (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''));
}

/** Under the Overview links: the person's own projects, conversations and AI chats. */
export function OverviewPanel() {
  const meId = useMe().user.membershipId;
  const create = useCreate();
  const projects = useData('nav-projects', () => listProjects(), []);
  const channels = useData('nav-channels', () => listChannels(), []);
  const chats = useData('nav-ai-chats', listConversations, sampleConversations);
  const [closed, setClosed] = useState<string[]>([]);
  useEffect(() => setClosed(readClosed()), []);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useRealtimeEvent((e) => {
    if (e.type !== 'chat.message') return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void channels.reload(), 300);
  });

  const section = (id: string) => ({
    id,
    open: !closed.includes(id),
    onToggle: () => {
      const next = closed.includes(id) ? closed.filter((x) => x !== id) : [...closed, id];
      setClosed(next);
      try {
        localStorage.setItem(scopedKey(CLOSED_KEY), JSON.stringify(next));
      } catch {
        /* private mode: keep it for this visit only */
      }
    },
  });

  const work = openProjects(projects.data ?? [], meId);
  const rooms = liveChannels(channels.data ?? [], false);
  const direct = liveChannels(channels.data ?? [], true);
  const asked = chats.data ?? [];
  const conversation = (c: Channel, path: string, icon: string) => (
    <PanelItem key={c.id} href={`/communication/${path}?c=${c.id}`} icon={icon} label={c.name} count={c.muted ? 0 : c.unread} countLabel="unread" />
  );

  return (
    <>
      <Section {...section('projects')} title="Projects" allHref="/work/projects" more={work.length > SHOWN} failed={!!projects.error}>
        {work.slice(0, SHOWN).map((p) => <PanelItem key={p.id} href={`/work/projects/${p.id}`} icon="deployed_code" label={p.name} />)}
        <AddRow label="New project" onClick={create.project} />
      </Section>
      <Section {...section('channels')} title="Channels" allHref="/communication/channels" more={rooms.length > SHOWN} failed={!!channels.error}>
        {rooms.slice(0, SHOWN).map((c) => conversation(c, 'channels', channelIcon(c)))}
        <AddRow label="New channel" href="/communication/channels?new=1" />
      </Section>
      <Section {...section('direct')} title="Direct messages" allHref="/communication/dms" more={direct.length > SHOWN} failed={!!channels.error}>
        {direct.slice(0, SHOWN).map((c) => conversation(c, 'dms', c.kind === 'group' ? 'group' : 'person'))}
        <AddRow label="New message" onClick={create.message} />
      </Section>
      <Section {...section('ai')} title="AI chats" allHref="/ai" more={asked.length > SHOWN} failed={!!chats.error}>
        {asked.slice(0, SHOWN).map((c) => <PanelItem key={c.id} href={`/ai?c=${encodeURIComponent(c.id)}`} icon="auto_awesome" label={c.title} />)}
        <AddRow label="Ask a question" href="/ai" />
      </Section>
    </>
  );
}
