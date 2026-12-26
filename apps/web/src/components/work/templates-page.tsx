'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Button,
  cn,
  Dropdown,
  EmptyState,
  Field,
  FormStack,
  Heading,
  Icon,
  Input,
  Page,
  Section,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { deleteTemplate, getTemplate, listTemplates, updateTemplate, type TemplateDetail, type TemplateSpec } from '@/lib/portfolios';
import { useData } from '@/lib/use-data';
import { PRIORITIES } from '@/lib/work';

const priorityOptions = [...PRIORITIES].sort((a, b) => a.key - b.key).map((p) => ({ value: p.key, label: p.label }));

/** A day offset as typed: blank means "no date". */
const offset = (v: string): number | null => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Math.trunc(Number(v)));

/**
 * Removes task `i` and keeps the subtask links right: its own subtasks lose their parent, and later tasks'
 * parent numbers move up by one.
 */
export function removeTask(spec: TemplateSpec, i: number): TemplateSpec {
  return {
    ...spec,
    tasks: spec.tasks
      .filter((_, n) => n !== i)
      .map((t) => ({ ...t, parent: t.parent === null ? null : t.parent === i ? null : t.parent > i ? t.parent - 1 : t.parent })),
  };
}

/** Project templates: the milestones and tasks a new project starts with, saved from a project and edited here (ADR 0036). */
export function TemplatesPage() {
  const list = useData('project-templates', listTemplates, []);
  const rows = Array.isArray(list.data) ? list.data : [];
  const [open, setOpen] = useState<string | null>(null);
  const current = open ?? rows[0]?.id ?? null;
  const detail = useData(current ? `project-template-${current}` : null, () => getTemplate(current!), null);

  return (
    <Page
      title="Templates"
      breadcrumb={<Link href="/work/projects" className="hover:underline">Projects</Link>}
      description="The milestones and tasks a new project can start with. Save one from a project's menu, then change it here."
    >
      {list.error && <p role="alert" className="text-sm text-destructive">{list.error}</p>}
      {list.data && rows.length === 0 && (
        <EmptyState icon="content_copy" title="No templates yet" description="Open a project and choose “Save as template” from its menu." />
      )}
      {rows.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <ul className="space-y-1" aria-label="Templates">
            {rows.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => setOpen(t.id)} aria-current={current === t.id || undefined} className={cn('w-full rounded-lg px-3 py-2 text-left hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring', current === t.id && 'bg-secondary')}>
                  <span className="block truncate text-sm font-medium text-foreground">{t.name}</span>
                  <span className="block text-xs text-muted-foreground">{t.milestoneCount} milestones · {t.taskCount} tasks</span>
                </button>
              </li>
            ))}
          </ul>
          <div>
            {!detail.data && <p className={cn('text-sm', detail.error ? 'text-destructive' : 'text-muted-foreground')}>{detail.error ?? 'Loading…'}</p>}
            {detail.data && (
              <TemplateEditor
                key={detail.data.id}
                template={detail.data}
                onSaved={() => { void list.reload(); void detail.reload(); }}
                onDeleted={() => { setOpen(null); void list.reload(); }}
              />
            )}
          </div>
        </div>
      )}
    </Page>
  );
}

