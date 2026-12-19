/**
 * Global navigation, blueprint §7.3. Kept to 11 top-level items; modules use
 * contextual sub-navigation inside their own pages rather than growing this.
 */
export interface NavItem {
  id: string;
  label: string;
  href: string;
  /** Material Symbols name. */
  icon: string;
  description: string;
}

export interface NavGroup {
  /** Shown above the group when the sidebar is expanded. Omit for no heading. */
  label?: string;
  items: NavItem[];
}

export const navGroups: NavGroup[] = [
  {
    items: [
      { id: 'overview', label: 'Overview', href: '/', icon: 'space_dashboard', description: 'Your role-aware home.' },
      { id: 'work', label: 'Work', href: '/work', icon: 'task_alt', description: 'Projects, tasks, goals and sprints.' },
      { id: 'people', label: 'People', href: '/people', icon: 'group', description: 'Directory, org chart and teams.' },
      { id: 'knowledge', label: 'Knowledge', href: '/knowledge', icon: 'menu_book', description: 'Wiki, docs and decisions.' },
      { id: 'calendar', label: 'Calendar', href: '/calendar', icon: 'calendar_month', description: 'Events, meetings and availability.' },
      { id: 'communication', label: 'Communication', href: '/communication', icon: 'forum', description: 'Channels, DMs and threads.' },
      { id: 'mail', label: 'Mail', href: '/mail', icon: 'mail', description: 'Your inbox and shared inboxes.' },
      { id: 'operations', label: 'Operations', href: '/operations', icon: 'account_tree', description: 'Workflows, requests, assets and finance.' },
      { id: 'insights', label: 'Insights', href: '/insights', icon: 'monitoring', description: 'Dashboards, reports and risks.' },
    ],
  },
  {
    label: 'AI',
    items: [
      { id: 'ai', label: 'Company AI', href: '/ai', icon: 'auto_awesome', description: 'Ask anything about the company, with sources.' },
      { id: 'workforce', label: 'AI Workforce', href: '/workforce', icon: 'smart_toy', description: 'Agents, their owners, grants and activity.' },
    ],
  },
  {
    items: [
      { id: 'admin', label: 'Administration', href: '/admin', icon: 'admin_panel_settings', description: 'Organisation settings, roles and integrations.' },
    ],
  },
];

export const navItems: NavItem[] = navGroups.flatMap((g) => g.items);

