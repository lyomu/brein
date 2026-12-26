'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Switch,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { getBacklog, setRepeat, type Backlog } from '@/lib/engineering';
import { addFile, MAX_FILE_BYTES } from '@/lib/files';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { useProjectStatuses } from '@/lib/work-statuses';
import {
  canEdit,
  createTask,
  KIND_INFO, statusColor,
  kindOf,
  listMilestones,
  listProjects,
  priorityOf,
  taskHref,
  updateTask,
  type Milestone,
  type TaskKind,
} from '@/lib/work';
import { isBlank, swapPictures } from '@/lib/work-editor';
import { TaskEditor, type TaskEditorHandle } from './task-editor';
import { assigneeOptions, kindOptions, parseAssignee, Picker, priorityOptions, statusOptions, useWorkPeople } from './task-pickers';

const chip = 'h-7 rounded-full border border-border px-2.5 text-xs font-medium text-body hover:bg-secondary';

/** A date in a small popover, as a chip. */
function DateChip({ label, icon, value, onChange }: { label: string; icon: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${label}: ${value ? shortDate(value) : 'none'}`} className={cn(chip, 'inline-flex items-center gap-1.5', value && 'text-foreground')}>
          <Icon name={icon} size={14} /> {value ? shortDate(value) : label}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 space-y-2 p-3">
        <Input type="date" aria-label={label} autoFocus value={value} onChange={(e) => onChange(e.target.value)} />
        {value && <Button size="sm" variant="ghost" onClick={() => { onChange(''); setOpen(false); }}>Clear</Button>}
      </PopoverContent>
    </Popover>
  );
}

const REPEATS: Record<string, string> = { daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };

/**
 * A new task, the way Linear and Jira make one: a title, a formatted description, and its
 * properties as chips. It starts where you are (project, column, parent) and is yours unless you
 * choose someone else or an AI agent. "Create more" keeps the dialog open for the next one.
 */
export function NewTaskDialog({ projectId: startIn, parent, status: startStatus, onClose, onCreated }: {
  projectId?: string;
  parent?: { id: string; key: string; title: string };
  status?: string;
  onClose: () => void;
  onCreated?: () => void;
}) {
  const me = useMe();
  const router = useRouter();
  const projects = useData('work-projects', () => listProjects(), []);
  const { people, agents } = useWorkPeople();
  const choices = (Array.isArray(projects.data) ? projects.data : []).filter((p) => canEdit(p.access) && !p.archived);
  const [picked, setPicked] = useState<string | null>(null);
  // The project it was opened in counts while the list loads; once loaded it must be one you can add to (the server checks too).
  const startOk = !!startIn && (projects.data === null || choices.some((p) => p.id === startIn));
  const projectId = parent ? startIn! : picked ?? (startOk ? startIn! : choices.length === 1 ? choices[0]!.id : '');
  const project = choices.find((p) => p.id === projectId);
  const { statuses } = useProjectStatuses(projectId);
  const milestones = useData(projectId ? `work-milestones-${projectId}` : null, () => listMilestones(projectId), [] as Milestone[]);
  const backlog = useData(projectId ? `backlog-${projectId}` : null, () => getBacklog(projectId).catch(() => null), null as Backlog | null);

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<TaskKind>('task');
  const [status, setStatus] = useState<string | null>(startStatus ?? null);
  const [priority, setPriority] = useState(0);
  const [assignee, setAssignee] = useState(`membership:${me.user.membershipId}`);
  const [labels, setLabels] = useState<string[]>([]);
  const [due, setDue] = useState('');
  const [start, setStart] = useState('');
  const [milestone, setMilestone] = useState('');
  const [sprint, setSprint] = useState('');
  const [repeat, setRepeatFreq] = useState('');
  const [extra, setExtra] = useState<Set<'start' | 'milestone' | 'sprint' | 'repeat'>>(new Set());
  const [files, setFiles] = useState<File[]>([]);
  const [more, setMore] = useState(false);
  const [wide, setWide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const editor = useRef<TaskEditorHandle>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  /** Pictures pasted before the task exists: shown from blob: addresses, uploaded once it does. */
  const pending = useRef(new Map<string, File>());

  const statusKey = status ?? statuses.find((s) => s.kind === 'unstarted')?.key ?? statuses[0]?.key ?? '';
  const statusDef = statuses.find((s) => s.key === statusKey);
  const prio = priorityOf(priority);
  const k = kindOf(kind);
  const assignees = useMemo(() => assigneeOptions(people, agents, me.user.membershipId), [people, agents, me.user.membershipId]);
  const chosen = assignees.find((o) => o.value === assignee);
  const sprints = Array.isArray(backlog.data?.sprints) ? backlog.data.sprints.filter((s) => s.status !== 'completed') : [];
  const labelOptions = [...new Set([...(project?.labels ?? []), ...labels])].map((l) => ({ value: l, label: l, icon: 'label', iconClass: 'text-muted-foreground' }));
  const show = (x: 'start' | 'milestone' | 'sprint' | 'repeat') => setExtra((s) => new Set(s).add(x));

  async function submit() {
    if (busy || !projectId || !title.trim()) return;
    setBusy(true);
    try {
      const md = editor.current?.markdown() ?? '';
      const a = parseAssignee(assignee);
      const made = await createTask(projectId, {
        title: title.trim(),
        description: isBlank(md) || pending.current.size > 0 ? undefined : md.trim(),
        status: statusKey || undefined,
        priority,
        kind,
        parentId: parent?.id,
        assigneeId: a?.assigneeId,
        assigneeType: a?.assigneeType,
        dueDate: due || undefined,
        startDate: start || undefined,
        labels: labels.length ? labels : undefined,
        milestoneId: milestone || undefined,
        sprintId: sprint || undefined,
      });
      // Pictures and files need the task first; then the description points at the uploaded pictures.
      if (pending.current.size > 0) {
        const uploaded = new Map<string, string>();
        for (const [blob, file] of pending.current) {
          try {
            uploaded.set(blob, (await addFile('task', made.id, file)).id);
          } catch (e) {
            toast.error(errorMessage(e));
          }
        }
        if (!isBlank(md)) await updateTask(made.id, { description: swapPictures(md, uploaded).trim() });
      }
      for (const f of files) {
        try {
          await addFile('task', made.id, f);
        } catch (e) {
          toast.error(errorMessage(e));
        }
      }
      if (repeat) await setRepeat(made.id, repeat, 1).catch((e) => toast.error(errorMessage(e)));
      onCreated?.();
      toast.success(`${made.key} created.`, { action: { label: 'Open', onClick: () => router.push(taskHref(made.key)) } });
      for (const blob of pending.current.keys()) URL.revokeObjectURL(blob);
      pending.current.clear();
      if (more) {
        setTitle('');
        setFiles([]);
        setEditorKey((n) => n + 1);
        titleRef.current?.focus();
      } else onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function holdPicture(file: File) {
    if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is larger than 10 MB.`);
    const blob = URL.createObjectURL(file);
    pending.current.set(blob, file);
    return blob;
  }

  const where = parent ? `Sub-task of ${parent.key}` : 'New task';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" className={cn('gap-0 p-0', wide && 'max-w-4xl')} showCloseButton={false}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void submit();
          }
        }}>
        <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
          {parent ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-body"><Icon name="folder" size={14} /> {project?.name ?? 'Project'}</span>
          ) : (
            <Picker label={`Project: ${project?.name ?? 'none'}. Change project`} options={choices.map((p) => ({ value: p.id, label: p.name, icon: 'folder', hint: p.key }))}
              value={projectId} onChange={(v) => { setPicked(v); setStatus(null); setMilestone(''); setSprint(''); }} triggerClassName={cn(chip, 'gap-1.5')}>
              <Icon name="folder" size={14} /> {project?.name ?? 'Choose a project'} <Icon name="expand_more" size={14} />
            </Picker>
          )}
          <Icon name="chevron_right" size={16} className="text-faint-foreground" />
          <DialogTitle className="text-sm font-medium text-foreground">{where}</DialogTitle>
          <DialogDescription className="sr-only">
            {projects.data && choices.length === 0 ? 'Every task belongs to a project. Create a project first.' : 'Give it a title; everything else is optional.'}
          </DialogDescription>
          <div className="ml-auto flex items-center gap-1">
            <Button variant="ghost" size="icon-sm" aria-label={wide ? 'Make smaller' : 'Make larger'} onClick={() => setWide((w) => !w)}>
              <Icon name={wide ? 'close_fullscreen' : 'open_in_full'} size={16} />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></Button>
          </div>
        </div>

        <div className={cn('space-y-3 overflow-y-auto px-4 pt-4', wide ? 'max-h-[70vh]' : 'max-h-[60vh]')}>
          {projects.data && choices.length === 0 && (
            <p role="alert" className="text-sm text-muted-foreground">Every task belongs to a project, and you can’t add tasks to any yet. Create a project first.</p>
          )}
          <div className="flex items-start gap-2">
            <Picker label={`Type: ${k.label}. Change type`} options={kindOptions} value={kind} onChange={(v) => setKind(v as TaskKind)} triggerClassName="mt-1 px-1.5">
              <Icon name={k.icon} size={20} className={k.className} />
            </Picker>
            <input
              ref={titleRef}
              aria-label="Title"
              autoFocus
              required
              maxLength={300}
              placeholder="Task title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-transparent py-1 text-lg font-semibold text-foreground outline-none placeholder:text-faint-foreground"
            />
          </div>
          <TaskEditor
            key={editorKey}
            ref={editor}
            label="Description"
            placeholder="Add a description… Type @ to mention someone, paste pictures."
            people={people}
            className="border-transparent focus-within:border-input"
            onPicture={holdPicture}
            onAttach={(picked) => setFiles((f) => [...f, ...picked])}
          />
          {files.length > 0 && (
            <ul aria-label="Files to attach" className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/60 py-1 pr-1 pl-2 text-xs text-body">
                  <Icon name="attach_file" size={14} /> {f.name}
                  <button type="button" aria-label={`Don’t attach ${f.name}`} onClick={() => setFiles((all) => all.filter((_, j) => j !== i))} className="rounded p-0.5 hover:bg-secondary"><Icon name="close" size={14} /></button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div role="group" aria-label="Properties" className="flex flex-wrap items-center gap-1.5 px-4 py-3">
          <Picker label={`Status: ${statusDef?.name ?? 'default'}`} options={statusOptions(statuses)} value={statusKey} onChange={setStatus} disabled={!projectId} triggerClassName={cn(chip, 'gap-1.5')}>
            {statusDef && <Icon name={KIND_INFO[statusDef.kind].icon} size={14} className={statusColor(statusDef.kind, statusDef.name)} />}
            {statusDef?.name ?? 'Status'}
          </Picker>
          <Picker label={`Priority: ${prio.label}`} options={priorityOptions} value={String(priority)} onChange={(v) => setPriority(Number(v))} triggerClassName={cn(chip, 'gap-1.5')}>
            <Icon name={prio.icon} size={14} className={prio.className} /> {priority === 0 ? 'Priority' : prio.label}
          </Picker>
          <Picker label={`Assignee: ${chosen?.label ?? 'none'}`} options={assignees} value={assignee} onChange={setAssignee} triggerClassName={cn(chip, 'gap-1.5')}>
            {assignee.startsWith('agent:') ? <Icon name="smart_toy" size={14} className="text-primary" /> : assignee ? <Avatar size="sm" className="size-4"><AvatarFallback name={chosen?.label ?? '?'} /></Avatar> : <Icon name="person" size={14} />}
            {chosen && assignee ? chosen.label : 'Assignee'}
            {assignee.startsWith('agent:') && <Badge variant="info">Agent</Badge>}
          </Picker>
          <Picker label={`Labels: ${labels.join(', ') || 'none'}`} multi options={labelOptions} value={labels}
            onChange={(l) => setLabels((all) => (all.includes(l) ? all.filter((x) => x !== l) : [...all, l]))}
            onCreate={(t) => setLabels((all) => (all.includes(t) ? all : [...all, t.slice(0, 40)]))} triggerClassName={cn(chip, 'gap-1.5')}>
            <Icon name="label" size={14} /> {labels.length ? labels.join(', ') : 'Labels'}
          </Picker>
          <DateChip label="Due date" icon="event" value={due} onChange={setDue} />
          {extra.has('start') && <DateChip label="Start date" icon="play_circle" value={start} onChange={setStart} />}
          {extra.has('milestone') && (
            <Picker label={`Milestone: ${milestones.data?.find((m) => m.id === milestone)?.name ?? 'none'}`} options={[{ value: '', label: 'No milestone' }, ...(milestones.data ?? []).map((m) => ({ value: m.id, label: m.name, icon: 'flag' }))]}
              value={milestone} onChange={setMilestone} triggerClassName={cn(chip, 'gap-1.5')}>
              <Icon name="flag" size={14} /> {milestones.data?.find((m) => m.id === milestone)?.name ?? 'Milestone'}
            </Picker>
          )}
          {extra.has('sprint') && (
            <Picker label={`Sprint: ${sprints.find((s) => s.id === sprint)?.name ?? 'none'}`} options={[{ value: '', label: 'No sprint' }, ...sprints.map((s) => ({ value: s.id, label: s.name, icon: 'directions_run', hint: s.status === 'active' ? 'Active' : undefined }))]}
              value={sprint} onChange={setSprint} triggerClassName={cn(chip, 'gap-1.5')}>
              <Icon name="directions_run" size={14} /> {sprints.find((s) => s.id === sprint)?.name ?? 'Sprint'}
            </Picker>
          )}
          {extra.has('repeat') && (
            <Picker label={`Repeats: ${REPEATS[repeat] ?? 'never'}`} options={[{ value: '', label: 'Never' }, ...Object.entries(REPEATS).map(([value, label]) => ({ value, label, icon: 'repeat' }))]}
              value={repeat} onChange={setRepeatFreq} triggerClassName={cn(chip, 'gap-1.5')}>
              <Icon name="repeat" size={14} /> {REPEATS[repeat] ?? 'Repeat'}
            </Picker>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="More properties" className="rounded-full"><Icon name="add" size={16} /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {!extra.has('start') && <DropdownMenuItem onSelect={() => show('start')}><Icon name="play_circle" size={16} /> Start date</DropdownMenuItem>}
              {!extra.has('milestone') && <DropdownMenuItem disabled={!projectId} onSelect={() => show('milestone')}><Icon name="flag" size={16} /> Milestone</DropdownMenuItem>}
              {!extra.has('sprint') && sprints.length > 0 && <DropdownMenuItem onSelect={() => show('sprint')}><Icon name="directions_run" size={16} /> Sprint</DropdownMenuItem>}
              {!extra.has('repeat') && <DropdownMenuItem onSelect={() => show('repeat')}><Icon name="repeat" size={16} /> Repeat</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center gap-3 border-t border-border px-4 py-3">
          <label className="flex items-center gap-2 text-xs text-body">
            <Switch checked={more} onCheckedChange={setMore} aria-label="Create more" /> Create more
          </label>
          {assignee.startsWith('agent:') && <span className="text-xs text-muted-foreground">The agent works for you and changes nothing until someone approves.</span>}
          <div className="ml-auto flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="button" disabled={busy || !projectId || !title.trim()} onClick={() => void submit()}>
              {busy ? 'Creating…' : 'Create task'} <kbd className="ml-1 hidden text-2xs opacity-70 sm:inline">⌘↵</kbd>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
