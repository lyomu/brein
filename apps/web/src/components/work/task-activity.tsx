'use client';

import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  cn,
  toast,
} from '@company-brain/design-system';

import { FormattedText } from '@/components/formatted-text';
import { timeAgo } from '@/components/notifications/notification-bell';
import { PersonAvatar } from '@/components/people/person-avatar';
import { errorMessage } from '@/lib/api';
import { recordFileUrl } from '@/lib/files';
import { addTaskComment, deleteTaskComment, editTaskComment, priorityOf, type TaskComment, type TaskEvent, type WorkTask } from '@/lib/work';
import { isBlank, pictureUrl, type MentionPerson } from '@/lib/work-editor';
import { TaskEditor, type TaskEditorHandle } from './task-editor';
import type { RecordFile } from '@/lib/files';

const FIELD_NAMES: Record<string, string> = {
  due_date: 'the due date', 'due date': 'the due date', 'start date': 'the start date', milestone: 'the milestone', assignee: 'the assignee',
  status: 'the status', title: 'the title', description: 'the description', labels: 'the labels', type: 'the type', sprint: 'the sprint',
};

function eventText(e: TaskEvent): string {
  if (e.field === 'created') return 'created the task';
  if (e.field === 'agent') return e.newValue ?? 'handed it to an agent';
  const what = FIELD_NAMES[e.field] ?? e.field.replace(/_/g, ' ');
  if (e.field === 'description') return `changed ${what}`;
  const show = (v: string | null) => (e.field === 'priority' && v !== null ? priorityOf(Number(v)).label : v);
  const from = show(e.oldValue);
  const to = show(e.newValue);
  if (!to) return `removed ${what}${from ? ` (${from})` : ''}`;
  return `changed ${what}${from ? ` from ${from}` : ''} to ${to}`;
}

const EVENT_ICONS: Record<string, string> = { created: 'add_circle', status: 'sync_alt', assignee: 'person', priority: 'signal_cellular_alt', agent: 'smart_toy', 'due date': 'event', title: 'edit' };

export interface TaskActivityHandle {
  focusComment: () => void;
}

type Feed = 'all' | 'comments' | 'history';

