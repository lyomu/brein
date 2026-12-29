'use client';

import { ChatHistory } from '@/components/ai/chat-history';
import { WikiSidebar } from '@/components/wiki/wiki-sidebar';
import { useState } from 'react';
import { usePathname } from 'next/navigation';
import { cn, Icon, Tooltip, TooltipContent, TooltipTrigger } from '@company-brain/design-system';

import { useCreate } from './create';
import { OverviewPanel } from './overview-panel';
import { PanelItem } from './panel-item';
import { activePanelHref, activeSection, moduleNav, panelLinks, type PanelLink } from './nav';
import { useQueueCounts } from './use-queue-counts';
import { WorkspaceMenu } from './workspace-menu';

function TeamGroup({ group, active }: { group: { label: string; icon: string; links: PanelLink[] }; active?: string }) {
  const [open, setOpen] = useState(true);
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-hover hover:text-sidebar-foreground-active focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon name={group.icon} size={18} className="text-sidebar-muted" />
        <span className="flex-1 truncate text-left">{group.label}</span>
        <Icon name={open ? 'expand_more' : 'chevron_right'} size={18} className="text-sidebar-muted" />
      </button>
      {open && (
        <ul className="mt-0.5 space-y-0.5">
          {group.links.map((l) => (
            <PanelItem key={l.href} href={l.href} icon={l.icon} label={l.label} active={active === l.href} indent />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * The contextual panel beside the rail, raised off the frame: the workspace menu on top,
 * then the current area's own navigation (blueprint §7.2).
 */
export function ModulePanel({ onOpenCommand }: { onOpenCommand: () => void }) {
  const pathname = usePathname() ?? '/';
  const create = useCreate();
  const section = activeSection(pathname);
  const sections = (section && moduleNav[section.id]) || [];
  const active = activePanelHref(sections, pathname);
  const counts = useQueueCounts(panelLinks(sections).some((l) => l.badge), pathname);

  return (
    <div className="my-2 mr-2 flex w-64 shrink-0 flex-col overflow-hidden rounded-lg border border-sidebar-border bg-panel">
      <div className="flex h-14 items-center gap-1 px-3">
        <WorkspaceMenu />
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onOpenCommand}
              aria-label="Search"
              className="flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground hover:bg-sidebar-hover focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="search" size={18} />
            </button>
          </TooltipTrigger>
          <TooltipContent>Search (⌘K)</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={create.task}
              aria-label="New task"
              className="flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground hover:bg-sidebar-hover focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="edit_square" size={18} />
            </button>
          </TooltipTrigger>
          <TooltipContent>New task</TooltipContent>
        </Tooltip>
      </div>

      <nav aria-label={section ? `${section.label} navigation` : 'Section navigation'} className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
        {section && <p className="mb-2 px-2.5 text-sm font-semibold text-sidebar-foreground-active">{section.label}</p>}
        {sections.map((s, i) => (
          <div key={i} className={cn(i > 0 && 'mt-6')}>
            {s.label && <p className="mb-2 px-2.5 text-xs font-medium text-sidebar-muted">{s.label}</p>}
            <ul className="space-y-0.5">
              {s.links?.map((l) => (
                <PanelItem key={l.href} href={l.href} icon={l.icon} label={l.label} active={active === l.href} count={l.badge && counts ? counts[l.badge] : undefined} />
              ))}
              {s.groups?.map((g) => <TeamGroup key={g.label} group={g} active={active} />)}
            </ul>
          </div>
        ))}
        {section?.id === 'overview' && <OverviewPanel />}
        {section?.id === 'knowledge' && <WikiSidebar />}
        {section?.id === 'ai' && <ChatHistory className="mt-6" />}
      </nav>
    </div>
  );
}
