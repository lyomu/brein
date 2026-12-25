'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  CheckField,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  Input,
  Segmented,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import {
  acceptFocus,
  DAY_NAME,
  describeRepeat,
  proposeFocus,
  saveTimeZone,
  WEEK_DAYS,
  type FocusProposal,
  type Freq,
  type MonthMode,
  type Recurrence,
  type WeekDay,
} from '@/lib/calendar';
import type { CalendarPrefs } from '@/lib/calendar-prefs';
import { allZones, browserZone, dayLabel, hourLabel, timeIn, wall } from '@/lib/calendar-time';
import { useOptionalSession } from '@/lib/session';

// ---- Custom repeat -----------------------------------------------------------------------------

const UNITS: { value: Exclude<Freq, 'none'>; label: string }[] = [
  { value: 'daily', label: 'days' },
  { value: 'weekly', label: 'weeks' },
  { value: 'monthly', label: 'months' },
  { value: 'yearly', label: 'years' },
];

/** Every N days, weeks, months or years; weekly on chosen days; monthly on the date, the nth or the last weekday; ending never, on a date or after N times. */
export function RepeatDialog({
  open,
  startKey,
  value,
  onClose,
  onSave,
}: {
  open: boolean;
  startKey: string;
  value: Recurrence;
  onClose: () => void;
  onSave: (r: Recurrence) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">{open && <RepeatBody startKey={startKey} value={value} onClose={onClose} onSave={onSave} />}</DialogContent>
    </Dialog>
  );
}