/** The longest matching href wins, so `/work/sprints` highlights Work, and `/` only matches itself. */
export function activeHref(pathname: string): string | undefined {
  return navItems
    .map((i) => i.href)
    .filter((href) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

/* ------------------------------------------------------------------------ */
/* Contextual navigation: the panel beside the rail (blueprint §7.2).        */
/* Placeholder structure until each module is built.                        */
/* ------------------------------------------------------------------------ */

export interface PanelLink {
  label: string;
  href: string;
  icon: string;
  /** Unread or open count shown on the right. */
  count?: number;
}

export interface PanelSection {
  /** Heading; omit for the top block. */
  label?: string;
  /** Collapsible groups such as teams; each has its own links. */
  groups?: { label: string; icon: string; links: PanelLink[] }[];
  links?: PanelLink[];
}

export const moduleNav: Record<string, PanelSection[]> = {
  overview: [
    {
      links: [
        { label: 'Home', href: '/', icon: 'home' },
        { label: 'Inbox', href: '/work/inbox', icon: 'inbox', count: 4 },
        { label: 'My tasks', href: '/work/my-tasks', icon: 'check_circle' },
      ],
    },
  ],
  work: [
    {
      links: [
        { label: 'Inbox', href: '/work/inbox', icon: 'inbox', count: 4 },
        { label: 'My tasks', href: '/work/my-tasks', icon: 'check_circle' },
        { label: 'Reviews', href: '/work/reviews', icon: 'rate_review' },
        { label: 'Drafts', href: '/work/drafts', icon: 'edit_note', count: 1 },
      ],
    },
    {
      label: 'Workspace',
      links: [
        { label: 'Projects', href: '/work/projects', icon: 'deployed_code' },
        { label: 'Portfolios', href: '/work/portfolios', icon: 'folder' },
        { label: 'Goals', href: '/work/goals', icon: 'flag' },
        { label: 'Workload', href: '/work/workload', icon: 'stacked_bar_chart' },
        { label: 'Views', href: '/work/views', icon: 'layers' },
      ],
    },
    {
      label: 'Your teams',
      groups: [
        {
          label: 'Engineering',
          icon: 'code',
          links: [
            { label: 'Tasks', href: '/work/tasks', icon: 'task_alt' },
            { label: 'Cycles', href: '/work/engineering/cycles', icon: 'autorenew' },
            { label: 'Projects', href: '/work/engineering/projects', icon: 'deployed_code' },
          ],
        },
        {
          label: 'Marketing',
          icon: 'campaign',
          links: [
            { label: 'Tasks', href: '/work/marketing/tasks', icon: 'task_alt' },
            { label: 'Campaigns', href: '/work/marketing/campaigns', icon: 'event_note' },
          ],
        },
      ],
    },
  ],
  people: [{ links: [
    { label: 'Directory', href: '/people/directory', icon: 'badge' },
    { label: 'Org chart', href: '/people/org-chart', icon: 'account_tree' },
    { label: 'Teams', href: '/people/teams', icon: 'groups' },
    { label: 'Leave', href: '/people/leave', icon: 'beach_access' },
  ] }],
  knowledge: [{ links: [
    { label: 'Wiki', href: '/knowledge/wiki', icon: 'menu_book' },
    { label: 'Documents', href: '/knowledge/documents', icon: 'description' },
    { label: 'Decisions', href: '/knowledge/decisions', icon: 'gavel' },
    { label: 'Memory', href: '/knowledge/memory', icon: 'psychology' },
    { label: 'Keep it true', href: '/knowledge/maintenance', icon: 'fact_check' },
  ] }],
  calendar: [{ links: [
    { label: 'My calendar', href: '/calendar/me', icon: 'calendar_today' },
    { label: 'Team calendars', href: '/calendar/teams', icon: 'calendar_month' },
    { label: 'Meetings', href: '/calendar/meetings', icon: 'groups' },
    { label: 'Rooms', href: '/calendar/rooms', icon: 'meeting_room' },
  ] }],
  mail: [{ links: [
    { label: 'Inbox', href: '/mail', icon: 'inbox' },
    { label: 'Mail setup', href: '/admin/mail', icon: 'mark_email_read' },
  ] }],
  communication: [{ links: [
    { label: 'Channels', href: '/communication/channels', icon: 'tag' },
    { label: 'Direct messages', href: '/communication/dms', icon: 'chat' },
    { label: 'Threads', href: '/communication/threads', icon: 'forum' },
    { label: 'Announcements', href: '/communication/announcements', icon: 'campaign' },
  ] }],
  operations: [{ links: [
    { label: 'Requests', href: '/operations/requests', icon: 'support_agent' },
    { label: 'Workflows', href: '/operations/workflows', icon: 'account_tree' },
    { label: 'People ops', href: '/operations/people', icon: 'badge' },
    { label: 'Assets', href: '/operations/assets', icon: 'inventory_2' },
    { label: 'Finance', href: '/operations/finance', icon: 'payments' },
    { label: 'Procurement', href: '/operations/procurement', icon: 'shopping_cart' },
    { label: 'Customers', href: '/operations/customers', icon: 'handshake' },
  ] }],
  insights: [{ links: [
    { label: 'Dashboards', href: '/insights/dashboards', icon: 'dashboard' },
    { label: 'Reports', href: '/insights/reports', icon: 'summarize' },
    { label: 'Risks', href: '/insights/risks', icon: 'warning' },
    { label: 'Briefings', href: '/insights/briefings', icon: 'newspaper' },
  ] }],
  ai: [{ links: [
    { label: 'Ask', href: '/ai', icon: 'auto_awesome' },
    { label: 'Studio', href: '/ai/studio', icon: 'edit_note' },
    { label: 'Apps', href: '/ai/apps', icon: 'widgets' },
  ] }],
  workforce: [{ links: [
    { label: 'Agents', href: '/workforce/agents', icon: 'smart_toy' },
    { label: 'Activity', href: '/workforce/activity', icon: 'timeline' },
    { label: 'Approvals', href: '/workforce/approvals', icon: 'approval' },
  ] }],
  admin: [{ links: [
    { label: 'General', href: '/admin/general', icon: 'settings' },
    { label: 'Members', href: '/admin/members', icon: 'group' },
    { label: 'Locations', href: '/admin/locations', icon: 'location_on' },
    { label: 'Workflows', href: '/admin/workflows', icon: 'account_tree' },
    { label: 'Roles and permissions', href: '/admin/roles', icon: 'shield_person' },
    { label: 'Single sign-on', href: '/admin/sso', icon: 'passkey' },
    { label: 'Data and privacy', href: '/admin/data', icon: 'privacy_tip' },
    { label: 'Audit log', href: '/admin/audit', icon: 'history' },
    { label: 'Mail setup', href: '/admin/mail', icon: 'mark_email_read' },
    { label: 'Integrations', href: '/admin/integrations', icon: 'extension' },
    { label: 'AI usage', href: '/admin/ai-usage', icon: 'monitoring' },
    { label: 'AI skills', href: '/admin/ai-skills', icon: 'construction' },
    { label: 'AI evaluation', href: '/admin/ai-evaluation', icon: 'rule' },
    { label: 'Billing', href: '/admin/billing', icon: 'credit_card' },
  ] }],
};

/** Every link in a panel, flattened. */
export function panelLinks(sections: PanelSection[]): PanelLink[] {
  return sections.flatMap((s) => [...(s.links ?? []), ...(s.groups ?? []).flatMap((g) => g.links)]);
}

/** Sub-pages under a section (two or more path segments), for placeholder routes. */
export function subRoutes(): { section: string; rest: string[]; label: string }[] {
  const seen = new Map<string, { section: string; rest: string[]; label: string }>();
  for (const sections of Object.values(moduleNav)) {
    for (const link of panelLinks(sections)) {
      const [section, ...rest] = link.href.split('/').filter(Boolean);
      if (section && rest.length > 0 && !seen.has(link.href)) seen.set(link.href, { section, rest, label: link.label });
    }
  }
  return [...seen.values()];
}

/** The section whose panel to show for a path. */
export function activeSection(pathname: string): NavItem | undefined {
  const href = activeHref(pathname);
  return navItems.find((i) => i.href === href);
}
