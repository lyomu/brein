/**
 * The public site's words, in one place (ADR 0051). Pages and sections only lay these out, so a change of copy
 * never touches a component. Icons are Material Symbols names, as everywhere else in the app.
 */

import { BASE_DOMAIN } from '@/lib/host';

export const SIGN_UP_PATH = '/start';
export const CONTACT_EMAIL = 'hello@companybrain.app';
export const TALK_TO_US = `mailto:${CONTACT_EMAIL}?subject=Company%20Brain%20Enterprise`;

export type Feature = { title: string; text: string; icon: string };

export type Module = {
  slug: string;
  name: string;
  /** One word, for small chips. */
  short: string;
  icon: string;
  summary: string;
  /** The module's own page. */
  headline: string;
  intro: string;
  features: Feature[];
  /** How this module feeds and uses the others: the part a set of separate tools can't do. */
  connects: string[];
};

export const modules: Module[] = [
  {
    slug: 'knowledge',
    name: 'Knowledge',
    short: 'Knowledge',
    icon: 'menu_book',
    summary: 'A wiki with a rich editor, page trees, templates and live editing together.',
    headline: 'Write it down once. Find it from anywhere.',
    intro:
      'Pages, specs, policies and meeting notes live in one wiki that the rest of the workspace can see. Write together in real time, nest pages in a tree, and keep private pages private.',
    features: [
      { icon: 'edit_note', title: 'A writing surface people like', text: 'Headings, tables, callouts, embeds, mentions and a slash menu for every block. Export to PDF, Word or Markdown.' },
      { icon: 'group', title: 'Edit together', text: 'See who is on the page and where they are typing. Comments sit beside the text they are about.' },
      { icon: 'lock', title: 'Private by default where it matters', text: 'Share a page with a team, a person or the whole workspace. Search and the brain only ever show what you may open.' },
      { icon: 'history', title: 'Nothing is lost', text: 'Every version is kept. Bring back a deleted page or an earlier draft in a click.' },
    ],
    connects: ['Turn a spec into tasks without copying a line.', 'Tasks link back to the page and decision they came from.', 'The brain answers from your pages, with the page as its source.'],
  },
  {
    slug: 'work',
    name: 'Projects and tasks',
    short: 'Projects',
    icon: 'view_kanban',
    summary: 'Projects, boards, lists, timelines and workloads, with your own task statuses.',
    headline: 'Plan the work and see it move.',
    intro:
      'Projects hold the tasks, the people and the dates. Look at them as a board, a list, a timeline or a calendar, and see who has too much on before it becomes a problem.',
    features: [
      { icon: 'dashboard', title: 'Views for every team', text: 'Boards, lists, timelines and calendars over the same tasks. Save a filter and share it.' },
      { icon: 'account_tree', title: 'Your own workflow', text: 'Name your statuses and the steps between them. Portfolios roll projects up for leadership.' },
      { icon: 'monitoring', title: 'Workload you can trust', text: 'See each person’s week across every project, leave included, before you assign more.' },
      { icon: 'link', title: 'Context on every task', text: 'The doc it came from, the chat where it was decided, and the files and mail about it.' },
    ],
    connects: ['A task knows the page and the decision it came from.', 'Leave comes from People, so plans match who is actually in.', 'Ask the brain what is late and why, across every project.'],
  },
  {
    slug: 'brain',
    name: 'Company AI',
    short: 'AI',
    icon: 'neurology',
    summary: 'Answers with sources, drafts and summaries, and AI workers that act with approval.',
    headline: 'A brain that knows how your company works.',
    intro:
      'Ask a question and get an answer built from your pages, projects, tasks, people, meeting notes and company memory, with the sources beside it. It only ever reads what the person asking may open.',
    features: [
      { icon: 'quick_reference_all', title: 'Answers with sources', text: 'Every answer shows where it came from, so people can check it in a click.' },
      { icon: 'edit_document', title: 'Drafts and summaries', text: 'Draft a document in the writer, get the summary of a meeting, or a briefing of the figures that matter this week.' },
      { icon: 'smart_toy', title: 'AI workers, on a short lead', text: 'Agents do authorised work alongside people. Anything that changes data waits for a person to approve it.' },
      { icon: 'hub', title: 'Your choice of model', text: 'Use the providers you trust, or models on your own servers, with a budget per workspace.' },
    ],
    connects: ['Reads pages, projects, tasks, people, memory and meeting notes at once.', 'Respects every permission: private pages stay private.', 'Every action an agent takes is in the audit log.'],
  },
  {
    slug: 'communication',
    name: 'Chat, mail and calendar',
    short: 'Chat and mail',
    icon: 'forum',
    summary: 'Channels and direct messages, shared inboxes and a calendar that syncs both ways.',
    headline: 'Talk where the work is.',
    intro:
      'Channels, threads and direct messages; team mail with shared inboxes; and a calendar that syncs with Google and Microsoft. All of it searchable, and all of it linked to the work it is about.',
    features: [
      { icon: 'chat', title: 'Chat', text: 'Channels, threads, reactions and files. Turn a message into a task without leaving it.' },
      { icon: 'mail', title: 'Mail', text: 'Connect your mailboxes, share an inbox with a team, and keep each conversation next to its customer or project.' },
      { icon: 'calendar_month', title: 'Calendar', text: 'Your events and your team’s availability, with leave included. Book a room or a time in a couple of clicks.' },
      { icon: 'notifications', title: 'One inbox for what needs you', text: 'Mentions, approvals and replies in one place, instead of five apps’ worth of badges.' },
    ],
    connects: ['A decision in chat becomes a task that links back to it.', 'Mail about a customer shows on their CRM record.', 'A meeting’s transcript and summary stay with the event, once everyone invited has agreed.'],
  },
  {
    slug: 'people',
    name: 'People',
    short: 'People',
    icon: 'badge',
    summary: 'Profiles, teams and structure, leave, reviews and one-to-ones.',
    headline: 'Everyone, and how they fit together.',
    intro:
      'One place for who works here, what they do and who they work with: profiles, job history, skills, teams and the organisation chart. Leave, reviews and one-to-ones run on the same records.',
    features: [
      { icon: 'account_circle', title: 'Profiles people keep up to date', text: 'Role, team, skills, location and working hours, with history kept for every change.' },
      { icon: 'lan', title: 'Structure that stays current', text: 'Teams and reporting lines drawn from the records themselves, never a slide that goes stale.' },
      { icon: 'beach_access', title: 'Leave and time off', text: 'Requests, approvals and balances, shown on calendars and workloads automatically.' },
      { icon: 'rate_review', title: 'Reviews and one-to-ones', text: 'Notes, goals and reviews on a rhythm you choose, private to the people in them.' },
    ],
    connects: ['Leave shows on project workloads and calendars.', 'A leaver’s work and access are handed over in one step.', 'Ask the brain who knows about a topic.'],
  },
  {
    slug: 'operations',
    name: 'Operations',
    short: 'Operations',
    icon: 'precision_manufacturing',
    summary: 'Service desk, assets, money, CRM and approvals on the same data.',
    headline: 'Run the business side without another tool.',
    intro:
      'Requests to IT and HR, the laptops and licences you own, budgets and expenses, customers and deals: all on the same model as your work and people, with approvals that follow your rules.',
    features: [
      { icon: 'support_agent', title: 'Service desk', text: 'Requests with queues, forms and response targets, for IT, HR, facilities or anyone.' },
      { icon: 'devices', title: 'Assets and licences', text: 'Who has which laptop, which licences you pay for, and when they renew.' },
      { icon: 'payments', title: 'Money', text: 'Budgets, expenses, purchase orders and invoices, in your currency, with approvals in steps.' },
      { icon: 'handshake', title: 'CRM', text: 'Companies, contacts, deals and quotes, with the mail and meetings about them.' },
    ],
    connects: ['A new starter’s laptop, licences and tasks are set up together.', 'Approvals wait for the right person in one queue.', 'Every sensitive change is in the audit log.'],
  },
];