function TemplateEditor({ template, onSaved, onDeleted }: { template: TemplateDetail; onSaved: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description);
  const [spec, setSpec] = useState<TemplateSpec>(template.spec);
  const [busy, setBusy] = useState(false);
  const ro = !template.canEdit;

  const setMilestone = (i: number, patch: Partial<TemplateSpec['milestones'][number]>) =>
    setSpec((s) => ({ ...s, milestones: s.milestones.map((m, n) => (n === i ? { ...m, ...patch } : m)) }));
  const setTask = (i: number, patch: Partial<TemplateSpec['tasks'][number]>) =>
    setSpec((s) => ({ ...s, tasks: s.tasks.map((t, n) => (n === i ? { ...t, ...patch } : t)) }));
  const valid = name.trim() !== '' && spec.milestones.every((m) => m.name.trim()) && spec.tasks.every((t) => t.title.trim());

  async function save() {
    setBusy(true);
    try {
      await updateTemplate(template.id, { name: name.trim(), description: description.trim(), spec });
      toast('Template saved.');
      onSaved();
    } catch (err) {
      toast(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete “${template.name}”? Projects started from it stay.`)) return;
    try {
      await deleteTemplate(template.id);
      onDeleted();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  return (
    <form aria-label={template.name} className="space-y-6" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <Heading size="section">{template.name}</Heading>
          <p className="text-xs text-muted-foreground">Saved by {template.authorName}{ro && ' · only its author or a manager can change it'}</p>
        </div>
        {!ro && <Button type="button" variant="ghost" size="sm" onClick={() => void remove()}><Icon name="delete" size={16} /> Delete</Button>}
        {!ro && <Button type="submit" size="sm" disabled={busy || !valid}>{busy ? 'Saving…' : 'Save template'}</Button>}
      </div>

      <FormStack>
        <Field id="tpl-name" label="Name"><Input id="tpl-name" required maxLength={120} disabled={ro} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field id="tpl-description" label="Description"><Textarea id="tpl-description" rows={2} maxLength={2000} disabled={ro} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </FormStack>

      <Section title="Milestones" aria-label="Milestones" description="Days are counted from the new project's start date; leave blank for no date."
        actions={!ro && <Button type="button" variant="secondary" size="sm" onClick={() => setSpec((s) => ({ ...s, milestones: [...s.milestones, { name: '', description: '', offsetDays: null }] }))}><Icon name="add" size={16} /> Add milestone</Button>}>
        {spec.milestones.length === 0 ? (
          <p className="text-sm text-muted-foreground">No milestones.</p>
        ) : (
          <ol className="space-y-2">
            {spec.milestones.map((m, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <Input aria-label={`Milestone ${i + 1} name`} className="min-w-48 flex-1" required maxLength={120} disabled={ro} value={m.name} onChange={(e) => setMilestone(i, { name: e.target.value })} />
                <Input aria-label={`Milestone ${i + 1} day`} className="w-24" type="number" placeholder="Day" disabled={ro} value={m.offsetDays ?? ''} onChange={(e) => setMilestone(i, { offsetDays: offset(e.target.value) })} />
                {!ro && <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove milestone ${m.name || i + 1}`} onClick={() => setSpec((s) => ({ ...s, milestones: s.milestones.filter((_, n) => n !== i) }))}><Icon name="close" size={16} /></Button>}
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Section title="Tasks" aria-label="Tasks" description="A subtask's parent has to be a task above it."
        actions={!ro && <Button type="button" variant="secondary" size="sm" onClick={() => setSpec((s) => ({ ...s, tasks: [...s.tasks, { title: '', description: '', priority: 0, labels: [], parent: null, offsetDays: null }] }))}><Icon name="add" size={16} /> Add task</Button>}>
        {spec.tasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tasks.</p>
        ) : (
          <ol className="space-y-2">
            {spec.tasks.map((t, i) => (
              <li key={i} className={cn('flex flex-wrap items-center gap-2', t.parent !== null && 'ml-6')}>
                <Input aria-label={`Task ${i + 1} title`} className="min-w-48 flex-1" required maxLength={300} disabled={ro} value={t.title} onChange={(e) => setTask(i, { title: e.target.value })} />
                <Dropdown aria-label={`Task ${i + 1} priority`} size="sm" className="w-32" disabled={ro} value={t.priority} onChange={(v) => setTask(i, { priority: Number(v) })} options={priorityOptions} />
                <Dropdown
                  aria-label={`Task ${i + 1} parent`}
                  size="sm"
                  className="w-44"
                  disabled={ro || i === 0}
                  value={t.parent === null ? '' : String(t.parent)}
                  onChange={(v) => setTask(i, { parent: v === '' ? null : Number(v) })}
                  options={[{ value: '', label: 'No parent' }, ...spec.tasks.slice(0, i).map((p, n) => ({ value: String(n), label: p.title || `Task ${n + 1}` }))]}
                />
                <Input aria-label={`Task ${i + 1} day`} className="w-24" type="number" placeholder="Day" disabled={ro} value={t.offsetDays ?? ''} onChange={(e) => setTask(i, { offsetDays: offset(e.target.value) })} />
                {!ro && <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove task ${t.title || i + 1}`} onClick={() => setSpec((s) => removeTask(s, i))}><Icon name="close" size={16} /></Button>}
              </li>
            ))}
          </ol>
        )}
      </Section>
    </form>
  );
}
