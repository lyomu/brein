/**
 * Sample tasks for the Step 0 shell. Made-up people and work; replaced by the
 * API in Phase 2. Statuses and priorities are configuration, not code
 * (blueprint §7.2), so they live here as data.
 */

export type StatusKey = 'backlog' | 'todo' | 'in_progress' | 'in_review' | 'done' | 'cancelled';

export const statuses: { key: StatusKey; label: string; icon: string; className: string }[] = [
  { key: 'in_review', label: 'In review', icon: 'clock_loader_80', className: 'text-success' },
  { key: 'in_progress', label: 'In progress', icon: 'clock_loader_40', className: 'text-warning' },
  { key: 'todo', label: 'To do', icon: 'radio_button_unchecked', className: 'text-muted-foreground' },
  { key: 'backlog', label: 'Backlog', icon: 'radio_button_unchecked', className: 'text-faint-foreground' },
  { key: 'done', label: 'Done', icon: 'check_circle', className: 'text-primary' },
  { key: 'cancelled', label: 'Cancelled', icon: 'cancel', className: 'text-faint-foreground' },
];

export const priorities: { key: number; label: string; icon: string; className: string }[] = [
  { key: 1, label: 'Urgent', icon: 'release_alert', className: 'text-destructive' },
  { key: 2, label: 'High', icon: 'signal_cellular_alt', className: 'text-body' },
  { key: 3, label: 'Medium', icon: 'signal_cellular_alt_2_bar', className: 'text-body' },
  { key: 4, label: 'Low', icon: 'signal_cellular_alt_1_bar', className: 'text-body' },
  { key: 0, label: 'No priority', icon: 'more_horiz', className: 'text-faint-foreground' },
];

export interface Task {
  id: string;
  title: string;
  status: StatusKey;
  priority: number;
  assignee: string | null;
  project: string;
  label: string;
  due: string;
}

export const tasks: Task[] = [
  { id: 'ENG-214', title: 'Resolve the tenant from the subdomain on every request', status: 'in_review', priority: 1, assignee: 'Amara Okafor', project: 'Foundation', label: 'Backend', due: 'Dec 18' },
  { id: 'ENG-219', title: 'Row-level security policies for the people tables', status: 'in_review', priority: 2, assignee: 'Tomás Herrera', project: 'Foundation', label: 'Security', due: 'Dec 19' },
  { id: 'ENG-221', title: 'Invite flow: send, accept and expire invitations', status: 'in_progress', priority: 2, assignee: 'Priya Raman', project: 'Foundation', label: 'Backend', due: 'Dec 20' },
  { id: 'ENG-223', title: 'Wire the app shell to the signed-in organisation', status: 'in_progress', priority: 3, assignee: 'Kofi Mensah', project: 'Foundation', label: 'Frontend', due: 'Dec 20' },
  { id: 'ENG-224', title: 'Audit log entries for role and permission changes', status: 'in_progress', priority: 2, assignee: 'Amara Okafor', project: 'Foundation', label: 'Security', due: 'Dec 21' },
  { id: 'ENG-226', title: 'Outbox worker: retry with backoff and dead-letter queue', status: 'in_progress', priority: 3, assignee: 'Mateo Rossi', project: 'Platform', label: 'Backend', due: 'Dec 22' },
  { id: 'ENG-228', title: 'Department and team pages in the people directory', status: 'todo', priority: 3, assignee: 'Zainab Yusuf', project: 'People', label: 'Frontend', due: 'Dec 23' },
  { id: 'ENG-230', title: 'Tenant-isolation tests for every repository', status: 'todo', priority: 1, assignee: 'Tomás Herrera', project: 'Foundation', label: 'Security', due: 'Dec 22' },
  { id: 'ENG-231', title: 'Empty states for directory search', status: 'todo', priority: 4, assignee: 'Elif Demir', project: 'People', label: 'Design', due: 'Dec 27' },
  { id: 'ENG-233', title: 'Platform admin: suspend an organisation', status: 'todo', priority: 3, assignee: null, project: 'Platform', label: 'Backend', due: 'Dec 28' },
  { id: 'ENG-235', title: 'MFA enrolment with authenticator apps', status: 'todo', priority: 2, assignee: 'Priya Raman', project: 'Foundation', label: 'Security', due: 'Dec 29' },
  { id: 'ENG-240', title: 'Wiki editor: slash commands and mentions', status: 'backlog', priority: 3, assignee: null, project: 'Knowledge', label: 'Frontend', due: 'Jan 9' },
  { id: 'ENG-241', title: 'Page version history and restore', status: 'backlog', priority: 4, assignee: 'Sipho Ndlovu', project: 'Knowledge', label: 'Backend', due: 'Jan 12' },
  { id: 'ENG-243', title: 'Cited answers from the AI assistant', status: 'backlog', priority: 2, assignee: 'Hana S.', project: 'AI', label: 'AI', due: 'Jan 14' },
  { id: 'ENG-245', title: 'Usage metering in the model gateway', status: 'backlog', priority: 0, assignee: null, project: 'AI', label: 'AI', due: 'Jan 16' },
  { id: 'ENG-201', title: 'Design tokens mapped onto shadcn', status: 'done', priority: 3, assignee: 'Elif Demir', project: 'Design system', label: 'Design', due: 'Dec 12' },
  { id: 'ENG-205', title: 'Accessibility checks in the component tests', status: 'done', priority: 2, assignee: 'Kofi Mensah', project: 'Design system', label: 'Frontend', due: 'Dec 13' },
  { id: 'ENG-209', title: 'Spike: collaborative editing libraries', status: 'cancelled', priority: 0, assignee: 'Mateo Rossi', project: 'Knowledge', label: 'Frontend', due: 'Dec 10' },
];