export const nav = [
  { label: 'Product', href: '/#product' },
  { label: 'How it works', href: '/how-it-works' },
  { label: 'Pricing', href: '/#pricing' },
  { label: 'Security', href: '/security' },
  { label: 'FAQ', href: '/faq' },
  { label: 'Help', href: '/help' },
];

export const hero = {
  eyebrow: 'Company Brain',
  title: 'The brain your',
  titleAccent: 'company runs on.',
  text: 'Your docs, projects, chat, people and operations on one shared model, with an AI that reads your company’s knowledge and work, and shows its sources.',
};

export type Visual =
  | 'sources'
  | 'tasks'
  | 'approve'
  | 'models'
  | 'search'
  | 'permissions'
  | 'doc'
  | 'workload'
  | 'desk'
  | 'memory'
  | 'meeting'
  | 'briefing'
  | 'apps'
  | 'skills'
  | 'alerts'
  | 'audit';

/** A small drawn panel described by data: the role tabs and the product pages each show one. */
export type Tone = 'primary' | 'success' | 'warning' | 'info' | 'destructive' | 'muted';
export type MockRow = {
  icon: string;
  text: string;
  tone?: Tone;
  badge?: { label: string; variant: 'success' | 'info' | 'warning' | 'danger' | 'neutral' | 'outline' };
  person?: string;
  /** Sits under the row above it, as a child. */
  indent?: boolean;
};
export type Mock = {
  kicker?: string;
  title: string;
  text?: string;
  rows?: MockRow[];
  /** Buttons drawn under the rows; the first is the main one. */
  actions?: string[];
  sources?: { icon: string; label: string }[];
  foot?: string;
};

