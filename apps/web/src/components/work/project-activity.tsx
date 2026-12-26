'use client';

import { useRef, useState } from 'react';
import { Avatar, AvatarFallback, Badge, Button, Icon, Segmented, toast } from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { timeAgo } from '@/components/notifications/notification-bell';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { HEALTH_LABEL, postReport, type Health } from '@/lib/portfolios';
import { useRealtimeEvent } from '@/lib/realtime';
import { useData } from '@/lib/use-data';
import { canEdit, commentOnProject, deleteProjectComment, priorityOf, projectActivity, type Project, type ProjectActivityEntry } from '@/lib/work';
import { PROJECT_STATUS } from './project-details';
import { HEALTH_TONE } from './project-health';
import { useProject } from './project-shell';
import { TaskEditor, type TaskEditorHandle } from './task-editor';
import { useWorkPeople } from './task-pickers';

const HEALTHS: { value: Health; label: string }[] = [
  { value: 'on_track', label: HEALTH_LABEL.on_track },
  { value: 'at_risk', label: HEALTH_LABEL.at_risk },
  { value: 'off_track', label: HEALTH_LABEL.off_track },
];

/** One field change, in words: "status from Planned to Active". */
function changeText(c: { field?: unknown; from?: unknown; to?: unknown }): string {
  const field = String(c.field ?? '');
  const pretty = (v: unknown) => {
    const s = String(v ?? '');
    if (field === 'status') return PROJECT_STATUS[s as Project['status']] ?? s;
    if (field === 'priority') return priorityOf(Number(s)).label;
    if (field.endsWith('date') && s) return shortDate(s);
    return s;
  };
  if (field === 'description') return 'updated the description';
  if (field === 'summary') return 'updated the summary';
  const from = pretty(c.from);
  const to = pretty(c.to);
  if (!to) return `cleared the ${field}`;
  return from ? `changed the ${field} from ${from} to ${to}` : `set the ${field} to ${to}`;
}

/** What an activity entry says, after the person's name. */
export function describe(e: ProjectActivityEntry): string {
  const name = String(e.details?.name ?? '');
  switch (e.action) {
    case 'work.project_created':
      return 'created the project';
    case 'work.project_updated': {
      const changes = Array.isArray(e.details?.changes) ? (e.details.changes as Record<string, unknown>[]) : [];
      return changes.length ? changes.map(changeText).join(', ') : 'updated the project';
    }
    case 'work.project_archived':
      return 'archived the project';
    case 'work.project_restored':
      return 'restored the project';
    case 'work.project_member_added':
      return `added ${name} as a member`;
    case 'work.project_member_removed':
      return `removed ${name} from the members`;
    case 'work.milestone_added':
      return `added the milestone ${name}`;
    case 'work.milestone_reached':
      return `reached the milestone ${name}`;
    case 'work.milestone_removed':
      return `removed the milestone ${name}`;
    case 'risk.created':
      return `logged the risk ${String(e.details?.title ?? '')}`;
    case 'risk.updated':
      return `edited the risk ${String(e.details?.title ?? '')}`;
    case 'risk.deleted':
      return `deleted the risk ${String(e.details?.title ?? '')}`;
    default:
      return e.kind === 'update' ? 'posted an update' : e.kind === 'comment' ? 'commented' : 'changed the project';
  }
}

