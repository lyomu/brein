'use client';

import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, FormStack, Input, Segmented } from '@company-brain/design-system';

import type { KeyResult } from '@/lib/planning';

export type KeyResultBody = {
  title?: string;
  kind?: 'percent' | 'metric';
  startValue?: number;
  targetValue?: number;
  currentValue?: number;
  clearCurrent?: boolean;
  unit?: string;
};

const number = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
const parse = (s: string) => (s.trim() === '' ? undefined : Number(s));

/** "12 / 50 customers": where a measured key result stands. */
export function measureText(k: Pick<KeyResult, 'startValue' | 'targetValue' | 'currentValue' | 'unit'>) {
  const f = (n: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
  const now = k.currentValue ?? k.startValue ?? 0;
  return `${f(now)} / ${f(k.targetValue ?? 0)}${k.unit ? ` ${k.unit}` : ''}`;
}

/**
 * Adds or edits a key result, measured either by linked work (a percentage) or by a number moving from a start
 * to a target. With `valueOnly` it just records where the number stands now.
 */
export function KeyResultDialog({
  goalTitle,
  result,
  initialTitle = '',
  valueOnly = false,
  onClose,
  onSave,
}: {
  goalTitle: string;
  result?: KeyResult;
  initialTitle?: string;
  valueOnly?: boolean;
  onClose: () => void;
  onSave: (body: KeyResultBody) => void;
}) {
  const [title, setTitle] = useState(result?.title ?? initialTitle);
  const [kind, setKind] = useState<'percent' | 'metric'>(result?.kind ?? (valueOnly ? 'metric' : 'percent'));
  const [start, setStart] = useState(number(result?.startValue ?? (result ? null : 0)));
  const [target, setTarget] = useState(number(result?.targetValue));
  const [current, setCurrent] = useState(number(result?.currentValue));
  const [unit, setUnit] = useState(result?.unit ?? '');
  const metric = kind === 'metric';
  const sameEnds = metric && start.trim() !== '' && target.trim() !== '' && Number(start) === Number(target);
  const ready = valueOnly ? current.trim() !== '' || result?.currentValue != null : title.trim() !== '' && (!metric || (start.trim() !== '' && target.trim() !== '' && !sameEnds));

  function save(e: React.FormEvent) {
    e.preventDefault();
    const cleared = current.trim() === '' && result?.currentValue != null;
    if (valueOnly) return onSave(cleared ? { clearCurrent: true } : { currentValue: parse(current) });
    if (!metric) return onSave({ title: title.trim(), kind });
    onSave({
      title: title.trim(),
      kind,
      startValue: parse(start),
      targetValue: parse(target),
      unit: unit.trim(),
      ...(cleared ? { clearCurrent: true } : current.trim() !== '' ? { currentValue: parse(current) } : {}),
    });
  }

  const heading = valueOnly ? 'Update value' : result ? 'Edit key result' : 'New key result';
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={save}>
          <DialogHeader>
            <DialogTitle>{heading}</DialogTitle>
            <DialogDescription>{valueOnly && result ? `${result.title}: ${measureText(result)} now.` : `For “${goalTitle}”.`}</DialogDescription>
          </DialogHeader>
          <FormStack className="py-4">
            {!valueOnly && (
              <>
                <Field id="kr-title" label="Key result">
                  <Input id="kr-title" autoFocus required maxLength={200} placeholder="A result you can measure" value={title} onChange={(e) => setTitle(e.target.value)} />
                </Field>
                <Segmented
                  label="Measured by"
                  value={kind}
                  onChange={setKind}
                  options={[
                    { value: 'percent', label: 'Linked work' },
                    { value: 'metric', label: 'A number' },
                  ]}
                />
              </>
            )}
            {metric && !valueOnly && (
              <div className="flex gap-3">
                <Field id="kr-start" label="Start" className="flex-1">
                  <Input id="kr-start" type="number" step="any" required value={start} onChange={(e) => setStart(e.target.value)} />
                </Field>
                <Field id="kr-target" label="Target" className="flex-1" error={sameEnds ? 'The target has to differ from the start.' : undefined}>
                  <Input id="kr-target" type="number" step="any" required value={target} onChange={(e) => setTarget(e.target.value)} />
                </Field>
                <Field id="kr-unit" label="Unit" className="w-28">
                  <Input id="kr-unit" maxLength={20} placeholder="customers" value={unit} onChange={(e) => setUnit(e.target.value)} />
                </Field>
              </div>
            )}
            {metric && (
              <Field id="kr-current" label="Where it stands now" hint={valueOnly ? undefined : 'Leave empty until you have a first figure.'}>
                <Input id="kr-current" type="number" step="any" autoFocus={valueOnly} value={current} onChange={(e) => setCurrent(e.target.value)} />
              </Field>
            )}
            {!metric && !valueOnly && <p className="text-sm text-muted-foreground">Progress follows the projects, tasks and milestones you link to it.</p>}
          </FormStack>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!ready}>{result ? 'Save' : 'Add key result'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
