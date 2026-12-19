'use client';

import { TaskExtrasPanel } from '@/components/planning/task-extras-panel';
import { EffortPanel } from '@/components/planning/effort-panel';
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
import { useSearch } from '@/lib/search';
import {
  addBlocker,
  addTaskComment,
  canEdit,
  confirmFinish,
  createTask,
  deleteTask,
  removeBlocker,
  taskDependencies,
  type Dependencies,
  type Milestone,
  PRIORITIES,
  taskComments,
  taskEvents,
  updateTask,
  firstOfKind,
  type StatusDef,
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
  milestones,
  statuses,
  onClose,
  onChanged,
}: {
  statuses: StatusDef[];
  task: WorkTask | null;
  subtasks: WorkTask[];
  members: Member[];
  milestones: Milestone[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const [comment, setComment] = useState('');
  const [subtask, setSubtask] = useState('');
  const [deps, setDeps] = useState<Dependencies>({ blockedBy: [], blocks: [] });
  const [blockerQuery, setBlockerQuery] = useState('');
  const found = useSearch(blockerQuery, { types: ['task'], limit: 6 });
  const id = task?.id;

  useEffect(() => {
    setTitle(task?.title ?? '');
    setDescription(task?.description ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!id) return;
    let live = true;
    void Promise.all([taskComments(id), taskEvents(id), taskDependencies(id)])
      .then(([c, e, d]) => {
        if (live) {
          setComments(c);
          setEvents(e);
          setDeps(d);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, task?.status, task?.assigneeId, task?.priority, task?.blockedByCount, task?.milestoneId]);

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
                  <Select value={task.status} disabled={!editable} onValueChange={(v) => confirmFinish(task, statuses.find((x) => x.key === v)?.kind ?? 'unstarted') && void save({ status: v })}>
                    <SelectTrigger aria-label="Status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {statuses.map((s) => (
                        <SelectItem key={s.key} value={s.key}>
                          {s.name}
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
                  Milestone
                  <Select
                    value={task.milestoneId ?? NONE}
                    disabled={!editable}
                    onValueChange={(v) => void save(v === NONE ? { clearMilestone: true } : { milestoneId: v })}
                  >
                    <SelectTrigger aria-label="Milestone">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>No milestone</SelectItem>
                      {milestones.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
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

              <section aria-label="Dependencies">
                <h3 className="mb-1 text-xs font-semibold text-foreground">Blocked by</h3>
                {deps.blockedBy.length === 0 && <p className="text-xs text-muted-foreground">Not waiting on anything.</p>}
                <ul>
                  {deps.blockedBy.map((d) => (
                    <li key={d.taskId} className="flex items-center gap-2 py-0.5 text-sm">
                      <Icon name="block" size={14} className="text-muted-foreground" />
                      {d.visible ? (
                        <span className="min-w-0 flex-1 truncate text-foreground">
                          {d.key} {d.title}
                          <span className="ml-1 text-xs text-muted-foreground">
                            ({d.finished ? 'finished' : 'not finished'}
                            {d.projectName !== task.projectName ? `, ${d.projectName}` : ''})
                          </span>
                        </span>
                      ) : (
                        <span className="min-w-0 flex-1 text-muted-foreground">A task you can&apos;t see</span>
                      )}
                      {editable && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove blocker ${d.visible ? d.key : ''}`.trim()}
                          onClick={() => void removeBlocker(task.id, d.taskId).then(onChanged).catch((e) => toast(errorMessage(e)))}
                        >
                          <Icon name="close" size={16} />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
                {editable && (
                  <div className="mt-1">
                    <Input
                      aria-label="Add a blocker"
                      placeholder="Add a blocker: search tasks"
                      value={blockerQuery}
                      onChange={(e) => setBlockerQuery(e.target.value)}
                    />
                    {found.results.filter((r) => r.id !== task.id && !deps.blockedBy.some((d) => d.taskId === r.id)).length > 0 && (
                      <ul aria-label="Matching tasks" className="mt-1 rounded-md border border-border">
                        {found.results
                          .filter((r) => r.id !== task.id && !deps.blockedBy.some((d) => d.taskId === r.id))
                          .map((r) => (
                            <li key={r.id}>
                              <button
                                type="button"
                                className="w-full px-2 py-1 text-left text-sm hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() =>
                                  void addBlocker(task.id, r.id)
                                    .then(() => {
                                      setBlockerQuery('');
                                      onChanged();
                                    })
                                    .catch((e) => toast(errorMessage(e)))
                                }
                              >
                                {r.title}
                                {r.subtitle && <span className="ml-1 text-xs text-muted-foreground">{r.subtitle}</span>}
                              </button>
                            </li>
                          ))}
                      </ul>
                    )}
                  </div>
                )}
                {deps.blocks.length > 0 && (
                  <>
                    <h3 className="mb-1 mt-3 text-xs font-semibold text-foreground">Blocks</h3>
                    <ul>
                      {deps.blocks.map((d) => (
                        <li key={d.taskId} className="py-0.5 text-sm text-foreground">
                          {d.visible ? `${d.key} ${d.title}` : <span className="text-muted-foreground">A task you can&apos;t see</span>}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>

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
                        checked={s.statusKind === 'completed'}
                        disabled={!canEdit(s.access)}
                        onChange={(e) => {
                          const to = firstOfKind(statuses, e.target.checked ? 'completed' : 'unstarted') ?? firstOfKind(statuses, 'backlog');
                          if (to) void updateTask(s.id, { status: to.key }).then(onChanged);
                        }}
                      />
                      <span className={s.statusKind === 'completed' ? 'text-muted-foreground line-through' : 'text-foreground'}>{s.title}</span>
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

              <EffortPanel taskId={task.id} editable={editable} />
              <TaskExtrasPanel taskId={task.id} editable={editable} />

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