/** Write a comment, or a project update with its health (Linear's composer at the top of Activity). */
export function ActivityComposer({ project, onPosted, startAs = 'comment' }: { project: Project; onPosted: () => void; startAs?: 'comment' | 'update' }) {
  const { people } = useWorkPeople();
  const editor = useRef<TaskEditorHandle>(null);
  const [mode, setMode] = useState<'comment' | 'update'>(startAs);
  const [health, setHealth] = useState<Health>(project.health?.health ?? 'on_track');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const canUpdate = canEdit(project.access) && !project.archived;

  async function post() {
    const body = (editor.current?.markdown() ?? text).trim();
    if (!body) return;
    setBusy(true);
    try {
      if (mode === 'update') await postReport(project.id, health, body);
      else await commentOnProject(project.id, body);
      editor.current?.clear();
      setText('');
      onPosted();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-lg border border-border bg-card p-3">
      {canUpdate && (
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Post as" value={mode} options={[{ value: 'comment', label: 'Comment' }, { value: 'update', label: 'Update' }]} onChange={setMode} className="w-fit" />
          {mode === 'update' && <Segmented label="Health" value={health} options={HEALTHS} onChange={setHealth} className="w-fit" />}
        </div>
      )}
      <TaskEditor
        ref={editor}
        label={mode === 'update' ? 'Project update' : 'Comment'}
        placeholder={mode === 'update' ? 'What happened since the last update, and what comes next…' : 'Leave a comment…'}
        people={people}
        size="compact"
        onChange={setText}
        onSubmit={() => void post()}
        actions={
          <Button size="sm" onClick={() => void post()} disabled={busy || !text.trim()}>
            {mode === 'update' ? 'Post update' : 'Post comment'}
          </Button>
        }
      />
    </div>
  );
}

function Entry({ e, projectId, onChanged, names }: { e: ProjectActivityEntry; projectId: string; onChanged: () => void; names: Record<string, string> }) {
  async function remove() {
    if (!window.confirm('Delete this comment?')) return;
    try {
      await deleteProjectComment(projectId, e.id);
      onChanged();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  if (e.kind === 'event') {
    return (
      <li className="flex items-start gap-2 py-1.5 text-sm text-muted-foreground">
        <Icon name="radio_button_checked" size={14} className="mt-0.5 text-faint-foreground" />
        <p className="min-w-0 flex-1">
          <span className="font-medium text-body">{e.actorName}</span> {describe(e)} · <time dateTime={e.at}>{timeAgo(e.at)}</time>
        </p>
      </li>
    );
  }
  return (
    <li className="rounded-lg border border-border bg-card p-3">
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Avatar size="sm"><AvatarFallback name={e.actorName} /></Avatar>
        <span className="font-medium text-foreground">{e.actorName}</span>
        {e.kind === 'update' ? 'posted an update' : 'commented'}
        {e.health && <Badge variant={HEALTH_TONE[e.health]} dot>{HEALTH_LABEL[e.health]}</Badge>}
        <time dateTime={e.at}>{timeAgo(e.at)}</time>
        {e.kind === 'comment' && e.mine && (
          <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Delete comment" onClick={() => void remove()}>
            <Icon name="delete" size={16} />
          </Button>
        )}
      </p>
      <FormattedText text={e.body} names={names} className="mt-2 max-w-prose" />
    </li>
  );
}

const monthOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

/** The project's history, newest first, grouped by month. */
export function ActivityFeed({ entries, projectId, onChanged, limit }: { entries: ProjectActivityEntry[]; projectId: string; onChanged: () => void; limit?: number }) {
  const { names } = useWorkPeople();
  const shown = limit ? entries.slice(0, limit) : entries;
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">Nothing has happened yet.</p>;
  if (limit) {
    return <ul className="space-y-2">{shown.map((e) => <Entry key={e.id} e={e} projectId={projectId} onChanged={onChanged} names={names} />)}</ul>;
  }
  const months: [string, ProjectActivityEntry[]][] = [];
  for (const e of shown) {
    const m = monthOf(e.at);
    const last = months[months.length - 1];
    if (last && last[0] === m) last[1].push(e);
    else months.push([m, [e]]);
  }
  return (
    <div className="space-y-6">
      {months.map(([m, list]) => (
        <section key={m} aria-label={m} className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{m}</h3>
          <ul className="space-y-2">{list.map((e) => <Entry key={e.id} e={e} projectId={projectId} onChanged={onChanged} names={names} />)}</ul>
        </section>
      ))}
    </div>
  );
}

/** A project's Activity tab: a comment or update box, then everything that happened. */
export function ProjectActivityTab() {
  const { project, reload: reloadProject } = useProject();
  const activity = useData(`project-activity-${project.id}`, () => projectActivity(project.id), [] as ProjectActivityEntry[]);
  useRealtimeEvent((e) => {
    if (e.type === 'work.project_changed' && e.payload.projectId === project.id) void activity.reload();
  });
  const entries = Array.isArray(activity.data) ? activity.data : [];
  const canComment = project.access !== 'viewer' && !project.archived;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {canComment && <ActivityComposer project={project} onPosted={() => { void activity.reload(); reloadProject(); }} />}
      {activity.error && <p role="alert" className="text-sm text-destructive">{activity.error}</p>}
      <ActivityFeed entries={entries} projectId={project.id} onChanged={() => void activity.reload()} />
    </div>
  );
}