/** The grid under the hero: what the brain does, each with a small picture drawn from the product. */
export const abilities: { label: string; text: string; visual: Visual }[] = [
  { label: 'Answers with sources', text: 'Ask anything about the company. Every answer shows the pages, tasks and messages it came from.', visual: 'sources' },
  { label: 'Specs into tasks', text: 'Turn a page into tasks in one step. Each task keeps a link back to the page it came from.', visual: 'tasks' },
  { label: 'AI workers that ask first', text: 'Agents prepare the work. Anything that changes data waits for a person to approve it.', visual: 'approve' },
  { label: 'Your choice of model', text: 'Use the providers you trust, or models on your own servers, with a budget you set.', visual: 'models' },
  { label: 'One search', text: 'Pages, tasks, projects, people, mail and chat, from one box.', visual: 'search' },
  { label: 'Permissions everywhere', text: 'Search and the brain only show what the person asking may open. Private stays private.', visual: 'permissions' },
];

/** The second grid: what the brain can draw on, beyond the pages and tasks themselves. */
export const reach: { label: string; text: string; visual: Visual }[] = [
  { label: 'Company memory', text: 'Write down how things are done here, for the whole company, one team or just you. The brain reads it before it answers.', visual: 'memory' },
  { label: 'Meeting notes, with consent', text: 'Upload a recording once everyone invited has agreed. You get a transcript and a summary, deleted after 90 days.', visual: 'meeting' },
  { label: 'Briefings on a schedule', text: 'Daily or weekly figures for the company, a team or a project. The AI words them, and every fact links to its source.', visual: 'briefing' },
  { label: 'Connected apps and MCP', text: 'Connect Google, Microsoft, GitHub, Slack and more. Add MCP servers and switch on the exact tools agents may use.', visual: 'apps' },
  { label: 'Skills that behave', text: 'Named, reviewed jobs such as research and my week, each with a step limit and a check on its answer.', visual: 'skills' },
  { label: 'Alerts from clear rules', text: 'An approval waiting three days or a decision left open for two weeks is flagged by a rule you can read, not a guess.', visual: 'alerts' },
];

