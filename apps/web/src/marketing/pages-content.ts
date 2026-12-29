/**
 * The inner pages' longer words (ADR 0051): each product page's walkthrough and questions, how it works, and the
 * security page. Only what the product does today; anything waiting on a decision or on hosting is left out.
 */

import type { Feature, Mock } from './content';

export type Story = { title: string; text: string; mock: Mock };
export type ModuleDetail = { more: Feature[]; stories: Story[]; faq: { q: string; a: string }[] };

export const moduleDetail: Record<string, ModuleDetail> = {
  knowledge: {
    more: [
      { icon: 'widgets', title: 'Blocks for every kind of page', text: 'Tables, callouts, code, embeds and more from one insert menu, or start from a template.' },
      { icon: 'event_repeat', title: 'Pages that stay true', text: 'When a page goes stale, its author is asked once whether it is still right.' },
    ],
    stories: [
      {
        title: 'Write it together',
        text: 'Everyone on the page sees who else is there and where they are typing. Comments sit beside the words they are about, and a draft stays a draft until you publish it.',
        mock: {
          kicker: 'Knowledge · Policies',
          title: 'Holiday policy',
          rows: [
            { icon: 'edit', text: 'Mei Lin is editing “Carry-over”', tone: 'primary', person: 'Mei Lin' },
            { icon: 'comment', text: 'Tomás: add the rule for part-time staff', tone: 'info', person: 'Tomás Rivera' },
            { icon: 'history', text: 'Version 12, saved 2 minutes ago', tone: 'muted' },
          ],
          foot: 'Shared with everyone',
        },
      },
      {
        title: 'From the page to the work',
        text: 'Pick the lines of a plan that are really tasks and make them in one step. Each task keeps a link to the page, so the reason for the work is one click away.',
        mock: {
          kicker: 'Knowledge · Launch',
          title: 'Autumn launch plan',
          rows: [
            { icon: 'menu_book', text: 'We launch on 14 October…', tone: 'primary' },
            { icon: 'add_task', text: 'Write the pricing page', tone: 'success', person: 'Amara Okafor', indent: true },
            { icon: 'add_task', text: 'Brief the support team', tone: 'success', person: 'Tomás Rivera', indent: true },
          ],
          actions: ['Create 2 tasks'],
        },
      },
      {
        title: 'Ask the wiki, not a colleague',
        text: 'The brain answers from the pages you may read, and shows them as its sources. Private pages stay out of other people’s answers.',
        mock: {
          kicker: 'Ask the brain',
          title: 'How many days can I carry over?',
          text: 'Up to five days, used by the end of March. Part-time staff carry over a share of five.',
          sources: [{ icon: 'menu_book', label: 'Holiday policy' }],
        },
      },
    ],
    faq: [
      { q: 'Who can see a page?', a: 'Whoever it is shared with: the whole workspace, a team, chosen people or only you. Search and the brain follow the same rule.' },
      { q: 'Can I get an earlier version back?', a: 'Yes. Every version is kept, and a deleted page can be brought back.' },
      { q: 'Can I take a page out?', a: 'Export any page to PDF, Word or Markdown.' },
    ],
  },
  work: {
    more: [
      { icon: 'flag', title: 'Milestones and dependencies', text: 'Link tasks across projects. A blocker warns, it never forbids, and you hear when you are unblocked.' },
      { icon: 'repeat', title: 'Repeats and bulk changes', text: 'A task can repeat when it is done. Change many at once, never beyond your own rights.' },
    ],
    stories: [
      {
        title: 'An AI project manager that proposes',
        text: 'Ask for a plan, or for help with a week that slipped. It drafts dates, owners and milestones from the project itself, and nothing changes until you approve.',
        mock: {
          kicker: 'Create with agent',
          title: 'Office move: proposed plan',
          rows: [
            { icon: 'flag', text: 'Lease signed · 1 March', tone: 'primary' },
            { icon: 'flag', text: 'Fit-out finished · 12 April', tone: 'primary' },
            { icon: 'flag', text: 'Move weekend · 26 April', tone: 'primary' },
          ],
          actions: ['Create project', 'Change'],
        },
      },
      {
        title: 'Goals with real key results',
        text: 'Company, team and personal goals, each with key results you can measure and check-ins on a rhythm. Projects link to the goals they serve.',
        mock: {
          kicker: 'Goals · This quarter',
          title: 'Faster answers for customers',
          rows: [
            { icon: 'trending_up', text: 'First reply under 4 hours · 72%', tone: 'success', badge: { label: 'On track', variant: 'success' } },
            { icon: 'trending_flat', text: 'Help centre covers top 20 questions · 11 of 20', tone: 'warning', badge: { label: 'At risk', variant: 'warning' } },
          ],
          foot: 'Last check-in by Kofi Mensah, Monday',
        },
      },
      {
        title: 'Engineering on the task',
        text: 'Pull requests and commits from GitHub or GitLab show on the task they belong to, with its points, its milestone and the spec it came from.',
        mock: {
          kicker: 'Platform · Release 2.4',
          title: 'Rate limits for the public API',
          rows: [
            { icon: 'merge', text: 'Pull request #482 · open', tone: 'success', badge: { label: 'GitHub', variant: 'outline' } },
            { icon: 'link', text: 'Blocks: “Publish API docs”', tone: 'warning' },
            { icon: 'menu_book', text: 'Spec: API limits, v3', tone: 'muted' },
          ],
        },
      },
    ],
    faq: [
      { q: 'Can each team have its own statuses?', a: 'Yes. Each department can have its own list of statuses, and tasks move across safely when a workflow changes.' },
      { q: 'Does the AI change my plan?', a: 'No. It drafts and proposes. You approve or decline every change.' },
      { q: 'Can we link our code?', a: 'Yes, from GitHub and GitLab. Pull requests and commits show on their task.' },
    ],
  },
  brain: {
    more: [
      { icon: 'psychology', title: 'Company memory', text: 'How things are done here, written down for the whole company, a team or yourself, and read before every answer.' },
      { icon: 'summarize', title: 'Briefings', text: 'Daily or weekly figures for the company, a team or a project, worded by the AI with every fact linked.' },
    ],
    stories: [
      {
        title: 'Answers you can check',
        text: 'Every answer lists the pages, tasks and notes it was built from. One click opens the source, so nobody has to take the AI’s word for it.',
        mock: {
          kicker: 'Ask the brain',
          title: 'Are we on track for the launch?',
          text: 'Mostly. The review is booked, but the pricing page is due in two days and still in progress.',
          sources: [
            { icon: 'menu_book', label: 'Autumn launch plan' },
            { icon: 'task_alt', label: '3 tasks' },
            { icon: 'mic', label: 'Launch kickoff notes' },
          ],
        },
      },
      {
        title: 'Agents that ask first',
        text: 'Assign a task to an agent or start one on a schedule. It acts with the rights of the person who started it, and stops for a yes before it changes anything.',
        mock: {
          kicker: 'Waiting for you',
          title: 'Planning agent wants to move 3 tasks',
          rows: [
            { icon: 'event', text: 'Brief support → Thursday', tone: 'info' },
            { icon: 'event', text: 'Launch review → next Monday', tone: 'info' },
            { icon: 'event', text: 'Press list → next Tuesday', tone: 'info' },
          ],
          actions: ['Approve', 'Decline'],
        },
      },
      {
        title: 'A budget you set',
        text: 'Every model call is metered by person, feature and model. Admins set the workspace’s budget, choose its providers and see the cost as it happens.',
        mock: {
          kicker: 'Admin · AI usage',
          title: 'This month: 40% of budget',
          rows: [
            { icon: 'neurology', text: 'Answers · 1,284 questions', tone: 'primary' },
            { icon: 'smart_toy', text: 'Agents · 212 runs', tone: 'primary' },
            { icon: 'summarize', text: 'Briefings · 36', tone: 'primary' },
          ],
          foot: 'Providers allowed: 1 hosted, 1 on your servers',
        },
      },
    ],
    faq: [
      { q: 'What does it read?', a: 'Pages, people, projects, tasks, company memory and meeting transcripts, through the asker’s own access. Chat messages are not a source.' },
      { q: 'What can an agent do without approval?', a: 'Read and draft. Anything that changes data becomes a proposal that waits for a person.' },
      { q: 'Can we use our own model?', a: 'Yes. Point the workspace at a model on your own servers, or limit it to the providers you approve.' },
    ],
  },
  communication: {
    more: [
      { icon: 'mic', title: 'Meeting notes, with consent', text: 'Upload a recording once everyone invited has agreed. Get a transcript and a summary, deleted after 90 days.' },
      { icon: 'sync', title: 'Calendars both ways', text: 'Events move both ways with Google and Microsoft, repeats and all-day events included.' },
    ],
    stories: [
      {
        title: 'Chat that turns into work',
        text: 'Channels, threads and direct messages, with files and reactions. When a message is really a task, make it one, with a link back to the conversation.',
        mock: {
          kicker: '#launch',
          title: 'Amara Okafor',
          text: 'Can someone own the press list before Friday?',
          rows: [{ icon: 'add_task', text: 'Task created: Prepare the press list', tone: 'success', person: 'Tomás Rivera' }],
        },
      },
      {
        title: 'Mail your team can share',
        text: 'Connect your mailboxes, share an inbox with a team, and see each conversation beside the customer or project it is about.',
        mock: {
          kicker: 'Shared inbox · Sales',
          title: '3 conversations need a reply',
          rows: [
            { icon: 'mail', text: 'Re: Quote Q-0087 for Harbour Foods', badge: { label: 'Kofi', variant: 'outline' } },
            { icon: 'mail', text: 'Demo for 40 seats?', badge: { label: 'Unassigned', variant: 'warning' } },
            { icon: 'mail', text: 'Invoice question, March', badge: { label: 'Mei', variant: 'outline' } },
          ],
        },
      },
      {
        title: 'Meetings that leave a record',
        text: 'A meeting is a calendar event. Once everyone invited agrees, its recording becomes a transcript and a summary that only those people can read.',
        mock: {
          kicker: 'Supplier review · Tuesday',
          title: 'Everyone agreed to a transcript',
          rows: [
            { icon: 'check_circle', text: 'Amara Okafor', tone: 'success' },
            { icon: 'check_circle', text: 'Kofi Mensah', tone: 'success' },
            { icon: 'check_circle', text: 'Mei Lin', tone: 'success' },
          ],
          foot: 'Transcript deleted after 90 days',
        },
      },
    ],
    faq: [
      { q: 'Does the AI read our chat?', a: 'No. Chat messages are not a source for the brain.' },
      { q: 'Which calendars sync?', a: 'Google and Microsoft, both ways, on a schedule.' },
      { q: 'Can a team share an inbox?', a: 'Yes. Connect a mailbox once and choose who works from it.' },
    ],
  },
  people: {
    more: [
      { icon: 'workspaces', title: 'Who knows what', text: 'Skills on every profile, so anyone can find the person who knows.' },
      { icon: 'flag', title: 'Personal goals', text: 'Goals with check-ins for each person, beside their team’s.' },
    ],
    stories: [
      {
        title: 'Structure that draws itself',
        text: 'Teams and reporting lines come from the people records, so the organisation chart is right the day someone moves.',
        mock: {
          kicker: 'People · Design team',
          title: 'Amara Okafor, Head of design',
          rows: [
            { icon: 'subdirectory_arrow_right', text: 'Priya Nair, Designer', person: 'Priya Nair', indent: true },
            { icon: 'subdirectory_arrow_right', text: 'Tomás Rivera, Researcher', person: 'Tomás Rivera', indent: true },
          ],
          foot: 'History kept for every change',
        },
      },
      {
        title: 'Leave that plans ahead',
        text: 'Requests, approvals and balances in one place. Approved leave shows on calendars and project workloads straight away.',
        mock: {
          kicker: 'Leave · Request',
          title: 'Tomás Rivera, 3 days',
          rows: [
            { icon: 'date_range', text: 'Wed 14 to Fri 16 May', tone: 'primary' },
            { icon: 'warning', text: '2 of his tasks are due that week', tone: 'warning' },
          ],
          actions: ['Approve', 'Decline'],
        },
      },
      {
        title: 'Starting and leaving, handled',
        text: 'A new starter’s profile, laptop, licences and first tasks are set up together. When someone leaves, their work and access are handed over in one step.',
        mock: {
          kicker: 'People · Starting Monday',
          title: 'Priya Nair, Design team',
          rows: [
            { icon: 'badge', text: 'Profile and reporting line', tone: 'success', badge: { label: 'Done', variant: 'success' } },
            { icon: 'devices', text: 'Laptop and licences', tone: 'success', badge: { label: 'Assigned', variant: 'success' } },
            { icon: 'task_alt', text: 'First-week tasks', tone: 'info', badge: { label: '5 open', variant: 'info' } },
          ],
        },
      },
    ],
    faq: [
      { q: 'Who can see a review?', a: 'Only the people in it. Reviews and one-to-one notes are private to them.' },
      { q: 'Does leave show on plans?', a: 'Yes. Approved leave shows on calendars and on project workloads.' },
      { q: 'Is job history kept?', a: 'Yes. Every change to a role, team or manager is kept with its date.' },
    ],
  },
  operations: {
    more: [
      { icon: 'receipt_long', title: 'Numbered documents', text: 'Purchase orders, receiving, matching and invoices to customers, each numbered by the server.' },
      { icon: 'table_view', title: 'CSV in and out', text: 'Export records to CSV, and bring customers in from a spreadsheet.' },
    ],
    stories: [
      {
        title: 'A service desk with targets',
        text: 'Requests to IT, HR or facilities arrive through forms into queues, each with a response target, and the right people see what is close to its limit.',
        mock: {
          kicker: 'Service desk · IT queue',
          title: '4 requests near their target',
          rows: [
            { icon: 'laptop_mac', text: 'New laptop for Priya Nair', badge: { label: '2h left', variant: 'warning' } },
            { icon: 'vpn_key', text: 'Access to the finance share', badge: { label: 'On track', variant: 'success' } },
            { icon: 'print', text: 'Printer on floor 2', badge: { label: 'On track', variant: 'success' } },
          ],
        },
      },
      {
        title: 'Spending with approvals in steps',
        text: 'Budgets, expenses and purchase orders in your currency. Each step waits for the right person, and goods received are matched to what was ordered.',
        mock: {
          kicker: 'Money · PO-0142',
          title: 'Two monitors · $640',
          rows: [
            { icon: 'check_circle', text: 'Team lead approved', tone: 'success' },
            { icon: 'pending', text: 'Finance to approve', tone: 'info' },
            { icon: 'inventory_2', text: 'Receive and match', tone: 'muted' },
          ],
          actions: ['Approve', 'Decline'],
        },
      },
      {
        title: 'A CRM that sees the mail',
        text: 'Companies, contacts, deals and quotes, with the mail and meetings about each one on the record. Follow-ups are tasks, so they land in someone’s week.',
        mock: {
          kicker: 'CRM · Deal',
          title: 'Harbour Foods · 40 seats',
          rows: [
            { icon: 'request_quote', text: 'Quote Q-0087 sent', tone: 'primary' },
            { icon: 'mail', text: 'Re: Quote Q-0087 · yesterday', tone: 'muted' },
            { icon: 'task_alt', text: 'Follow up on Thursday', tone: 'info', person: 'Kofi Mensah' },
          ],
        },
      },
    ],
    faq: [
      { q: 'Who approves a purchase?', a: 'The people your rules name, step by step. Each sees it in their approvals queue.' },
      { q: 'Can we get our records out?', a: 'Yes. Export records to CSV at any time, or the whole workspace.' },
      { q: 'Does it replace our accounting system?', a: 'No. It covers budgets, spending, orders and invoices to customers; your books stay where they are.' },
    ],
  },
};

