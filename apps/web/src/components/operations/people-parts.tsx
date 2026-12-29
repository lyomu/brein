'use client';

import Link from '@/lib/nav';
import { Icon, TabNav, TabNavItem } from '@company-brain/design-system';

export type PeopleTab = 'leave' | 'reviews' | 'one-on-ones' | 'onboarding';

const TABS: { id: PeopleTab; label: string }[] = [
  { id: 'leave', label: 'Leave' },
  { id: 'reviews', label: 'Reviews' },
  { id: 'one-on-ones', label: 'One-to-ones' },
  { id: 'onboarding', label: 'Onboarding and offboarding' },
];

/** The People operations sections, each a page of its own so Back and links work. */
export function PeopleTabs({ current }: { current: PeopleTab }) {
  return (
    <TabNav label="People operations">
      {TABS.map((t) => (
        <TabNavItem key={t.id} current={t.id === current}><Link href={`/operations/people/${t.id}`}>{t.label}</Link></TabNavItem>
      ))}
    </TabNav>
  );
}

/** Today as YYYY-MM-DD in the browser's own time zone. */
export const today = () => new Date().toLocaleDateString('en-CA');

/** A date a number of days from another, as YYYY-MM-DD. */
export function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('en-CA');
}

export const NEW = <Icon name="add" size={16} />;

export const RATINGS = ['Well below what is needed', 'Below what is needed', 'Does the job well', 'Better than expected', 'Outstanding'].map((label, i) => ({ value: String(i + 1), label }));