/** The AI's guardrails, as three large cells. Only what the product does today: no promises about other companies' terms. */
export const trust = {
  title: 'Your data,',
  accent: 'your rules for the AI',
  points: [
    { label: 'Providers you approve', text: 'Limit a workspace to the AI providers it approves, or to models running on your own servers.', visual: 'models' as Visual },
    { label: 'Only what you may open', text: 'Every source is checked against the asker’s access before the model sees a word of it.', visual: 'permissions' as Visual },
    { label: 'Every AI action on record', text: 'Each skill run and agent action is in the audit log: which tools, how many model calls, who approved.', visual: 'audit' as Visual },
  ],
};

/** Questions people ask the brain, for the moving rows of chips. */
export const asks = [
  ['What did we decide about pricing?', 'What’s late on the launch?', 'Who knows our payroll setup?', 'What’s on my plate this week?', 'Which tasks block the release?'],
  ['Summarise the supplier review', 'Draft the onboarding page', 'What changed in the leave policy?', 'How far along is the office move?', 'Who owns the warehouse lease?'],
];

/** The role tabs: the same product, seen by six different people. */
export const roles: { key: string; name: string; line: string; mock: Mock }[] = [
  {
    key: 'projects',
    name: 'Project lead',
    line: 'Plans and rebalances the week',
    mock: {
      kicker: 'AI project manager · proposed plan',
      title: 'Autumn launch: two days at risk',
      rows: [
        { icon: 'event', text: 'Move “Brief support” to Thursday', tone: 'info', badge: { label: 'Proposed', variant: 'info' } },
        { icon: 'person_add', text: 'Add Tomás to the pricing page', tone: 'info', badge: { label: 'Proposed', variant: 'info' } },
        { icon: 'block', text: 'Launch review waits on the pricing page', tone: 'warning', badge: { label: 'Blocker', variant: 'warning' } },
      ],
      actions: ['Approve plan', 'Decline'],
    },
  },
  {
    key: 'engineering',
    name: 'Engineering lead',
    line: 'Keeps delivery moving',
    mock: {
      kicker: 'Platform · Release 2.4',
      title: 'Rate limits for the public API',
      rows: [
        { icon: 'merge', text: 'Pull request #482 · open', tone: 'success', badge: { label: 'GitHub', variant: 'outline' } },
        { icon: 'link', text: 'Blocks: “Publish API docs”', tone: 'warning' },
        { icon: 'flag', text: 'Milestone: Release 2.4, Friday', tone: 'primary' },
        { icon: 'menu_book', text: 'Spec: API limits, v3', tone: 'muted' },
      ],
      foot: 'Assigned to Mei Lin · 3 points',
    },
  },
  {
    key: 'operations',
    name: 'Head of operations',
    line: 'Runs requests and spending',
    mock: {
      kicker: 'Service desk · IT queue',
      title: '4 requests near their target',
      rows: [
        { icon: 'laptop_mac', text: 'New laptop for Priya Nair', badge: { label: '2h left', variant: 'warning' }, person: 'Priya Nair' },
        { icon: 'vpn_key', text: 'Access to the finance share', badge: { label: 'On track', variant: 'success' }, person: 'Kofi Mensah' },
        { icon: 'receipt_long', text: 'PO-0142 · two monitors · $640', badge: { label: 'Needs approval', variant: 'info' } },
      ],
      actions: ['Open queue'],
    },
  },
  {
    key: 'people',
    name: 'People team',
    line: 'Looks after everyone',
    mock: {
      kicker: 'People · Starting Monday',
      title: 'Priya Nair, Design team',
      rows: [
        { icon: 'badge', text: 'Profile and reporting line', tone: 'success', badge: { label: 'Done', variant: 'success' } },
        { icon: 'devices', text: 'Laptop and licences', tone: 'success', badge: { label: 'Assigned', variant: 'success' } },
        { icon: 'task_alt', text: 'First-week tasks', tone: 'info', badge: { label: '5 open', variant: 'info' } },
        { icon: 'beach_access', text: 'Leave balance set: 21 days', tone: 'muted' },
      ],
    },
  },
  {
    key: 'founder',
    name: 'Founder or CEO',
    line: 'Sees the whole company',
    mock: {
      kicker: 'Briefing · Monday, company',
      title: 'A steady week, one launch at risk',
      text: 'Open tasks fell 8% [F1]. Two projects are past their milestone [F2]. Three approvals have waited over three days [F3].',
      sources: [
        { icon: 'insights', label: 'F1 Tasks' },
        { icon: 'flag', label: 'F2 Milestones' },
        { icon: 'approval', label: 'F3 Approvals' },
      ],
    },
  },
  {
    key: 'everyone',
    name: 'Everyone',
    line: 'Finds anything, fast',
    mock: {
      kicker: 'Ask the brain',
      title: 'Who owns the warehouse lease?',
      text: 'Kofi Mensah. The lease renews on 1 March, and the renewal task is due on 15 February.',
      sources: [
        { icon: 'menu_book', label: 'Lease terms, 2026' },
        { icon: 'task_alt', label: 'Renew the lease' },
        { icon: 'badge', label: 'Kofi Mensah' },
      ],
    },
  },
];

