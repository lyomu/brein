'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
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
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { getBacklog, setRepeat, type Backlog } from '@/lib/engineering';
import { addFile, MAX_FILE_BYTES } from '@/lib/files';
import { useMe } from '@/lib/session';
import { useSearch } from '@/lib/search';
import { useData } from '@/lib/use-data';
import { useProjectStatuses } from '@/lib/work-statuses';
import {
  canEdit,
  createTask,
  statusColor,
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

/** A property inside the sentence: a small bordered control, so it is plain which words can be changed. */
const word = 'min-h-0 h-7 gap-1 rounded-md border border-input bg-secondary pr-1 pl-2 font-medium text-foreground hover:border-muted-foreground aria-expanded:border-primary disabled:opacity-60 disabled:hover:border-input disabled:hover:bg-secondary';
/** Nothing chosen yet: lighter in weight, still easy to read. */
const unset = 'font-normal text-body';
/** The one choice a task can't be created without, until it is made. */
const needed = 'border-primary bg-primary-subtle text-primary-subtle-foreground hover:border-primary hover:bg-primary-subtle';

/** The small arrow that says a word opens a list. */
const Caret = () => <Icon name="expand_more" size={16} className="shrink-0 opacity-70" />;

/** A date in a small popover, as a word of the sentence. */
function DateWord({ label, empty, value, onChange }: { label: string; empty: string; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`${label}: ${value ? shortDate(value) : 'none'}`} className={cn('inline-flex items-center text-sm focus-visible:ring-2 focus-visible:ring-ring', word, !value && unset)}>
          {value ? shortDate(value) : empty}
          <Caret />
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
 * A new task, written like a note: a title, the description flowing under it, then one sentence
 * that says where it goes and who it is for ("In Q1 hiring plan, for Amara, due Friday"), each
 * part a word you can change. While you type the title, similar tasks and their project are
 * offered from search; Tab takes the project. It starts where you are (project, column, parent)
 * and is yours unless you choose someone else or an AI agent.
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
  // Labels used in your other projects are offered too, after this project's own.
  const elsewhere = [...new Set(choices.flatMap((p) => (p.id === projectId ? [] : p.labels ?? [])))].filter((l) => !labelOptions.some((o) => o.value === l));
  const allLabels = [...labelOptions, ...elsewhere.map((l) => ({ value: l, label: l, icon: 'label', iconClass: 'text-muted-foreground', group: 'Used in other projects' }))];

  // What the company already has that looks like this: similar tasks, and the project most of them are in.
  const found = useSearch(title.length >= 4 ? title : '', { types: ['task'], limit: 4, delay: 350 });
  const similar = found.results.slice(0, 3).map((r) => ({ key: r.title.split(' ')[0] ?? '', title: r.title.slice(r.title.indexOf(' ') + 1), link: r.link }));
  const likely = parent ? undefined : choices.find((p) => similar[0] && similar[0].key.startsWith(`${p.key}-`));
  const suggestProject = likely && likely.id !== projectId ? likely : undefined;
  const takeProject = (id: string) => { setPicked(id); setStatus(null); setMilestone(''); setSprint(''); };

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
      <DialogContent size="lg" mobile="full" className={cn('gap-0 p-0 max-sm:p-0 max-sm:pt-safe max-sm:pb-safe', wide && 'max-w-4xl')} showCloseButton={false}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void submit();
          }
        }}>
        <div className="flex items-center gap-2 px-5 pt-4">
          <DialogTitle className="text-xs font-medium text-muted-foreground">{where}</DialogTitle>
          <DialogDescription className="sr-only">
            {projects.data && choices.length === 0 ? 'Every task belongs to a project. Create a project first.' : 'Give it a title; everything else is optional.'}
          </DialogDescription>
          <div className="ml-auto flex items-center gap-0.5">
            <Button variant="ghost" size="icon-sm" aria-label={wide ? 'Make smaller' : 'Make larger'} onClick={() => setWide((w) => !w)}>
              <Icon name={wide ? 'close_fullscreen' : 'open_in_full'} size={16} />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></Button>
          </div>
        </div>

        <div className={cn('overflow-y-auto px-5 pt-1 max-sm:min-h-0 max-sm:flex-1', wide ? 'max-h-[70vh]' : 'max-h-[60vh]', 'max-sm:max-h-none')}>
          {projects.data && choices.length === 0 && (
            <p role="alert" className="mb-2 text-sm text-muted-foreground">Every task belongs to a project, and you can’t add tasks to any yet. Create a project first.</p>
          )}
          <input
            ref={titleRef}
            aria-label="Title"
            autoFocus
            required
            maxLength={300}
            placeholder="What needs doing?"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Tab' && !e.shiftKey && suggestProject) {
                e.preventDefault();
                takeProject(suggestProject.id);
              }
            }}
            aria-describedby={similar.length ? 'nt-suggest' : undefined}
            className="w-full bg-transparent py-1 font-display text-title font-semibold tracking-tight text-foreground outline-none placeholder:text-faint-foreground"
          />
          {similar.length > 0 && (
            <p id="nt-suggest" className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pb-1 text-xs text-muted-foreground">
              <Icon name="neurology" size={14} className="text-primary" />
              {suggestProject && (
                <>
                  <button type="button" onClick={() => takeProject(suggestProject.id)} className="rounded-sm text-body hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                    Likely project: <span className="font-medium text-foreground">{suggestProject.name}</span>
                  </button>
                  <kbd className="rounded border border-border px-1 font-sans text-2xs">Tab</kbd>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span>Similar:</span>
              {similar.map((t, i) => (
                <span key={t.key}>
                  <a href={t.link} target="_blank" rel="noreferrer" title={t.title} className="rounded-sm text-body hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">{t.key}</a>
                  {i < similar.length - 1 && ','}
                </span>
              ))}
            </p>
          )}
          <TaskEditor
            key={editorKey}
            ref={editor}
            label="Description"
            placeholder="Add detail, @mention someone, paste pictures…"
            people={people}
            className="-mx-3 border-transparent shadow-none focus-within:border-transparent"
            onPicture={holdPicture}
            onAttach={(picked) => setFiles((f) => [...f, ...picked])}
          />
          {files.length > 0 && (
            <ul aria-label="Files to attach" className="mt-2 flex flex-wrap gap-2">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="inline-flex items-center gap-1.5 rounded-md bg-secondary/60 py-1 pr-1 pl-2 text-xs text-body">
                  <Icon name="attach_file" size={14} /> {f.name}
                  <button type="button" aria-label={`Don’t attach ${f.name}`} onClick={() => setFiles((all) => all.filter((_, j) => j !== i))} className="rounded p-0.5 hover:bg-secondary"><Icon name="close" size={14} /></button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div role="group" aria-label="Properties" className="mx-5 mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-border py-3 text-sm text-muted-foreground">
          <span>In</span>
          {parent ? (
            <span className="px-1 font-medium text-foreground">{project?.name ?? 'Project'}</span>
          ) : (
            <Picker label={`Project: ${project?.name ?? 'none'}. Change project`} options={choices.map((p) => ({ value: p.id, label: p.name, icon: 'folder', hint: p.key }))}
              value={projectId} onChange={takeProject} triggerClassName={cn(word, !project && needed)}>
              {project?.name ?? 'choose a project'}
              <Caret />
            </Picker>
          )}
          <span>for</span>
          <Picker label={`Assignee: ${chosen?.label ?? 'none'}`} options={assignees} value={assignee} onChange={setAssignee} triggerClassName={cn(word, !assignee && unset)}>
            {assignee.startsWith('agent:') && <Icon name="smart_toy" size={14} className="text-primary" />}
            {chosen && assignee ? (chosen.you ? 'you' : chosen.label) : 'nobody yet'}
            <Caret />
          </Picker>
          <span>due</span>
          <DateWord label="Due date" empty="no date" value={due} onChange={setDue} />
          <Picker label={`Priority: ${prio.label}`} options={priorityOptions} value={String(priority)} onChange={(v) => setPriority(Number(v))} triggerClassName={cn(word, priority === 0 && unset)}>
            {priority === 0 ? 'no priority' : `${prio.label.toLowerCase()} priority`}
            <Caret />
          </Picker>
        </div>

        <div role="group" aria-label="More properties" className="mx-5 flex flex-wrap items-center gap-x-2 gap-y-2 pb-3 text-sm text-muted-foreground">
          <Picker label={`Type: ${k.label}. Change type`} options={kindOptions} value={kind} onChange={(v) => setKind(v as TaskKind)} triggerClassName={word}>
            {k.label}
            <Caret />
          </Picker>
          <span>in</span>
          <Picker label={`Status: ${statusDef?.name ?? 'the project’s first status'}`} options={statusOptions(statuses)} value={statusKey} onChange={setStatus} disabled={!projectId}
            emptyText="Choose a project first." triggerClassName={cn(word, !statusDef && unset)}>
            {statusDef ? <><span aria-hidden="true" className={cn('size-2 rounded-full bg-current', statusColor(statusDef.kind, statusDef.name))} />{statusDef.name}</> : projectId ? 'loading…' : 'the first status'}
            <Caret />
          </Picker>
          <span aria-hidden="true">·</span>
          <Picker label={`Labels: ${labels.join(', ') || 'none'}`} multi options={allLabels} value={labels} emptyText="No labels yet. Type one to create it."
            onChange={(l) => setLabels((all) => (all.includes(l) ? all.filter((x) => x !== l) : [...all, l]))}
            onCreate={(t) => setLabels((all) => (all.includes(t) ? all : [...all, t.slice(0, 40)]))} triggerClassName={cn(word, !labels.length && unset)}>
            {labels.length ? labels.join(', ') : 'no labels'}
            <Caret />
          </Picker>
          {extra.has('start') && <><span aria-hidden="true">·</span><span>starts</span><DateWord label="Start date" empty="no date" value={start} onChange={setStart} /></>}
          {extra.has('milestone') && (
            <>
              <span aria-hidden="true">·</span>
              <Picker label={`Milestone: ${milestones.data?.find((m) => m.id === milestone)?.name ?? 'none'}`} options={[{ value: '', label: 'No milestone' }, ...(milestones.data ?? []).map((m) => ({ value: m.id, label: m.name, icon: 'flag' }))]}
                value={milestone} onChange={setMilestone} triggerClassName={cn(word, !milestone && unset)}>
                {milestones.data?.find((m) => m.id === milestone)?.name ?? 'no milestone'}
                <Caret />
              </Picker>
            </>
          )}
          {extra.has('sprint') && (
            <>
              <span aria-hidden="true">·</span>
              <Picker label={`Sprint: ${sprints.find((s) => s.id === sprint)?.name ?? 'none'}`} options={[{ value: '', label: 'No sprint' }, ...sprints.map((s) => ({ value: s.id, label: s.name, icon: 'directions_run', hint: s.status === 'active' ? 'Active' : undefined }))]}
                value={sprint} onChange={setSprint} triggerClassName={cn(word, !sprint && unset)}>
                {sprints.find((s) => s.id === sprint)?.name ?? 'no sprint'}
                <Caret />
              </Picker>
            </>
          )}
          {extra.has('repeat') && (
            <>
              <span aria-hidden="true">·</span>
              <Picker label={`Repeats: ${REPEATS[repeat] ?? 'never'}`} options={[{ value: '', label: 'Never' }, ...Object.entries(REPEATS).map(([value, label]) => ({ value, label, icon: 'repeat' }))]}
                value={repeat} onChange={setRepeatFreq} triggerClassName={cn(word, !repeat && unset)}>
                {REPEATS[repeat]?.toLowerCase() ?? 'never repeats'}
                <Caret />
              </Picker>
            </>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="ml-1 h-7 px-1.5 text-muted-foreground" aria-label="More properties"><Icon name="add" size={16} /> More</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {!extra.has('start') && <DropdownMenuItem onSelect={() => show('start')}><Icon name="play_circle" size={16} /> Start date</DropdownMenuItem>}
              {!extra.has('milestone') && <DropdownMenuItem disabled={!projectId} onSelect={() => show('milestone')}><Icon name="flag" size={16} /> Milestone</DropdownMenuItem>}
              {!extra.has('sprint') && sprints.length > 0 && <DropdownMenuItem onSelect={() => show('sprint')}><Icon name="directions_run" size={16} /> Sprint</DropdownMenuItem>}
              {!extra.has('repeat') && <DropdownMenuItem onSelect={() => show('repeat')}><Icon name="repeat" size={16} /> Repeat</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center gap-3 rounded-b-xl bg-secondary/40 px-5 py-3 max-sm:rounded-none">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Checkbox checked={more} onCheckedChange={(v) => setMore(v === true)} aria-label="Add another after this one" /> Add another after this one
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
