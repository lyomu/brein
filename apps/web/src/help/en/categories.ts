import type { Category } from '../types';

/** The nine areas of the help centre, in the order the front page shows them. Icons match the app's menu. */
export const categories: Category[] = [
  { id: 'getting-started', title: 'Getting started', summary: 'Create your workspace, invite your team and find your way around.', icon: 'space_dashboard' },
  { id: 'work', title: 'Work', summary: 'Projects, tasks, boards, timelines and sprints.', icon: 'task_alt' },
  { id: 'knowledge', title: 'Knowledge', summary: 'Wiki pages, sharing, suggested edits and decisions.', icon: 'description' },
  { id: 'communication-and-mail', title: 'Communication and mail', summary: 'Channels, direct messages, mailboxes and shared inboxes.', icon: 'forum' },
  { id: 'calendar', title: 'Calendar', summary: 'Events, finding a time, rooms and meeting notes.', icon: 'calendar_month' },
  { id: 'company-ai', title: 'Company AI', summary: 'Asking questions, checking sources, Studio and agents.', icon: 'auto_awesome' },
  { id: 'operations', title: 'Operations', summary: 'Requests, workflows, clients, quotes, invoices, leave and expenses.', icon: 'lan' },
  { id: 'fix-a-problem', title: 'Fix a problem', summary: 'Signing in, missing email, a mailbox that stopped, a page you can’t see.', icon: 'build' },
  { id: 'administration', title: 'Administration', summary: 'Roles, sign-in security, AI usage, billing and exporting your data.', icon: 'admin_panel_settings' },
];