/** True of the product by design: not a benchmark. */
export const facts = [
  { value: '1', label: 'Shared model', note: 'under every part of the product' },
  { value: '6', label: 'Products', note: 'in one workspace, one sign-in' },
  { value: '0', label: 'Silent changes', note: 'every AI change waits for a yes' },
  { value: '90', label: 'Days', note: 'then meeting transcripts are deleted' },
];

export const statement = { title: 'An AI that knows', accent: 'your company', text: 'Not a chatbot beside your work. A brain inside it.' };

/** The alternating rows: three things that only work because everything is on one model. */
export const stories: { title: string; text: string; visual: Visual }[] = [
  {
    title: 'Docs that turn into work',
    text: 'Write the plan once, then make its tasks from the page itself. The page and the tasks stay linked, so nobody copies between a wiki and a project tool.',
    visual: 'doc',
  },
  {
    title: 'Plans that know who’s in',
    text: 'Leave, working hours and every project are on the same model, so you can see who is away or already full before you give them more.',
    visual: 'workload',
  },
  {
    title: 'Operations on the same data',
    text: 'A request to IT, a new starter’s laptop, a purchase that needs approval: each one knows the person, the team and the budget it belongs to.',
    visual: 'desk',
  },
];

/**
 * Sample runs by AI workers, skills and briefings. They only read, draft and propose: a person approves every change
 * (ADR 0029). The landing page scrolls through them.
 */
export const workerLog = [
  { what: 'Drafted a plan for “Office move”: 6 milestones', who: 'Project agent', at: '9:02', state: 'done' as const },
  { what: 'Wrote Monday’s briefing for the Design team', who: 'Briefing', at: '9:05', state: 'done' as const },
  { what: 'Wants to move 3 tasks to next week', who: 'Planning agent', at: '9:14', state: 'waiting' as const },
  { what: 'Researched “warehouse lease” across 4 pages', who: 'Research skill', at: '9:21', state: 'done' as const },
  { what: 'Summarised the supplier review meeting', who: 'Meeting notes', at: '9:36', state: 'done' as const },
  { what: 'Asked to reassign a task: declined by Mei Lin', who: 'Planning agent', at: '9:40', state: 'declined' as const },
  { what: 'Listed your week: 9 tasks, 2 overdue', who: 'My week skill', at: '9:48', state: 'done' as const },
  { what: 'Wants to open 4 tasks from “Q3 hiring plan”', who: 'Planning agent', at: '10:05', state: 'waiting' as const },
];

export const steps = [
  { title: 'Create your workspace', text: `Pick an address like acme.${BASE_DOMAIN}. It is yours alone: separate data, separate sign-in.` },
  { title: 'Bring your team and your tools', text: 'Invite people or sign them in with your identity provider. Connect mail, calendars and the apps you keep.' },
  { title: 'Write, plan and talk in one place', text: 'Specs become tasks, chats become decisions, and everything links to everything it is about.' },
  { title: 'Ask the brain', text: 'Ask what is late, what was decided or who knows. Every answer shows its sources, and only what you may see.' },
];

