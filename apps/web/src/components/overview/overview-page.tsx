'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Badge, Card, CardDescription, CardHeader, CardTitle, cn, EmptyState, Icon, MetricCard, type MetricCardProps } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { MailCard } from '@/components/mail/mail-card';
import { timeAgo } from '@/components/notifications/notification-bell';
import { useCreate } from '@/components/shell/create';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { useQueueCounts } from '@/components/shell/use-queue-counts';
import { shortDate } from '@/lib/dates';
import { getBriefings } from '@/lib/insights-ai';
import { useRealtimeEvent } from '@/lib/realtime';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { dueLabel, isOverdue, KIND_INFO, statusColor, listProjects, myTasks, PRIORITIES, recentActivity, taskHref, type Activity, type WorkTask } from '@/lib/work';

const MAX_TASKS = 8;
const DAY = 86_400_000;
const row = 'flex min-h-11 items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring';

/** Tasks due from today through the next six days. */
export function dueThisWeek(tasks: WorkTask[], today = new Date()): number {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return tasks.filter((t) => {
    if (!t.dueDate) return false;
    const due = new Date(`${t.dueDate}T00:00:00`).getTime();
    return due >= start && due < start + 7 * DAY;
  }).length;
}

/** "in_review" as "In review"; a status someone named themselves is left as they wrote it. */
const statusName = (key: string) => {
  const words = key.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** "moved to In review": what a change did, after the person's name. */
export function changeText(a: Activity): string {
  switch (a.field) {
    case 'created':
      return 'added';
    case 'status':
      return a.newValue ? `moved to ${statusName(a.newValue)}:` : 'changed the status of';
    case 'assignee':
      return a.newValue ? `gave ${a.newValue}` : 'unassigned';
    case 'due date':
      return a.newValue ? `set ${shortDate(a.newValue)} as the due date of` : 'removed the due date of';
    case 'priority':
      return 'changed the priority of';
    default:
      return 'updated';
  }
}

function Figure({ href, ...card }: MetricCardProps & { href: string }) {
  return (
    <Link href={href} className="block rounded-lg focus-visible:ring-2 focus-visible:ring-ring">
      <MetricCard {...card} className="h-full transition-colors hover:bg-secondary/40" />
    </Link>
  );
}

const More = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="shrink-0 text-sm font-medium text-primary hover:underline">{children}</Link>
);

