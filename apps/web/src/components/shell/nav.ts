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
  /** Where the bare section address sends people when the section has no page of its own. Defaults to the panel's first link. */
  landing?: string;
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
      { id: 'work', label: 'Work', href: '/work', icon: 'task_alt', description: 'Projects, tasks, goals and sprints.', landing: '/work/my-tasks' },
      { id: 'people', label: 'People', href: '/people', icon: 'group', description: 'Directory, org chart and teams.' },
      { id: 'knowledge', label: 'Knowledge', href: '/knowledge', icon: 'description', description: 'Wiki, docs and decisions.' },
      { id: 'calendar', label: 'Calendar', href: '/calendar', icon: 'calendar_month', description: 'Events, meetings and availability.' },
      { id: 'communication', label: 'Communication', href: '/communication', icon: 'forum', description: 'Channels, DMs and threads.' },
      { id: 'mail', label: 'Mail', href: '/mail', icon: 'mail', description: 'Your inbox and shared inboxes.' },
      { id: 'operations', label: 'Operations', href: '/operations', icon: 'lan', description: 'Workflows, requests, assets and finance.' },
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
function longestMatch(hrefs: string[], pathname: string): string | undefined {
  return hrefs
    .filter((href) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)))
    .sort((a, b) => b.length - a.length)[0];
}

export const activeHref = (pathname: string) => longestMatch(navItems.map((i) => i.href), pathname);

/** The link to highlight in the panel: a record's page keeps its list highlighted. */
export const activePanelHref = (sections: PanelSection[], pathname: string) => longestMatch(panelLinks(sections).map((l) => l.href), pathname);

/* ------------------------------------------------------------------------ */
/* Contextual navigation: the panel beside the rail (blueprint §7.2).        */
/* Every link must lead to a real screen: test/nav-routes.test.ts checks it. */
/* ------------------------------------------------------------------------ */

