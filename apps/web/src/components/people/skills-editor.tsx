'use client';

import { useState } from 'react';
import { Badge, Button, Icon, toast } from '@company-brain/design-system';

import { Picker, type PickOption } from '@/components/work/task-pickers';
import { client, errorMessage, unwrap } from '@/lib/api';
import { SKILL_LEVELS, skillLevelLabel, type PersonSkill, type SkillOption } from '@/lib/people';
import { useData } from '@/lib/use-data';

/** Someone's skills with levels. People add skills to themselves; a name nobody has used yet becomes a new skill. */
export function SkillsEditor({ membershipId, skills, editable, onSaved }: {
  membershipId: string;
  skills: PersonSkill[];
  editable: boolean;
  onSaved: (skills: PersonSkill[]) => void;
}) {
  const options = useData<SkillOption[]>(editable ? 'skills' : null, () => unwrap(client.GET('/api/v1/skills')), []);
  const [busy, setBusy] = useState(false);

  async function save(next: { name: string; level: number }[]) {
    setBusy(true);
    try {
      const saved = await unwrap(client.PUT('/api/v1/people/{membershipId}/skills', { params: { path: { membershipId } }, body: { skills: next } }));
      onSaved(saved);
      void options.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const current = skills.map((s) => ({ name: s.name, level: s.level }));
  const have = new Set(skills.map((s) => s.name.toLowerCase()));
  const pick: PickOption[] = (options.data ?? [])
    .filter((o) => !have.has(o.name.toLowerCase()))
    .map((o) => ({ value: o.name, label: o.name, icon: 'psychology', hint: o.people === 1 ? '1 person' : `${o.people} people` }));

  return (
    <div className="space-y-2">
      {skills.length === 0 && <p className="text-sm text-muted-foreground">{editable ? 'Add what you know, so people can find you.' : 'No skills added yet.'}</p>}
      <ul className="flex flex-wrap gap-2" aria-label="Skills">
        {skills.map((s) => (
          <li key={s.skillId} className="flex items-center gap-1 rounded-full border border-border bg-card py-0.5 pr-1 pl-3 text-sm">
            <span className="text-foreground">{s.name}</span>
            {editable ? (
              <label className="sr-only" htmlFor={`skill-level-${s.skillId}`}>Level for {s.name}</label>
            ) : null}
            {editable ? (
              <select
                id={`skill-level-${s.skillId}`}
                className="rounded-full bg-secondary px-2 py-0.5 text-xs text-body"
                value={s.level}
                disabled={busy}
                onChange={(e) => void save(current.map((c) => (c.name === s.name ? { ...c, level: Number(e.target.value) } : c)))}
              >
                {SKILL_LEVELS.map((l, i) => (
                  <option key={l} value={i + 1}>{l}</option>
                ))}
              </select>
            ) : (
              <Badge variant="neutral">{skillLevelLabel(s.level)}</Badge>
            )}
            {editable && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-6"
                aria-label={`Remove ${s.name}`}
                disabled={busy}
                onClick={() => void save(current.filter((c) => c.name !== s.name))}
              >
                <Icon name="close" size={14} />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <Picker
          label="Add a skill"
          options={pick}
          value={null}
          onChange={(name) => void save([...current, { name, level: 2 }])}
          onCreate={(text) => text.trim() && void save([...current, { name: text.trim(), level: 2 }])}
          disabled={busy || skills.length >= 50}
        >
          <span className="inline-flex items-center gap-1 text-sm text-primary">
            <Icon name="add" size={16} /> Add a skill
          </span>
        </Picker>
      )}
    </div>
  );
}