export type Plan = { key: string; name: string; price: string; per: string; summary: string; features: string[]; cta: { label: string; href: string }; featured?: boolean };

/** The plan catalogue as it ships (V54). Operators can change prices in the console; keep this in step when they do. */
export const plans: Plan[] = [
  {
    key: 'team',
    name: 'Team',
    price: '$8',
    per: 'per person per month',
    summary: 'Everything in one workspace.',
    features: ['Knowledge, projects, chat, mail and calendar', 'People, service desk, assets and money', 'Company AI and AI workers, with a monthly allowance', 'Two-step verification, security policy and audit log'],
    cta: { label: 'Create your workspace', href: SIGN_UP_PATH },
  },
  {
    key: 'business',
    name: 'Business',
    price: '$15',
    per: 'per person per month',
    summary: 'For teams that lean on the brain.',
    features: ['Everything in Team', 'Two and a half times the AI allowance', 'Priority support'],
    cta: { label: 'Create your workspace', href: SIGN_UP_PATH },
    featured: true,
  },
  {
    key: 'enterprise',
    name: 'Enterprise',
    price: 'Let’s talk',
    per: 'on your own terms',
    summary: 'For your own terms and servers.',
    features: ['Everything in Business', 'Single sign-on', 'Custom roles', 'Self-hosted on your servers, if you prefer'],
    cta: { label: 'Talk to us', href: TALK_TO_US },
  },
];

export const deployment = {
  title: 'Our cloud,',
  accent: 'or your own servers',
  text: 'Most teams start on our cloud in minutes. When your data has to stay inside your walls, the Enterprise edition runs the same product on your servers.',
  options: [
    {
      icon: 'cloud',
      name: 'Company Brain Cloud',
      points: ['Ready in minutes, updated for you', 'Each workspace on its own address, with its data kept apart', 'Backups, monitoring and a public status page', 'Our support can help, only when you let them in'],
    },
    {
      icon: 'dns',
      name: 'Self-hosted',
      points: ['The same product on your own infrastructure', 'Your database, your storage, your AI models', 'A signed licence that works offline', 'Checks in for updates only if you turn it on'],
    },
  ],
};

export const security = {
  title: 'Built to be trusted',
  accent: 'with everything',
  text: 'A company’s brain holds its most sensitive knowledge, so security is in the design.',
  points: [
    { icon: 'shield_lock', title: 'Isolation in the database', text: 'Every workspace’s rows are fenced off by the database itself, not only by the application.' },
    { icon: 'key', title: 'Sign-in you control', text: 'Two-step verification, single sign-on, automatic provisioning, session limits and IP allow lists.' },
    { icon: 'visibility_lock', title: 'Permissions everywhere', text: 'Search, the AI and every API respect the same permissions. Private stays private.' },
    { icon: 'manage_search', title: 'An audit log for what matters', text: 'Role changes, exports, approvals and AI actions are recorded with who, what and when.' },
    { icon: 'support_agent', title: 'Support only with your say-so', text: 'Our staff can’t see inside your workspace unless an owner lets them, read-only, for a limited time.' },
    { icon: 'download', title: 'Your data stays yours', text: 'Export the whole workspace whenever you like, and delete it completely when you leave.' },
  ],
};

export type FaqGroup = 'The product' | 'The AI' | 'Security and data' | 'Plans';

