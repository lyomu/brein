'use client';

import { useMemo, useState } from 'react';
import { Checkbox, Combobox, Icon, Input, cn, type ComboboxOption } from '@company-brain/design-system';

import { PersonAvatar } from './person-avatar';

/** Someone who can be picked. */
export interface PickablePerson {
  membershipId: string;
  name: string;
  /** A second line, such as a job title or team. */
  subtitle?: string | null;
  photoFileId?: string | null;
  /** Why this person can't be picked; shown instead of the checkbox. */
  disabledReason?: string | null;
}

/** Workspace members as pickable people, with their job title as the second line. */
export function asPickable(members: readonly { membershipId: string; name: string; jobTitle?: string | null; photoFileId?: string | null }[]): PickablePerson[] {
  return members.map((m) => ({ membershipId: m.membershipId, name: m.name, subtitle: m.jobTitle ?? null, photoFileId: m.photoFileId ?? null }));
}

export interface PeoplePickerProps {
  picked: readonly string[];
  onChange: (ids: string[]) => void;
  exclude?: readonly string[];
  /** Who can be picked. */
  people: readonly PickablePerson[];
  /** The signed-in person, marked "you". */
  meId?: string;
  /** Focus the search box when shown. On by default, for pickers that open in their own dialog. */
  autoFocus?: boolean;
  searchPlaceholder?: string;
  /** Names the list for screen readers when there are several on a screen. */
  label?: string;
  /** Tallest the list grows before it scrolls. */
  maxHeight?: 'sm' | 'md';
  /** What to say when there's nobody to pick at all. */
  emptyText?: string;
}

const matches = (p: PickablePerson, words: string) =>
  !words || p.name.toLowerCase().includes(words) || (p.subtitle ?? '').toLowerCase().includes(words);

/**
 * The one way to pick several people (ADR 0039 update): search, a row per person with their photo and
 * presence, a checkbox on the right, and the people chosen as tags that can be taken off again.
 */
export function PeoplePicker({
  picked,
  onChange,
  exclude = [],
  people: all,
  meId,
  autoFocus = true,
  searchPlaceholder = 'Search people',
  label = 'People',
  maxHeight = 'md',
  emptyText = 'Everyone is already here.',
}: PeoplePickerProps) {
  const [q, setQ] = useState('');
  const others = all.filter((p) => !exclude.includes(p.membershipId));
  const words = q.trim().toLowerCase();
  const shown = others.filter((p) => matches(p, words));
  const chosen = others.filter((p) => picked.includes(p.membershipId));
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <div className="space-y-3">
      {others.length > 6 || words ? (
        <Input aria-label={searchPlaceholder} placeholder={searchPlaceholder} value={q} autoFocus={autoFocus} onChange={(e) => setQ(e.target.value)} />
      ) : null}
      {chosen.length > 0 && (
        <ul aria-label={`${label}: picked`} className="flex flex-wrap gap-2">
          {chosen.map((p) => (
            <li key={p.membershipId}>
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                onClick={() => toggle(p.membershipId)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-primary-subtle py-0.5 pl-0.5 pr-2 text-xs font-medium text-primary-subtle-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <PersonAvatar membershipId={p.membershipId} name={p.name} photoFileId={p.photoFileId} size="sm" presence={false} />
                {p.name} <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ul aria-label={label} className={cn('-mx-2 overflow-y-auto', maxHeight === 'sm' ? 'max-h-48' : 'max-h-72')}>
        {shown.map((p) => {
          const off = !!p.disabledReason;
          return (
            <li key={p.membershipId}>
              <label
                className={cn(
                  'flex min-h-11 items-center gap-3 rounded-md px-2 py-1.5 text-sm text-foreground',
                  off ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-muted',
                )}
              >
                <PersonAvatar membershipId={p.membershipId} name={p.name} photoFileId={p.photoFileId} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {p.name}
                    {p.membershipId === meId && <span className="text-muted-foreground"> (you)</span>}
                  </span>
                  {(p.subtitle || off) && <span className="block truncate text-xs text-muted-foreground">{off ? p.disabledReason : p.subtitle}</span>}
                </span>
                <Checkbox aria-label={p.name} disabled={off} checked={picked.includes(p.membershipId)} onCheckedChange={() => toggle(p.membershipId)} />
              </label>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">{others.length === 0 ? emptyText : 'Nobody matches.'}</li>}
      </ul>
    </div>
  );
}

export interface PersonSelectProps {
  id?: string;
  value: string;
  onChange: (membershipId: string) => void;
  people: readonly PickablePerson[];
  meId?: string;
  /** Offers "Nobody" (an empty value) first, with this label. */
  noneLabel?: string;
  placeholder?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
}

/** The one way to pick a single person, such as an owner or a lead: the same rows as PeoplePicker, in a dropdown with search. */
export function PersonSelect({ id, value, onChange, people, meId, noneLabel, placeholder = 'Choose someone', size, disabled, className, ...aria }: PersonSelectProps) {
  const options = useMemo<ComboboxOption[]>(() => {
    const list: ComboboxOption[] = people.map((p) => ({
      value: p.membershipId,
      label: p.membershipId === meId ? `${p.name} (you)` : p.name,
      hint: p.disabledReason ?? p.subtitle ?? undefined,
      disabled: !!p.disabledReason,
      keywords: p.subtitle ? [p.subtitle] : undefined,
      leading: <PersonAvatar membershipId={p.membershipId} name={p.name} photoFileId={p.photoFileId} size="sm" presence={false} />,
    }));
    // The one fixed "nobody" choice carries the empty value.
    return noneLabel ? [{ label: noneLabel, value: '' }, ...list] : list;
  }, [people, meId, noneLabel]);
  return (
    <Combobox
      id={id}
      value={value}
      onChange={onChange}
      options={options}
      placeholder={placeholder}
      searchPlaceholder="Search people"
      emptyText="Nobody matches."
      size={size}
      disabled={disabled}
      className={className}
      {...aria}
    />
  );
}