function RepeatBody({ startKey, value, onClose, onSave }: { startKey: string; value: Recurrence; onClose: () => void; onSave: (r: Recurrence) => void }) {
  const startDay = WEEK_DAYS[(new Date(`${startKey}T12:00:00Z`).getUTCDay() + 6) % 7]!;
  const [freq, setFreq] = useState<Exclude<Freq, 'none'>>(value.freq === 'none' ? 'weekly' : value.freq);
  const [interval, setInterval] = useState(value.interval || 1);
  const [days, setDays] = useState<WeekDay[]>(value.byDay && value.byDay.length ? value.byDay : [startDay]);
  const [mode, setMode] = useState<MonthMode>(value.monthMode ?? 'day');
  const [ends, setEnds] = useState<'never' | 'on' | 'after'>(value.count ? 'after' : value.until ? 'on' : 'never');
  const [until, setUntil] = useState(value.until ?? '');
  const [count, setCount] = useState(value.count ?? 10);
  const date = new Date(`${startKey}T12:00:00Z`);
  const isLast = new Date(date.getTime() + 7 * 86_400_000).getUTCMonth() !== date.getUTCMonth();
  const weekday = dayLabel(startKey, { weekday: 'long' });
  const nth = ['first', 'second', 'third', 'fourth', 'fifth'][Math.floor((date.getUTCDate() - 1) / 7)];

  const rule: Recurrence = {
    freq,
    interval,
    until: ends === 'on' && until ? until : null,
    count: ends === 'after' ? count : null,
    byDay: freq === 'weekly' ? days : [],
    monthMode: freq === 'monthly' ? mode : 'day',
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(rule);
        onClose();
      }}
      className="space-y-4"
    >
      <DialogHeader>
        <DialogTitle>Custom repeat</DialogTitle>
        <DialogDescription>{describeRepeat(rule, startKey)}</DialogDescription>
      </DialogHeader>
      <div className="flex items-end gap-2">
        <Field id="rep-interval" label="Repeat every" className="w-28">
          <Input id="rep-interval" type="number" min={1} max={52} value={interval} onChange={(e) => setInterval(Math.max(1, Math.min(52, Number(e.target.value) || 1)))} />
        </Field>
        <Dropdown aria-label="Unit" className="flex-1" value={freq} onChange={(v) => setFreq(v as Exclude<Freq, 'none'>)} options={UNITS} />
      </div>
      {freq === 'weekly' && (
        <fieldset>
          <legend className="mb-1 text-xs text-muted-foreground">On</legend>
          <div className="flex gap-1">
            {WEEK_DAYS.map((d) => {
              const on = days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  aria-label={DAY_NAME[d]}
                  disabled={d === startDay}
                  onClick={() => setDays((all) => (on ? all.filter((x) => x !== d) : WEEK_DAYS.filter((x) => x === d || all.includes(x))))}
                  className={cn(
                    'grid size-8 place-items-center rounded-full text-xs font-medium',
                    on ? 'bg-primary text-primary-foreground' : 'bg-secondary text-body hover:text-foreground',
                    d === startDay && 'cursor-default',
                  )}
                >
                  {DAY_NAME[d].slice(0, 1)}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
      {freq === 'monthly' && (
        <Dropdown
          aria-label="Monthly on"
          value={mode}
          onChange={(v) => setMode(v as MonthMode)}
          options={[
            { value: 'day', label: `On day ${date.getUTCDate()}` },
            ...(nth !== 'fifth' ? [{ value: 'weekday', label: `On the ${nth} ${weekday}` }] : []),
            ...(isLast ? [{ value: 'last', label: `On the last ${weekday}` }] : []),
          ]}
        />
      )}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs text-muted-foreground">Ends</legend>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="radio" name="ends" checked={ends === 'never'} onChange={() => setEnds('never')} className="size-4 accent-primary" /> Never
        </label>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="radio" name="ends" checked={ends === 'on'} onChange={() => setEnds('on')} className="size-4 accent-primary" /> On
          <Input type="date" aria-label="End date" className="ml-2 h-8 w-40" value={until} min={startKey} disabled={ends !== 'on'} onChange={(e) => setUntil(e.target.value)} />
        </label>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input type="radio" name="ends" checked={ends === 'after'} onChange={() => setEnds('after')} className="size-4 accent-primary" /> After
          <Input
            type="number"
            aria-label="Number of times"
            className="ml-2 h-8 w-20"
            min={1}
            max={500}
            value={count}
            disabled={ends !== 'after'}
            onChange={(e) => setCount(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
          />
          times
        </label>
      </fieldset>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={ends === 'on' && !until}>
          Done
        </Button>
      </DialogFooter>
    </form>
  );
}

// ---- Focus time --------------------------------------------------------------------------------

/** Proposes focus blocks for your open tasks over the next week and adds the ones you keep. */
export function FocusPlanDialog({ open, zone, prefs, onClose, onAdded }: { open: boolean; zone: string; prefs: CalendarPrefs; onClose: () => void; onAdded: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg">{open && <FocusBody zone={zone} prefs={prefs} onClose={onClose} onAdded={onAdded} />}</DialogContent>
    </Dialog>
  );
}

function FocusBody({ zone, prefs, onClose, onAdded }: { zone: string; prefs: CalendarPrefs; onClose: () => void; onAdded: () => void }) {
  const [plan, setPlan] = useState<FocusProposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const from = new Date();
    const to = new Date(from.getTime() + 7 * 86_400_000);
    proposeFocus(from.toISOString(), to.toISOString(), zone, prefs.dayStart, prefs.dayEnd)
      .then((p) => {
        if (!live) return;
        setPlan(p);
        setKept(new Set(p.blocks.map((b) => b.taskId)));
      })
      .catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [zone, prefs.dayStart, prefs.dayEnd]);

  async function add() {
    if (!plan) return;
    setBusy(true);
    try {
      const made = await acceptFocus(plan.blocks.filter((b) => kept.has(b.taskId)).map((b) => ({ taskId: b.taskId, startsAt: b.startsAt, endsAt: b.endsAt })));
      toast(`${made.length} focus ${made.length === 1 ? 'block' : 'blocks'} added.`);
      onAdded();
      onClose();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <DialogHeader>
        <DialogTitle>Plan focus time</DialogTitle>
        <DialogDescription>
          Time for your open tasks in your free working hours ({hourLabel(prefs.dayStart)}–{hourLabel(prefs.dayEnd)}) over the next week. Nothing is added until you choose.
        </DialogDescription>
      </DialogHeader>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!plan && !error && <p className="text-sm text-muted-foreground">Finding free time…</p>}
      {plan && plan.blocks.length === 0 && <p className="text-sm text-muted-foreground">No open tasks assigned to you, or no free time this week.</p>}
      {plan && plan.blocks.length > 0 && (
        <>
          {plan.aiUsed && <Badge variant="info">Ordered with AI, then placed in your free time</Badge>}
          <ul aria-label="Proposed focus blocks" className="max-h-96 space-y-1 overflow-y-auto">
            {plan.blocks.map((b) => {
              const s = wall(b.startsAt, zone);
              return (
                <li key={b.taskId} className="flex items-start gap-3 rounded-md border border-border p-2">
                  <Checkbox
                    id={`focus-${b.taskId}`}
                    className="mt-0.5"
                    checked={kept.has(b.taskId)}
                    onCheckedChange={(v) =>
                      setKept((k) => {
                        const n = new Set(k);
                        if (v === true) n.add(b.taskId);
                        else n.delete(b.taskId);
                        return n;
                      })
                    }
                  />
                  <label htmlFor={`focus-${b.taskId}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {b.key} {b.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {dayLabel(s.key, { weekday: 'short', day: 'numeric', month: 'short' })}, {timeIn(b.startsAt, zone)} – {timeIn(b.endsAt, zone)}
                    </span>
                    {b.reason && <span className="block text-xs text-body">{b.reason}</span>}
                  </label>
                </li>
              );
            })}
          </ul>
          {plan.unplaced.length > 0 && <p className="text-xs text-muted-foreground">No free time left for {plan.unplaced.join(', ')}.</p>}
        </>
      )}
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => void add()} disabled={busy || !plan || kept.size === 0}>
          Add to calendar
        </Button>
      </DialogFooter>
    </div>
  );
}

// ---- Settings ----------------------------------------------------------------------------------

/** Week start, weekends, working hours and a second zone (this browser); your time zone (your profile, everywhere). */
export function CalendarSettings({
  open,
  prefs,
  onPrefs,
  zone,
  onClose,
}: {
  open: boolean;
  prefs: CalendarPrefs;
  onPrefs: (p: Partial<CalendarPrefs>) => void;
  zone: string;
  onClose: () => void;
}) {
  const session = useOptionalSession(); // absent in the gallery and component tests
  const [mine, setMine] = useState(zone);
  const [busy, setBusy] = useState(false);
  const zones = allZones();
  const hours = Array.from({ length: 25 }, (_, h) => ({ value: String(h), label: h === 24 ? 'Midnight' : hourLabel(h) }));
  useEffect(() => setMine(zone), [zone, open]);

  async function saveZone(v: string) {
    setMine(v);
    setBusy(true);
    try {
      await saveTimeZone(v === browserZone() ? '' : v);
      await session?.refresh();
      toast('Time zone saved.');
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Calendar settings</DialogTitle>
          <DialogDescription>Your time zone applies everywhere you sign in; the rest is kept in this browser.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field id="cs-zone" label="Your time zone">
            <Dropdown id="cs-zone" value={mine} disabled={busy} onChange={(v) => void saveZone(v)} options={zones.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))} />
          </Field>
          <Field id="cs-second" label="Second time zone (shown beside the hours)">
            <Dropdown
              id="cs-second"
              value={prefs.secondZone}
              onChange={(v) => onPrefs({ secondZone: v })}
              options={[{ value: '', label: 'None' }, ...zones.filter((z) => z !== zone).map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))]}
            />
          </Field>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">Week starts on</p>
            <Segmented
              label="Week starts on"
              value={String(prefs.weekStart)}
              onChange={(v) => onPrefs({ weekStart: v === '0' ? 0 : 1 })}
              options={[
                { value: '1', label: 'Monday' },
                { value: '0', label: 'Sunday' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field id="cs-start" label="Working hours start">
              <Dropdown id="cs-start" value={String(prefs.dayStart)} onChange={(v) => Number(v) < prefs.dayEnd && onPrefs({ dayStart: Number(v) })} options={hours.slice(0, 24)} />
            </Field>
            <Field id="cs-end" label="Working hours end">
              <Dropdown id="cs-end" value={String(prefs.dayEnd)} onChange={(v) => Number(v) > prefs.dayStart && onPrefs({ dayEnd: Number(v) })} options={hours.slice(1)} />
            </Field>
          </div>
          <CheckField id="cs-weekends" label="Show weekends in the week view">
            <Checkbox id="cs-weekends" checked={prefs.showWeekends} onCheckedChange={(v) => onPrefs({ showWeekends: v === true })} />
          </CheckField>
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- Shortcuts ---------------------------------------------------------------------------------

export const SHORTCUTS: [string, string][] = [
  ['D', 'Day'],
  ['W', 'Week'],
  ['M', 'Month'],
  ['A', 'Agenda'],
  ['T', 'Today'],
  ['J or N', 'Next'],
  ['K or P', 'Previous'],
  ['C', 'Create an event'],
  ['Esc', 'Close'],
  ['?', 'These shortcuts'],
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>They work when you aren&apos;t typing in a field.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {SHORTCUTS.map(([k, v]) => (
            <div key={k} className="contents">
              <dt>
                <kbd className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-xs">{k}</kbd>
              </dt>
              <dd className="text-body">{v}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