/** The task's activity: comments and history, together or apart, and the box to add a comment. */
export const TaskActivity = forwardRef<TaskActivityHandle, {
  task: WorkTask;
  meId: string;
  comments: TaskComment[];
  events: TaskEvent[];
  people: MentionPerson[];
  names: Record<string, string>;
  onChanged: () => Promise<void>;
  upload: (files: File[]) => Promise<RecordFile[]>;
}>(function TaskActivity({ task, meId, comments, events, people, names, onChanged, upload }, ref) {
  const [feed, setFeed] = useState<Feed>('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [empty, setEmpty] = useState(true);
  const composer = useRef<TaskEditorHandle>(null);
  const editor = useRef<TaskEditorHandle>(null);
  const commentable = task.access !== 'viewer';
  const editable = task.access === 'editor' || task.access === 'owner';
  useImperativeHandle(ref, () => ({ focusComment: () => composer.current?.focus() }));

  const items: ({ at: string; c: TaskComment } | { at: string; e: TaskEvent })[] =
    feed === 'comments' ? comments.map((c) => ({ at: c.createdAt, c }))
      : feed === 'history' ? events.map((e) => ({ at: e.createdAt, e }))
        : [...comments.map((c) => ({ at: c.createdAt, c })), ...events.map((e) => ({ at: e.createdAt, e }))].sort((a, b) => a.at.localeCompare(b.at));

  async function picture(file: File) {
    const [made] = await upload([file]);
    if (!made) throw new Error(`${file.name} did not upload.`);
    return pictureUrl(made.id);
  }

  async function send() {
    const body = composer.current?.markdown() ?? '';
    if (isBlank(body) || sending) return;
    setSending(true);
    try {
      await addTaskComment(task.id, body.trim());
      composer.current?.clear();
      setEmpty(true);
      await onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  async function saveEdit(c: TaskComment) {
    const body = editor.current?.markdown() ?? '';
    if (isBlank(body)) return;
    try {
      await editTaskComment(c.id, body.trim());
      setEditing(null);
      await onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function remove(c: TaskComment) {
    if (!window.confirm('Delete this comment? It can’t be brought back.')) return;
    try {
      await deleteTaskComment(c.id);
      await onChanged();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function attach(files: File[]) {
    const made = await upload(files);
    if (made.length === 0) return;
    const links = made.map((f) => `[${f.name.replace(/[[\]]/g, '')}](${recordFileUrl(f.id)})`).join('  \n');
    const now = composer.current?.markdown() ?? '';
    composer.current?.setMarkdown(`${now.trim()}${now.trim() ? '\n\n' : ''}${links}`);
    setEmpty(false);
  }

  return (
    <section aria-label="Activity" className="space-y-5 border-t border-border pt-8">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">Activity</h2>
        <div role="group" aria-label="Show" className="flex items-center gap-3 text-xs">
          {([{ value: 'all', label: 'All' }, { value: 'comments', label: `Comments${comments.length ? ` ${comments.length}` : ''}` }, { value: 'history', label: 'History' }] as const).map((o) => (
            <button key={o.value} type="button" aria-pressed={feed === o.value} onClick={() => setFeed(o.value)}
              className={cn('rounded-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring', feed === o.value ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-body')}>
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-border">
        {items.map((item) =>
          'c' in item ? (
            <li key={`c-${item.c.id}`} className="relative flex gap-3">
              <span className="relative z-10 rounded-full ring-4 ring-background"><PersonAvatar membershipId={item.c.authorId} name={item.c.authorName} size="sm" /></span>
              <div className="min-w-0 flex-1 rounded-lg bg-secondary/50 px-3 py-2">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium text-foreground">{item.c.authorName}</span>
                  <span className="text-xs text-muted-foreground" title={new Date(item.c.createdAt).toLocaleString()}>{timeAgo(item.c.createdAt)}</span>
                  {item.c.editedAt && <span className="text-xs text-muted-foreground">(edited)</span>}
                  {(item.c.authorId === meId || task.access === 'owner') && editing !== item.c.id && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={`Comment actions, ${item.c.authorName} ${timeAgo(item.c.createdAt)}`}>
                          <Icon name="more_horiz" size={16} />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {item.c.authorId === meId && <DropdownMenuItem onSelect={() => setEditing(item.c.id)}><Icon name="edit" size={16} /> Edit</DropdownMenuItem>}
                        <DropdownMenuItem variant="danger" onSelect={() => void remove(item.c)}><Icon name="delete" size={16} /> Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
                {editing === item.c.id ? (
                  <TaskEditor
                    ref={editor}
                    initial={item.c.body}
                    label="Edit comment"
                    people={people}
                    size="compact"
                    autoFocus
                    className="mt-2"
                    onPicture={editable ? picture : undefined}
                    onSubmit={() => void saveEdit(item.c)}
                    onEscape={() => setEditing(null)}
                    actions={<>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                      <Button size="sm" onClick={() => void saveEdit(item.c)}>Save</Button>
                    </>}
                  />
                ) : (
                  <FormattedText text={item.c.body} names={names} className="mt-1" />
                )}
              </div>
            </li>
          ) : (
            <li key={`e-${item.e.id}`} className="relative flex items-center gap-3 pl-1.5 text-sm text-body">
              <span className="relative z-10 flex size-5 items-center justify-center rounded-full bg-background ring-4 ring-background">
                <Icon name={EVENT_ICONS[item.e.field] ?? 'history'} size={16} className="text-muted-foreground" />
              </span>
              <span className="min-w-0 pl-1.5">
                <span className="font-medium text-foreground">{item.e.actorName}</span> {eventText(item.e)}{' '}
                <span className="text-xs text-muted-foreground" title={new Date(item.e.createdAt).toLocaleString()}>{timeAgo(item.e.createdAt)}</span>
              </span>
            </li>
          ),
        )}
        {items.length === 0 && <li className="pl-10 text-sm text-muted-foreground">{feed === 'history' ? 'No changes yet.' : 'No comments yet.'}</li>}
      </ol>

      {commentable && (
        <div className="flex gap-3">
          <span className="pt-1"><PersonAvatar membershipId={meId} name={names[meId] ?? 'You'} size="sm" /></span>
          <TaskEditor
            ref={composer}
            label="Leave a comment"
            placeholder="Leave a comment… Type @ to mention someone."
            people={people}
            size="compact"
            className="min-w-0 flex-1"
            onPicture={editable ? picture : undefined}
            onAttach={editable ? (files) => void attach(files) : undefined}
            onChange={(md) => setEmpty(isBlank(md))}
            onSubmit={() => void send()}
            actions={
              <>
                <span className="hidden text-2xs text-muted-foreground sm:inline">⌘Enter to send</span>
                <Button size="sm" disabled={empty || sending} onClick={() => void send()}>{sending ? 'Sending…' : 'Comment'}</Button>
              </>
            }
          />
        </div>
      )}
    </section>
  );
});
