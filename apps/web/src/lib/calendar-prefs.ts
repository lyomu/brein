'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** How this person likes the calendar, kept in this browser. Their time zone lives on their profile. */
export interface CalendarPrefs {
  weekStart: 0 | 1;
  dayStart: number;
  dayEnd: number;
  showWeekends: boolean;
  secondZone: string;
  hidden: string[];
  showTasks: boolean;
  showAway: boolean;
  showFocus: boolean;
  /** Colleagues whose busy times are laid over the team view. */
  people: string[];
}

const KEY = 'cb-calendar-prefs';
export const DEFAULT_PREFS: CalendarPrefs = {
  weekStart: 1,
  dayStart: 9,
  dayEnd: 17,
  showWeekends: true,
  secondZone: '',
  hidden: [],
  showTasks: true,
  showAway: true,
  showFocus: true,
  people: [],
};
const listeners = new Set<() => void>();
let memory: CalendarPrefs | null = null;
/** The workspace's working week (ADR 0033 update), used for anything this person hasn't set themselves. */
let base: CalendarPrefs = DEFAULT_PREFS;

/** Called once the workspace settings are known; a person's own choices still win. */
export function setWorkspaceCalendarDefaults(w: { weekStart: string; dayStart: string; dayEnd: string }) {
  const start = Number(w.dayStart.slice(0, 2));
  const end = Math.ceil(Number(w.dayEnd.slice(0, 2)) + Number(w.dayEnd.slice(3, 5)) / 60);
  const next: CalendarPrefs = {
    ...DEFAULT_PREFS,
    weekStart: w.weekStart === 'mon' ? 1 : 0,
    dayStart: Number.isInteger(start) && start < end ? start : DEFAULT_PREFS.dayStart,
    dayEnd: Number.isInteger(end) && end <= 24 && start < end ? end : DEFAULT_PREFS.dayEnd,
  };
  if (next.weekStart === base.weekStart && next.dayStart === base.dayStart && next.dayEnd === base.dayEnd) return;
  base = next;
  cache = { raw: null, value: base };
  listeners.forEach((l) => l());
}
let cache: { raw: string | null; value: CalendarPrefs } = { raw: null, value: DEFAULT_PREFS };

const hour = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 24 ? v : fallback);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 200) : []);

function read(): CalendarPrefs {
  if (memory) return memory;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    /* storage can be blocked; the defaults are fine */
  }
  if (raw === cache.raw && (raw !== null || cache.value === base)) return cache.value;
  let value = base;
  try {
    const p = raw ? (JSON.parse(raw) as Partial<CalendarPrefs>) : {};
    const dayStart = hour(p.dayStart, base.dayStart);
    const dayEnd = hour(p.dayEnd, base.dayEnd);
    value = {
      weekStart: p.weekStart === 0 ? 0 : p.weekStart === 1 ? 1 : base.weekStart,
      dayStart: dayEnd > dayStart ? dayStart : base.dayStart,
      dayEnd: dayEnd > dayStart ? dayEnd : base.dayEnd,
      showWeekends: p.showWeekends !== false,
      secondZone: typeof p.secondZone === 'string' ? p.secondZone : '',
      hidden: strings(p.hidden),
      showTasks: p.showTasks !== false,
      showAway: p.showAway !== false,
      showFocus: p.showFocus !== false,
      people: strings(p.people),
    };
  } catch {
    /* a damaged value falls back to the defaults */
  }
  cache = { raw, value };
  return value;
}

export function useCalendarPrefs(): [CalendarPrefs, (patch: Partial<CalendarPrefs>) => void] {
  const value = useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => void listeners.delete(notify);
    },
    read,
    () => DEFAULT_PREFS,
  );
  const update = useCallback((patch: Partial<CalendarPrefs>) => {
    const next = { ...read(), ...patch };
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
      memory = null;
    } catch {
      memory = next; // blocked storage: keep it for this visit
    }
    cache = { raw: null, value: next };
    listeners.forEach((l) => l());
  }, []);
  return [value, update];
}
