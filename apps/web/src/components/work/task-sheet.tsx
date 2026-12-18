'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage, type Member } from '@/lib/api';
import {
  addTaskComment,
  canEdit,
  createTask,
  deleteTask,
  PRIORITIES,
  STATUSES,
  taskComments,
  taskEvents,
  updateTask,
  type StatusKey,
  type TaskComment,
  type TaskEvent,
  type WorkTask,
} from '@/lib/work';

const NONE = '__none';

/** One task, in a side sheet: its fields, subtasks, comments and history. Changes save as they're made. */
export function TaskSheet({
  task,
  subtasks,
  members,
  onClose,
  onChanged,
}: {
  task: WorkTask | null;
  subtasks: WorkTask[];
  members: Member[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [comment, setComment] = useState('');
  const [subtask, setSubtask] = useState('');
  const id = task?.id;

  useEffect(() => {
    setTitle(task?.title ?? '');
    setDescription(task?.description ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!id) return;
    let live = true;
    void Promise.all([taskComments(id), taskEvents(id)])
      .then(([c, e]) => {
        if (live) {
          setComments(c);
          setEvents(e);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, task?.status, task?.assigneeId, task?.priority]);

  const editable = task ? canEdit(task.access) : false;
  const commentable = task ? task.access !== 'viewer' : false;

  async function save(patch: Record<string, unknown>) {
    if (!task) return;
    try {
      await updateTask(task.id, patch);
      onChanged();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  async function postComment(e: React.FormEvent) {
    e.preventDefault();
    if (!task || !comment.trim()) return;
    try {
      const c = await addTaskComment(task.id, comment);
      setComments((all) => [...all, c]);
      setComment('');
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  async function addSubtask(e: React.FormEvent) {
    e.preventDefault();
    if (!task || !subtask.trim()) return;
    try {
      await createTask(task.projectId, { title: subtask, parentId: task.id });
      setSubtask('');
      onChanged();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  async function remove() {
    if (!task || !window.confirm('Delete this task and its subtasks?')) return;
    try {
      await deleteTask(task.id);
      onClose();
      onChanged();
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  return (
    <Sheet open={task !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-lg">
        {task && (
          <>
            <SheetHeader>
              <SheetTitle>{task.key}</SheetTitle>
              <SheetDescription>{task.projectName}</SheetDescription>
            </SheetHeader>
            <SheetBody className="space-y-4 pb-6">
              <Input
                aria-label="Title"
                value={title}
                disabled={!editable}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => title.trim() && title !== task.title && void save({ title })}
              />
              <Textarea
                aria-label="Description"
                rows={4}
                placeholder="Add a description"
                value={description}
                disabled={!editable}
                onChange={(e) => setDescription(e.target.value)}
                onBlur={() => description !== task.description && void save({ description })}
              />

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 text-xs text-muted-foreground">
                  Status
                  <Select value={task.status} disabled={!editable} onValueChange={(v) => void save({ status: v })}>
                    <SelectTrigger aria-label="Status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUSES.map((s) => (
                        <SelectItem key={s.key} value={s.key}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Priority
                  <Select value={String(task.priority)} disabled={!editable} onValueChange={(v) => void save({ priority: Number(v) })}>
                    <SelectTrigger aria-label="Priority">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRIORITIES.map((p) => (
                        <SelectItem key={p.key} value={String(p.key)}>
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Assignee
                  <Select
                    value={task.assigneeId ?? NONE}
                    disabled={!editable}
                    onValueChange={(v) => void save(v === NONE ? { clearAssignee: true } : { assigneeId: v })}
                  >
                    <SelectTrigger aria-label="Assignee">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>No assignee</SelectItem>
                      {members
                        .filter((m) => m.kind === 'member' && m.status === 'active')
                        .map((m) => (
                          <SelectItem key={m.membershipId} value={m.membershipId}>
                            {m.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">
                  Due date
                  <Input
                    type="date"
                    aria-label="Due date"
                    value={task.dueDate ?? ''}
                    disabled={!editable}
                    onChange={(e) => void save(e.target.value ? { dueDate: e.target.value } : { clearDueDate: true })}
                  />
                </label>
              </div>

              <section aria-label="Subtasks">
                <h3 className="mb-1 text-xs font-semibold text-foreground">
                  Subtasks {task.subtaskCount > 0 && `(${task.subtasksDone} of ${task.subtaskCount})`}
                </h3>
                <ul>
                  {subtasks.map((s) => (
                    <li key={s.id} className="flex items-center gap-2 py-1 text-sm">
                      <input
                        type="checkbox"
                        aria-label={`${s.key} ${s.title}`}
                        checked={s.status === 'done'}
                        disabled={!canEdit(s.access)}
                        onChange={(e) => void updateTask(s.id, { status: (e.target.checked ? 'done' : 'todo') satisfies StatusKey }).then(onChanged)}
                      />
                      <span className={s.status === 'done' ? 'text-muted-foreground line-through' : 'text-foreground'}>{s.title}</span>
                    </li>
                  ))}
                </ul>
                {editable && task.parentId === null && (
                  <form onSubmit={addSubtask} className="mt-1 flex gap-2">
                    <Input aria-label="Add a subtask" placeholder="Add a subtask" value={subtask} onChange={(e) => setSubtask(e.target.value)} />
                    <Button type="submit" size="sm" variant="secondary" disabled={!subtask.trim()}>
                      Add
                    </Button>
                  </form>
                )}
              </section>

              <section aria-label="Comments">
                <h3 className="mb-1 text-xs font-semibold text-foreground">Comments</h3>
                <ul className="space-y-2">
                  {comments.map((c) => (
                    <li key={c.id} className="rounded-md bg-secondary p-2 text-sm">
                      <span className="text-xs font-semibold text-foreground">{c.authorName}</span>
                      <p className="whitespace-pre-wrap text-body">{c.body}</p>
                    </li>
                  ))}
                </ul>
                {commentable && (
                  <form onSubmit={postComment} className="mt-2 flex gap-2">
                    <Input aria-label="Write a comment" placeholder="Write a comment" value={comment} onChange={(e) => setComment(e.target.value)} />
                    <Button type="submit" size="sm" disabled={!comment.trim()}>
                      Send
                    </Button>
                  </form>
                )}
              </section>

              <section aria-label="History">
                <h3 className="mb-1 text-xs font-semibold text-foreground">History</h3>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {events.map((e) => (
                    <li key={e.id}>
                      {e.actorName}{' '}
                      {e.field === 'created'
                        ? 'created this task'
                        : `changed ${e.field}${e.oldValue ? ` from ${e.oldValue}` : ''}${e.newValue ? ` to ${e.newValue}` : ''}`}
                    </li>
                  ))}
                </ul>
              </section>

              {editable && (
                <Button variant="ghost" size="sm" onClick={() => void remove()}>
                  <Icon name="delete" size={16} /> Delete task
                </Button>
              )}
            </SheetBody>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
