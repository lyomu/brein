'use client';

import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Dropdown, Field, FormRow, FormStack, Input } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { localZone, TRIGGERS, WEEKDAYS } from '@/lib/workflow-graph';
import type { Schedule, Trigger } from '@/lib/workflows';
import { TimeZonePicker } from '@/components/time-zone-picker';

export interface Settings { name: string; trigger: Trigger; schedule?: Schedule }

const DAYS_OF_MONTH = Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));

/** A workflow's name and what starts it, for a new workflow or an existing one. */
export function WorkflowSettings({ title, submitLabel, initial, onSubmit, onClose }: {
  title: string; submitLabel: string; initial?: Settings; onSubmit: (s: Settings) => Promise<unknown>; onClose: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [trigger, setTrigger] = useState<Trigger>(initial?.trigger ?? 'task.created');
  const [schedule, setSchedule] = useState<Schedule>(initial?.schedule ?? { frequency: 'daily', time: '09:00', timeZone: localZone() });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<Schedule>) => setSchedule((s) => ({ ...s, ...change }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ name: name.trim(), trigger, schedule: trigger === 'schedule' ? schedule : undefined });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Name it, and say what starts it. You add the steps next.</DialogDescription>
          </DialogHeader>
          <FormStack className="py-4">
            <Field id="wf-name" label="Name"><Input id="wf-name" required maxLength={120} autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field id="wf-trigger" label="Starts when"><Dropdown id="wf-trigger" value={trigger} onChange={(v) => setTrigger(v as Trigger)} options={TRIGGERS} /></Field>
            {trigger === 'schedule' && (
              <>
                <FormRow>
                  <Field id="wf-freq" label="How often" className="flex-1">
                    <Dropdown id="wf-freq" value={schedule.frequency} onChange={(v) => set({ frequency: v as Schedule['frequency'], weekday: v === 'weekly' ? schedule.weekday ?? 1 : undefined, day: v === 'monthly' ? schedule.day ?? 1 : undefined })} options={[{ value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }, { value: 'monthly', label: 'Every month' }]} />
                  </Field>
                  {schedule.frequency === 'weekly' && <Field id="wf-weekday" label="On" className="flex-1"><Dropdown id="wf-weekday" value={String(schedule.weekday ?? 1)} onChange={(v) => set({ weekday: Number(v) })} options={WEEKDAYS} /></Field>}
                  {schedule.frequency === 'monthly' && <Field id="wf-day" label="On day" className="flex-1"><Dropdown id="wf-day" value={String(schedule.day ?? 1)} onChange={(v) => set({ day: Number(v) })} options={DAYS_OF_MONTH} /></Field>}
                  <Field id="wf-time" label="At" className="w-32"><Input id="wf-time" type="time" required value={schedule.time} onChange={(e) => set({ time: e.target.value })} /></Field>
                </FormRow>
                <Field id="wf-zone" label="Time zone"><TimeZonePicker id="wf-zone" value={schedule.timeZone} onChange={(v) => set({ timeZone: v })} /></Field>
              </>
            )}
            {trigger === 'webhook.received' && <p className="text-sm text-muted-foreground">You get a private web address to give the outside system once the workflow is made.</p>}
            <FormError message={error} />
          </FormStack>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim()}>{submitLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