/** What happens, in order, when someone asks the brain a question. */
export const askFlow = [
  { icon: 'chat_bubble', title: 'You ask', text: 'In plain words, from anywhere in the workspace.' },
  { icon: 'shield_person', title: 'Your access is checked', text: 'Each source is asked through its own permission check, as you.' },
  { icon: 'hub', title: 'Context is gathered', text: 'Pages and people by meaning; memory, projects, tasks and meeting notes by word. Ten items at most.' },
  { icon: 'neurology', title: 'A model you approved answers', text: 'From a provider your workspace allows, or your own servers.' },
  { icon: 'quick_reference_all', title: 'Sources come with it', text: 'Every item it used is linked, so you can check.' },
  { icon: 'receipt_long', title: 'It’s counted', text: 'Tokens and cost are metered; skill runs go in the audit log.' },
];

export const approvalFlow = [
  { icon: 'smart_toy', title: 'An agent prepares', text: 'It reads and drafts with the rights of the person who started it.' },
  { icon: 'inbox', title: 'It waits for you', text: 'A change becomes a proposal in the approver’s inbox.' },
  { icon: 'how_to_reg', title: 'You decide', text: 'Approve or decline. A declined proposal changes nothing.' },
  { icon: 'manage_search', title: 'It’s on record', text: 'Who asked, what changed and who approved, in the audit log.' },
];

