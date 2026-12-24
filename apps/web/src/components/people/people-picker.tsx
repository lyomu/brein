'use client';

import { useState } from 'react';
import { Checkbox, Icon, Input } from '@company-brain/design-system';

import { PersonAvatar } from './person-avatar';

export interface PeoplePickerProps {
  picked: readonly string[];
  onChange: (ids: string[]) => void;
  exclude?: readonly string[];
  /** Who can be picked. */
  people: readonly { membershipId: string; name: string }[];
}

/** Picks several people: search, tick, and see who is chosen as tags that can be taken off again. */
export function PeoplePicker({ picked, onChange, exclude = [], people: all }: PeoplePickerProps) {
  const [q, setQ] = useState('');
  const others = all.filter((p) => !exclude.includes(p.membershipId));
  const words = q.trim().toLowerCase();
  const shown = others.filter((p) => !words || p.name.toLowerCase().includes(words));
  const chosen = others.filter((p) => picked.includes(p.membershipId));
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <div className="space-y-3">
      <Input aria-label="Search people" placeholder="Search people" value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
      {chosen.length > 0 && (
        <ul aria-label="Picked" className="flex flex-wrap gap-2">
          {chosen.map((p) => (
            <li key={p.membershipId}>
              <button
                type="button"
                aria-label={`Remove ${p.name}`}
                onClick={() => toggle(p.membershipId)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-primary-subtle py-1 pl-3 pr-2 text-xs font-medium text-primary-subtle-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {p.name} <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ul aria-label="People" className="-mx-2 max-h-72 overflow-y-auto">
        {shown.map((p) => (
          <li key={p.membershipId}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-muted">
              <PersonAvatar membershipId={p.membershipId} name={p.name} size="sm" />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <Checkbox aria-label={p.name} checked={picked.includes(p.membershipId)} onCheckedChange={() => toggle(p.membershipId)} />
            </label>
          </li>
        ))}
        {shown.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">{others.length === 0 ? 'Everyone is already here.' : 'Nobody matches.'}</li>}
      </ul>
    </div>
  );
}