function MyWork({ tasks, error }: { tasks: WorkTask[] | null; error: string | null }) {
  const create = useCreate();
  const shown = [...(tasks ?? [])].sort((a, b) => b.priority - a.priority || (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9')).slice(0, MAX_TASKS);
  return (
    <Card className="lg:col-span-2">
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>My work</CardTitle>
          <CardDescription>Tasks assigned to you, by priority.</CardDescription>
        </div>
        {shown.length > 0 && <More href="/work/my-tasks">{tasks!.length > shown.length ? `See all ${tasks!.length}` : 'My tasks'}</More>}
      </CardHeader>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!tasks && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {tasks && shown.length === 0 && <EmptyState icon="task_alt" title="Nothing is assigned to you" description="Tasks given to you in any project appear here." className="py-8" cta={{ label: 'New task', onClick: create.task }} />}
      <div className="space-y-4">
        {PRIORITIES.map((p) => {
          const group = shown.filter((t) => t.priority === p.key);
          if (group.length === 0) return null;
          return (
            <section key={p.key} aria-label={`${p.label}, ${group.length}`}>
              <p className="flex items-center gap-2 px-2 pb-1 text-xs font-medium text-muted-foreground"><Icon name={p.icon} size={14} className={p.className} /> {p.label}</p>
              <ul>
                {group.map((t) => (
                  <li key={t.id}>
                    <Link href={taskHref(t.key)} className={row}>
                      <Icon name={KIND_INFO[t.statusKind].icon} size={16} label={`Status: ${t.statusName}`} className={statusColor(t.statusKind, t.statusName)} />
                      <span className="min-w-0 flex-1 truncate text-foreground">{t.title}</span>
                      <span className="hidden max-w-40 truncate text-xs text-muted-foreground sm:inline">{t.projectName}</span>
                      <span className={cn('shrink-0 text-right text-xs sm:w-28', isOverdue(t.dueDate, t.statusKind) ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{dueLabel(t.dueDate, t.statusKind)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Card>
  );
}

/** The latest briefing the AI wrote for this person. Without one, the plain list of changes stands on its own. */
function BriefingCard() {
  const briefings = useData('briefings', () => getBriefings(), []);
  const latest = (Array.isArray(briefings.data) ? briefings.data : []).find((b) => b.ai);
  if (!latest) return null;
  return (
    <Card className="lg:col-span-3">
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2">Company AI briefing <Badge variant="info">AI</Badge></CardTitle>
          <CardDescription>Written {timeAgo(latest.createdAt)}. Numbers like [F1] point to the figures below.</CardDescription>
        </div>
        <More href="/insights/briefings">All briefings</More>
      </CardHeader>
      <FormattedText text={latest.body} className="max-w-prose" />
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground">The figures behind it</summary>
        <p className="mt-2 whitespace-pre-wrap text-xs text-muted-foreground">{latest.facts}</p>
      </details>
    </Card>
  );
}

function WhatChanged() {
  const activity = useData('work-activity', () => recentActivity(), []);
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed') void activity.reload();
  });
  const items = Array.isArray(activity.data) ? activity.data : [];
  return (
    <Card className="lg:col-span-3">
      <CardHeader>
        <CardTitle>What changed</CardTitle>
        <CardDescription>The latest in projects you can open.</CardDescription>
      </CardHeader>
      {activity.error && <p role="alert" className="text-sm text-destructive">{activity.error}</p>}
      {activity.data && items.length === 0 && <EmptyState icon="history" title="Nothing in the last two weeks" description="Changes to tasks in your projects appear here." className="py-8" />}
      {items.length > 0 && (
        <ul>
          {items.map((a) => (
            <li key={a.id}>
              <Link href={taskHref(a.taskKey)} className={row}>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  <span className="text-foreground">{a.actorName}</span> {changeText(a)} <span className="text-foreground">{a.taskTitle}</span>
                </span>
                <span className="hidden max-w-40 truncate text-xs text-muted-foreground sm:inline">{a.projectName}</span>
                <span className="shrink-0 text-right text-xs text-muted-foreground sm:w-28">{timeAgo(a.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** Overview: your work, your mail, and what changed around you. Every figure opens the list behind it. */
export function OverviewPage() {
  const me = useMe();
  const tasks = useData('work-my-tasks', () => myTasks(), []);
  const projects = useData('work-projects', () => listProjects(), []);
  const counts = useQueueCounts(true, usePathname() ?? '/');
  useRealtimeEvent((e) => {
    if (e.type === 'work.task_changed') void tasks.reload();
    if (e.type === 'work.project_changed') void projects.reload();
  });
  const mine = Array.isArray(tasks.data) ? tasks.data : null;
  const active = Array.isArray(projects.data) ? projects.data.filter((p) => p.status === 'active').length : null;
  const overdue = mine?.filter((t) => isOverdue(t.dueDate, t.statusKind)).length;
  const figure = (n: number | null | undefined) => n ?? '–';

  return (
    <PageContainer>
      <PageHeader title="Overview" description={`Welcome back, ${me.user.name.split(' ')[0]}.`} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Figure href="/work/projects" label="Active projects" value={figure(active)} icon="deployed_code" />
        <Figure href="/work/my-tasks" label="Due in 7 days" value={figure(mine && dueThisWeek(mine))} icon="task_alt" tone="info" sub="Your tasks" />
        <Figure href="/work/my-tasks" label="Overdue" value={figure(overdue)} icon="schedule" tone={overdue ? 'danger' : 'success'} sub="Your tasks" />
        <Figure href="/work/reviews" label="Waiting for you" value={figure(counts?.reviews)} icon="approval" tone="warning" sub="To review or approve" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[repeat(3,minmax(0,1fr))]">
        <MyWork tasks={mine} error={tasks.error} />
        <MailCard />
        <BriefingCard />
        <WhatChanged />
      </div>
    </PageContainer>
  );
}