/** One task, and everything it is linked to: the shared model, drawn. */
export const linkedTask: Mock = {
  kicker: 'Task · Autumn launch',
  title: 'Write the pricing page',
  rows: [
    { icon: 'menu_book', text: 'From the page: Autumn launch plan', tone: 'primary' },
    { icon: 'badge', text: 'Owner: Amara Okafor, Design', tone: 'primary', person: 'Amara Okafor' },
    { icon: 'flag', text: 'Goal: Launch on 14 October', tone: 'primary' },
    { icon: 'mic', text: 'Decided in: Launch kickoff', tone: 'primary' },
    { icon: 'handshake', text: 'For: Harbour Foods pilot', tone: 'primary' },
  ],
};

export const securityTopics: { title: string; text: string; points: Feature[] }[] = [
  {
    title: 'Your workspace is yours alone',
    text: 'Every company gets its own address, its own sign-in and its own fenced-off data.',
    points: [
      { icon: 'shield_lock', title: 'Isolation in the database', text: 'Row-level security in the database keeps every workspace’s rows apart, whatever the application asks for.' },
      { icon: 'domain', title: 'An address of your own', text: 'Each workspace lives on its own address. A session for one never works on another.' },
      { icon: 'download', title: 'Export, then delete', text: 'An owner can export the whole workspace, and delete it completely when you leave.' },
    ],
  },
  {
    title: 'Sign-in and access',
    text: 'Decide who gets in, how, and what they may do once inside.',
    points: [
      { icon: 'key', title: 'Two-step verification and SSO', text: 'Require a second step, or sign people in with your identity provider, with automatic provisioning.' },
      { icon: 'admin_panel_settings', title: 'Custom roles, no climbing', text: 'Build roles from fine-grained rights. Nobody can grant more than they hold.' },
      { icon: 'timer', title: 'Temporary access', text: 'Give access that ends by itself, and let people ask for access with a reason.' },
      { icon: 'lan', title: 'Session limits and IP allow lists', text: 'Cap how long a session lasts and where people may sign in from.' },
    ],
  },
  {
    title: 'An AI with guardrails',
    text: 'The brain is only as trustworthy as what it may read and do.',
    points: [
      { icon: 'visibility_lock', title: 'Your access, nothing more', text: 'Every source is checked against the asker’s access before the model sees it.' },
      { icon: 'rule', title: 'Read and draft only', text: 'Agents and skills read and draft. Changes wait for a person’s approval.' },
      { icon: 'hub', title: 'Providers you choose', text: 'Limit the workspace to approved providers, or models on your own servers.' },
      { icon: 'manage_search', title: 'Runs on record', text: 'Each skill run is audited, without storing the question or the answer.' },
    ],
  },
  {
    title: 'Support only with your say-so',
    text: 'Our staff work outside your workspace unless you open the door.',
    points: [
      { icon: 'support_agent', title: 'You grant it', text: 'An owner or admin lets support in, to chosen areas, for a set time.' },
      { icon: 'visibility', title: 'Read-only', text: 'A support session can look. It cannot change your data.' },
      { icon: 'list_alt', title: 'Every page listed', text: 'You see each page they opened.' },
    ],
  },
  {
    title: 'Retention you control',
    text: 'Keep what you need, for as long as you need it, and no longer.',
    points: [
      { icon: 'auto_delete', title: 'A policy per workspace', text: 'Set how long records are kept in your workspace.' },
      { icon: 'mic_off', title: 'Transcripts for 90 days', text: 'Meeting transcripts and their summaries are deleted after 90 days, or at once if someone withdraws.' },
      { icon: 'history_edu', title: 'An audit log that stays', text: 'The audit log is never trimmed.' },
    ],
  },
];