/** The landing page shows the first six; the FAQ page shows them all, by group. */
export const faq: { q: string; a: string; group: FaqGroup }[] = [
  { group: 'The product', q: 'What is Company Brain?', a: 'One product for a company’s knowledge, work, communication, people and operations, on one shared model, with an AI that reads your knowledge and work. It replaces a stack of separate tools with one that links everything together.' },
  { group: 'Plans', q: 'Is there a free trial?', a: 'Yes. Every new workspace starts on a trial with the full product and a small AI allowance. Choose a plan when you are ready.' },
  { group: 'The AI', q: 'Can the AI see things I can’t?', a: 'No. The brain only ever reads what the person asking may open, and every answer shows its sources so you can check it.' },
  { group: 'The AI', q: 'Does the AI change things on its own?', a: 'Not without you. AI workers can read and prepare changes, but anything that changes data waits for a person to approve it, and every action is in the audit log.' },
  { group: 'The AI', q: 'Which AI models does it use?', a: 'The workspace chooses: well-known providers, or models running on your own servers. Admins can limit the workspace to the providers they approve, set a budget and see the cost.' },
  { group: 'Security and data', q: 'Can your staff see our workspace?', a: 'Only if an owner or admin lets them in, read-only, to the areas chosen and for a limited time. Every page they open is listed for you.' },
  { group: 'The product', q: 'Can we run it on our own servers?', a: 'Yes, with the Enterprise edition. It is the same product, with a signed licence, on your own database and storage.' },
  { group: 'The product', q: 'Can we move our data in and out?', a: 'Yes. Bring customers in from a spreadsheet, connect mail and calendars, and export the whole workspace at any time.' },
  { group: 'The AI', q: 'What does the AI read?', a: 'Pages, people, projects, tasks, company memory and meeting transcripts, each through the asker’s own access. Chat messages are not a source for the brain.' },
  { group: 'The AI', q: 'Do you train AI models on our data?', a: 'We don’t train any model on your data. Text sent to a hosted AI provider is covered by that provider’s terms, which is why a workspace can choose its providers, or keep to models on its own servers.' },
  { group: 'The AI', q: 'What happens to meeting recordings?', a: 'A recording can only be uploaded once everyone invited has agreed. Anyone who withdraws deletes the transcript and its summary, and transcripts are deleted after 90 days in any case.' },
  { group: 'The AI', q: 'Can we connect our own tools to the AI?', a: 'Yes, through MCP servers. A manager adds the server, sees which tools it offers, and switches on only the ones agents may use. Nothing is switched on by itself.' },
  { group: 'Security and data', q: 'How is our data kept apart from other companies’?', a: 'Each workspace has its own address and sign-in, and the database itself fences off every workspace’s rows, not only the application.' },
  { group: 'Security and data', q: 'What is in the audit log?', a: 'Role changes, exports, approvals, support access and AI actions, with who, what and when. The audit log is never trimmed.' },
  { group: 'Security and data', q: 'Can we delete everything when we leave?', a: 'Yes. An owner can export the whole workspace, then delete it completely.' },
  { group: 'Plans', q: 'How is it priced?', a: 'Per person per month: Team at $8, Business at $15. Enterprise, with single sign-on, custom roles and self-hosting, is priced with you.' },
  { group: 'Plans', q: 'What is the AI allowance?', a: 'Each plan includes a monthly amount of AI use for the workspace. Business has two and a half times Team’s allowance, and admins see the cost as it is used.' },
];

export const closing = {
  title: 'Give your company a brain',
  text: 'Create a workspace in a couple of minutes. Bring your team when you’re ready.',
};

export const footer = [
  { title: 'Product', links: [...modules.map((m) => ({ label: m.name, href: `/product/${m.slug}` })), { label: 'Pricing', href: '/#pricing' }] },
  { title: 'Learn', links: [{ label: 'How it works', href: '/how-it-works' }, { label: 'Security', href: '/security' }, { label: 'FAQ', href: '/faq' }, { label: 'Help centre', href: '/help' }] },
  {
    title: 'Company',
    links: [
      { label: 'Contact', href: `mailto:${CONTACT_EMAIL}` },
      { label: 'Terms', href: '/terms' },
      { label: 'Privacy', href: '/privacy' },
      { label: 'Report abuse', href: '/report-abuse' },
    ],
  },
];
