'use client';

import { useState } from 'react';
import { Button, Input, Label, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addChecklist, getChecklist, getCodeLinks, getFieldValues, getRepeat, setFieldValue, setRepeat, tickChecklist, type ChecklistItem, type CodeLink, type FieldValue } from '@/lib/engineering';
import { useData } from '@/lib/use-data';

/** In the task sheet: checklist, custom fields, repeat, and linked pull requests. */
export function TaskExtrasPanel({ taskId, editable }: { taskId: string; editable: boolean }) {
  const list = useData(`check-${taskId}`, () => getChecklist(taskId), [] as ChecklistItem[]);
  const fields = useData(`fields-${taskId}`, () => getFieldValues(taskId), [] as FieldValue[]);
  const repeat = useData(`repeat-${taskId}`, () => getRepeat(taskId).catch(() => null), null as { freq: string; interval: number } | null);
  const code = useData(`code-${taskId}`, () => getCodeLinks(taskId), [] as CodeLink[]);
  const [text, setText] = useState('');
  const items = Array.isArray(list.data) ? list.data : [];
  const fs = Array.isArray(fields.data) ? fields.data : [];
  const links = Array.isArray(code.data) ? code.data : [];
  const run = async (p: Promise<unknown>, reload: () => Promise<void>) => {
    try {
      await p;
      await reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  };
  return (
    <div className="space-y-3">
      <section aria-label="Checklist">
        <h3 className="mb-1 text-xs font-semibold text-foreground">Checklist</h3>
        <ul className="text-xs">
          {items.map((i) => (
            <li key={i.id} className="flex items-center gap-2">
              <input type="checkbox" aria-label={i.text} checked={i.done} disabled={!editable} onChange={(e) => void run(tickChecklist(i.id, e.target.checked), list.reload)} />
              <span className={i.done ? 'text-muted-foreground line-through' : 'text-foreground'}>{i.text}</span>
            </li>
          ))}
        </ul>
        {editable && (
          <form onSubmit={(e) => { e.preventDefault(); void run(addChecklist(taskId, text), list.reload); setText(''); }} className="mt-1 flex items-end gap-2">
            <div className="space-y-1"><Label htmlFor="check-new">Add an item</Label><Input id="check-new" value={text} onChange={(e) => setText(e.target.value)} /></div>
            <Button type="submit" size="sm" variant="outline" disabled={!text.trim()}>Add</Button>
          </form>
        )}
      </section>
      {fs.length > 0 && (
        <section aria-label="Custom fields">
          <h3 className="mb-1 text-xs font-semibold text-foreground">Fields</h3>
          {fs.map((f) => (
            <div key={f.fieldId} className="mb-1 flex items-center gap-2 text-xs">
              <Label htmlFor={`f-${f.fieldId}`} className="w-28">{f.name}</Label>
              <Input id={`f-${f.fieldId}`} defaultValue={f.value ?? ''} disabled={!editable} onBlur={(e) => e.target.value !== (f.value ?? '') && void run(setFieldValue(taskId, f.fieldId, e.target.value), fields.reload)} />
            </div>
          ))}
        </section>
      )}
      {repeat.data && (
        <section aria-label="Repeat">
          <Label htmlFor="repeat-freq" className="text-xs">Repeat</Label>{' '}
          <select id="repeat-freq" disabled={!editable} value={repeat.data.freq} className="rounded border border-border bg-background px-1 text-xs"
            onChange={(e) => void run(setRepeat(taskId, e.target.value, repeat.data?.interval ?? 1), repeat.reload)}>
            {['none', 'daily', 'weekly', 'monthly'].map((k) => <option key={k}>{k}</option>)}
          </select>
        </section>
      )}
      {links.length > 0 && (
        <section aria-label="Code">
          <h3 className="mb-1 text-xs font-semibold text-foreground">Code</h3>
          <ul className="text-xs">{links.map((l) => <li key={l.id}><a className="text-primary underline" href={l.url} rel="noreferrer noopener">{l.title || l.url}</a> ({l.state})</li>)}</ul>
        </section>
      )}
    </div>
  );
}