export interface PanelLink {
  label: string;
  href: string;
  icon: string;
  /** Shows the live count of this work queue (ADR 0038). Never a fixed number. */
  badge?: 'inbox' | 'reviews' | 'drafts';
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
        { label: 'Inbox', href: '/work/inbox', icon: 'inbox', badge: 'inbox' },
        { label: 'My tasks', href: '/work/my-tasks', icon: 'check_circle' },
      ],
    },
  ],
  work: [
    {
      links: [
        { label: 'Inbox', href: '/work/inbox', icon: 'inbox', badge: 'inbox' },
        { label: 'My tasks', href: '/work/my-tasks', icon: 'check_circle' },
        { label: 'Reviews', href: '/work/reviews', icon: 'rate_review', badge: 'reviews' },
        { label: 'Drafts', href: '/work/drafts', icon: 'edit_note', badge: 'drafts' },
      ],
    },
    {
      label: 'Workspace',
      links: [
        { label: 'Projects', href: '/work/projects', icon: 'deployed_code' },
        { label: 'Portfolios', href: '/work/portfolios', icon: 'folder' },
        { label: 'Goals', href: '/work/goals', icon: 'flag' },
        { label: 'Workload', href: '/work/workload', icon: 'stacked_bar_chart' },
        { label: 'Trash', href: '/work/trash', icon: 'delete' },
      ],
    },
  ],
  people: [{ links: [
    { label: 'Directory', href: '/people/directory', icon: 'badge' },
    { label: 'Org chart', href: '/people/org-chart', icon: 'account_tree' },
    { label: 'Teams & departments', href: '/people/teams', icon: 'groups' },
    // Leave lives with the rest of people operations.
    { label: 'Leave', href: '/operations/people/leave', icon: 'beach_access' },
  ] }],
  knowledge: [{ links: [
    { label: 'Wiki', href: '/knowledge/wiki', icon: 'menu_book' },
    { label: 'Decisions', href: '/knowledge/decisions', icon: 'gavel' },
    { label: 'Memory', href: '/knowledge/memory', icon: 'psychology' },
    { label: 'Keep it true', href: '/knowledge/maintenance', icon: 'fact_check' },
  ] }],
  calendar: [{ links: [
    { label: 'My calendar', href: '/calendar/me', icon: 'calendar_today' },
    { label: 'Team calendars', href: '/calendar/teams', icon: 'calendar_month' },
    { label: 'Meetings', href: '/calendar/meetings', icon: 'co_present' },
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
    { label: 'Saved', href: '/communication/saved', icon: 'bookmark' },
    { label: 'Announcements', href: '/communication/announcements', icon: 'campaign' },
  ] }],
  operations: [{ links: [
    { label: 'Overview', href: '/operations', icon: 'space_dashboard' },
    { label: 'Approvals', href: '/operations/approvals', icon: 'approval' },
    { label: 'Requests', href: '/operations/requests', icon: 'support_agent' },
    { label: 'Workflows', href: '/operations/workflows', icon: 'schema' },
    { label: 'People ops', href: '/operations/people', icon: 'badge' },
    { label: 'Assets', href: '/operations/assets', icon: 'inventory_2' },
    { label: 'Finance', href: '/operations/finance', icon: 'payments' },
    { label: 'Procurement', href: '/operations/procurement', icon: 'shopping_cart' },
    { label: 'CRM', href: '/operations/crm', icon: 'handshake' },
  ] }],
  insights: [{ links: [
    { label: 'Dashboards', href: '/insights/dashboards', icon: 'dashboard' },
    { label: 'Reports', href: '/insights/reports', icon: 'summarize' },
    { label: 'Risks', href: '/insights/risks', icon: 'warning' },
    { label: 'Briefings', href: '/insights/briefings', icon: 'newspaper' },
  ] }],
  ai: [{ links: [
    { label: 'Ask', href: '/ai', icon: 'auto_awesome' },
    { label: 'Studio', href: '/ai/studio', icon: 'draw' },
    { label: 'Apps', href: '/ai/apps', icon: 'widgets' },
    { label: 'Team AI usage', href: '/ai/team-usage', icon: 'groups' },
  ] }],
  workforce: [{ links: [
    { label: 'Agents', href: '/workforce/agents', icon: 'smart_toy' },
    { label: 'Approvals', href: '/workforce/approvals', icon: 'approval' },
  ] }],
  admin: [
    { links: [{ label: 'Overview', href: '/admin', icon: 'dashboard' }, { label: 'Setup', href: '/admin/setup', icon: 'checklist' }] },
    { label: 'Workspace', links: [
      { label: 'Settings', href: '/admin/settings', icon: 'tune' },
      { label: 'Members', href: '/admin/members', icon: 'group' },
      { label: 'Locations', href: '/admin/locations', icon: 'location_on' },
      { label: 'Task statuses', href: '/admin/workflows', icon: 'view_kanban' },
    ] },
    { label: 'Security and access', links: [
      { label: 'Security policy', href: '/admin/security', icon: 'security' },
      { label: 'Roles and permissions', href: '/admin/roles', icon: 'shield_person' },
      { label: 'Single sign-on', href: '/admin/sso', icon: 'passkey' },
      { label: 'Support access', href: '/admin/support', icon: 'support_agent' },
      { label: 'Audit log', href: '/admin/audit', icon: 'history' },
      { label: 'Data and privacy', href: '/admin/data', icon: 'privacy_tip' },
    ] },
    { label: 'Communication', links: [
      { label: 'Mail setup', href: '/admin/mail', icon: 'mark_email_read' },
      { label: 'Integrations', href: '/admin/integrations', icon: 'extension' },
    ] },
    { label: 'AI', links: [
      { label: 'Usage, budget and limits', href: '/admin/ai-usage', icon: 'monitoring' },
      { label: 'AI features', href: '/admin/ai-features', icon: 'toggle_on' },
      { label: 'Providers', href: '/admin/ai-providers', icon: 'hub' },
      { label: 'Skills and tools', href: '/admin/ai-skills', icon: 'construction' },
      { label: 'Evaluation', href: '/admin/ai-evaluation', icon: 'rule' },
    ] },
    { label: 'Billing', links: [{ label: 'Plan and invoices', href: '/admin/billing', icon: 'credit_card' }] },
  ],
};

/** Every link in a panel, flattened. */
export function panelLinks(sections: PanelSection[]): PanelLink[] {
  return sections.flatMap((s) => [...(s.links ?? []), ...(s.groups ?? []).flatMap((g) => g.links)]);
}

/** Where the bare section address (such as /work) sends people. */
export function sectionLanding(item: NavItem): string {
  return item.landing ?? panelLinks(moduleNav[item.id] ?? [])[0]?.href ?? '/';
}

/** The section whose panel to show for a path. */
export function activeSection(pathname: string): NavItem | undefined {
  const href = activeHref(pathname);
  return navItems.find((i) => i.href === href);
}
