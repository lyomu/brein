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
      'Ask a question and get an answer built from your own pages, tasks, mail and chat, with the sources beside it. It only ever reads what the person asking may open.',
    features: [
      { icon: 'quick_reference_all', title: 'Answers with sources', text: 'Every answer shows where it came from, so people can check it in a click.' },
      { icon: 'edit_document', title: 'Drafts and summaries', text: 'Draft a document, summarise a long thread, or turn meeting notes into tasks.' },
      { icon: 'smart_toy', title: 'AI workers, on a short lead', text: 'Agents do authorised work alongside people. Anything that changes data waits for a person to approve it.' },
      { icon: 'hub', title: 'Your choice of model', text: 'Use the providers you trust, or models on your own servers, with a budget per workspace.' },
    ],
    connects: ['Reads across the wiki, work, people, mail and chat at once.', 'Respects every permission: private pages stay private.', 'Every action an agent takes is in the audit log.'],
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
    connects: ['A decision in chat becomes a task that links back to it.', 'Mail about a customer shows on their CRM record.', 'The brain can summarise a channel you missed.'],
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
];

export const hero = {
  eyebrow: 'Company Brain',
  title: 'The brain your',
  titleAccent: 'company runs on.',
  text: 'Your docs, projects, chat, people and operations on one shared model, with an AI that understands all of it and shows its sources.',
};

export type Visual = 'sources' | 'tasks' | 'approve' | 'models' | 'search' | 'permissions' | 'doc' | 'workload' | 'desk';

/** The grid under the hero: what the brain does, each with a small picture drawn from the product. */
export const abilities: { label: string; text: string; visual: Visual }[] = [
  { label: 'Answers with sources', text: 'Ask anything about the company. Every answer shows the pages, tasks and messages it came from.', visual: 'sources' },
  { label: 'Specs into tasks', text: 'Turn a page into tasks in one step. Each task keeps a link back to the page it came from.', visual: 'tasks' },
  { label: 'AI workers that ask first', text: 'Agents prepare the work. Anything that changes data waits for a person to approve it.', visual: 'approve' },
  { label: 'Your choice of model', text: 'Use the providers you trust, or models on your own servers, with a budget you set.', visual: 'models' },
  { label: 'One search', text: 'Pages, tasks, people, mail, chat and records, from one box.', visual: 'search' },
  { label: 'Permissions everywhere', text: 'Search and the brain only show what the person asking may open. Private stays private.', visual: 'permissions' },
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

/** Sample runs by AI workers. They only read, draft and propose: a person approves every change (ADR 0029). */
export const workerLog = [
  { what: 'Summarised the support inbox for Monday', who: 'Support agent', at: '9:02', state: 'done' as const },
  { what: 'Drafted 6 tasks from “Autumn launch plan”', who: 'Planning agent', at: '9:14', state: 'done' as const },
  { what: 'Wants to move 3 tasks to next week', who: 'Planning agent', at: '9:15', state: 'waiting' as const },
  { what: 'Found 2 invoices that don’t match their orders', who: 'Finance agent', at: '9:31', state: 'done' as const },
  { what: 'Asked to reassign a task: declined by Mei Lin', who: 'Planning agent', at: '9:40', state: 'declined' as const },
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

export const faq = [
  { q: 'What is Company Brain?', a: 'One product for a company’s knowledge, work, communication, people and operations, on one shared model, with an AI that understands all of it. It replaces a stack of separate tools with one that links everything together.' },
  { q: 'Is there a free trial?', a: 'Yes. Every new workspace starts on a trial with the full product and a small AI allowance. Choose a plan when you are ready.' },
  { q: 'Can the AI see things I can’t?', a: 'No. The brain only ever reads what the person asking may open, and every answer shows its sources so you can check it.' },
  { q: 'Does the AI change things on its own?', a: 'Not without you. AI workers can prepare changes, but anything that changes data waits for a person to approve it, and every action is in the audit log.' },
  { q: 'Which AI models does it use?', a: 'The workspace chooses: well-known providers, or models running on your own servers. Admins set a budget and see the cost.' },
  { q: 'Can we move our data in and out?', a: 'Yes. Bring files into pages and customers in from a spreadsheet, connect mail and calendars, and export the whole workspace at any time.' },
  { q: 'Can we run it on our own servers?', a: 'Yes, with the Enterprise edition. It is the same product, with a signed licence, on your own database and storage.' },
  { q: 'Can your staff see our workspace?', a: 'Only if an owner or admin lets them in, read-only, to the areas chosen and for a limited time. Every page they open is listed for you.' },
];

export const closing = {
  title: 'Give your company a brain',
  text: 'Create a workspace in a couple of minutes. Bring your team when you’re ready.',
};

export const footer = [
  { title: 'Product', links: [...modules.map((m) => ({ label: m.name, href: `/product/${m.slug}` })), { label: 'Pricing', href: '/#pricing' }] },
  { title: 'Learn', links: [{ label: 'How it works', href: '/how-it-works' }, { label: 'Security', href: '/security' }, { label: 'FAQ', href: '/faq' }] },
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
