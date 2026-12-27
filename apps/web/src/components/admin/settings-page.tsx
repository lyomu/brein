'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Card, Dropdown, Field, Icon, Input, Page, Section, toast } from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';
import { getRoles, type RoleView } from '@/lib/access';
import { sampleLocations } from '@/lib/sample-data';
import { useSession } from '@/lib/session';
import { useData } from '@/lib/use-data';
import {
  WEEKDAYS,
  getWorkspaceSettings,
  logoUrl,
  removeLogo,
  sampleGeneral,
  saveWorkspaceSettings,
  uploadLogo,
  type WorkspaceGeneral,
} from '@/lib/workspace';
import { TimeZonePicker } from '@/components/time-zone-picker';

import { CurrencySection } from './currency-section';
import { NumberingSection } from './numbering-section';

const WEEK_STARTS = [
  { value: 'mon', label: 'Monday' },
  { value: 'sun', label: 'Sunday' },
  { value: 'sat', label: 'Saturday' },
];

const LANGUAGES = [
  { value: 'en-GB', label: 'English (UK)' },
  { value: 'en-US', label: 'English (US)' },
];

/** Administration → Workspace settings: name and logo, time and calendar, and what new people start with (ADR 0033 update). */
export function SettingsPage() {
  const { refresh } = useSession();
  const loaded = useData('workspace-settings', getWorkspaceSettings, sampleGeneral);
  const locations = useData('locations', () => unwrap(client.GET('/api/v1/locations')), sampleLocations);
  const [roles, setRoles] = useState<RoleView[]>([]);
  const [form, setForm] = useState<WorkspaceGeneral>(sampleGeneral);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { if (loaded.data) setForm(loaded.data); }, [loaded.data]);
  useEffect(() => {
    getRoles().then(setRoles).catch(() => undefined);
  }, []);

  const canEdit = form.canEdit;
  const set = <K extends keyof WorkspaceGeneral>(k: K, v: WorkspaceGeneral[K]) => setForm((f) => ({ ...f, [k]: v }));
  const dirty = JSON.stringify(form) !== JSON.stringify(loaded.data);

  async function save() {
    setSaving(true);
    try {
      const saved = await saveWorkspaceSettings({
        name: form.name, timeZone: form.timeZone, weekStart: form.weekStart, workingDays: form.workingDays, dayStart: form.dayStart,
        dayEnd: form.dayEnd, defaultRole: form.defaultRole, defaultLocationId: form.defaultLocationId ?? undefined, defaultLanguage: form.defaultLanguage,
      });
      setForm(saved);
      loaded.reload();
      void refresh(); // the name in the workspace menu
      toast.success('Workspace settings saved.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function pickLogo(f: File | undefined) {
    if (!f) return;
    setUploading(true);
    try {
      setForm(await uploadLogo(f));
      loaded.reload();
      toast.success('Logo updated.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
      if (file.current) file.current.value = '';
    }
  }

  function toggleDay(day: number) {
    const has = form.workingDays.includes(day);
    if (has && form.workingDays.length === 1) return;
    set('workingDays', has ? form.workingDays.filter((d) => d !== day) : [...form.workingDays, day].sort());
  }

  const roleOptions = roles.filter((r) => r.key !== 'owner' && r.key !== 'guest').map((r) => ({ value: r.key, label: r.name }));
  if (!roleOptions.some((o) => o.value === form.defaultRole)) roleOptions.unshift({ value: form.defaultRole, label: form.defaultRole });

  return (
    <Page
      title="Workspace settings"
      description="The workspace's name and logo, working week, currency, what new people start with, and how documents are numbered."
      actions={
        canEdit && (
          <Button onClick={() => void save()} disabled={!dirty || saving} loading={saving}>
            Save changes
          </Button>
        )
      }
    >
      <div className="max-w-3xl space-y-6">
        {!canEdit && <p className="text-sm text-muted-foreground">Only owners and admins can change these settings.</p>}

        <Section title="Name and logo">
          <Card className="space-y-4 p-4">
            <Field id="ws-name" label="Workspace name">
              <Input id="ws-name" value={form.name} maxLength={80} disabled={!canEdit} onChange={(e) => set('name', e.target.value)} />
            </Field>
            <p className="text-xs text-muted-foreground">
              Address: <span className="font-mono">{form.slug}</span>. Only Company Brain support can change the address.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex size-16 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted">
                {form.hasLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- served by the API, sized here
                  <img src={logoUrl(form.logoVersion)} alt="Workspace logo" className="size-full object-contain" />
                ) : (
                  <Icon name="image" size={24} className="text-muted-foreground" />
                )}
              </div>
              {canEdit && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={file}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    id="ws-logo"
                    aria-label="Upload a logo"
                    onChange={(e) => void pickLogo(e.target.files?.[0])}
                  />
                  <Button variant="outline" size="sm" loading={uploading} onClick={() => file.current?.click()}>
                    {form.hasLogo ? 'Change logo' : 'Upload logo'}
                  </Button>
                  {form.hasLogo && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        void removeLogo()
                          .then((g) => {
                            setForm(g);
                            loaded.reload();
                          })
                          .catch((e) => toast.error(errorMessage(e)))
                      }
                    >
                      Remove
                    </Button>
                  )}
                  <p className="w-full text-xs text-muted-foreground">PNG, JPEG or WebP, up to 256 KB. Square works best.</p>
                </div>
              )}
            </div>
          </Card>
        </Section>

        <Section title="Time and calendar" description="Used for new people, the calendar's working hours and day-load bars, and schedules.">
          <Card className="grid gap-4 p-4 sm:grid-cols-2">
            <Field id="ws-zone" label="Default time zone">
              <TimeZonePicker id="ws-zone" aria-label="Default time zone" value={form.timeZone} disabled={!canEdit} onChange={(v) => set('timeZone', v)} />
            </Field>
            <Field id="ws-week" label="The week starts on">
              <Dropdown id="ws-week" aria-label="The week starts on" value={form.weekStart} disabled={!canEdit} options={WEEK_STARTS}
                onChange={(v) => set('weekStart', v as WorkspaceGeneral['weekStart'])} />
            </Field>
            <fieldset className="sm:col-span-2">
              <legend className="mb-2 text-sm font-medium text-foreground">Working days</legend>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((d) => {
                  const on = form.workingDays.includes(d.value);
                  return (
                    <Button key={d.value} type="button" size="sm" variant={on ? 'primary' : 'secondary'} aria-pressed={on} disabled={!canEdit}
                      onClick={() => toggleDay(d.value)} aria-label={d.label}>
                      {d.short}
                    </Button>
                  );
                })}
              </div>
            </fieldset>
            <Field id="ws-start" label="Working day starts">
              <Input id="ws-start" type="time" value={form.dayStart} disabled={!canEdit} onChange={(e) => set('dayStart', e.target.value)} />
            </Field>
            <Field id="ws-end" label="Working day ends">
              <Input id="ws-end" type="time" value={form.dayEnd} disabled={!canEdit} onChange={(e) => set('dayEnd', e.target.value)} />
            </Field>
          </Card>
        </Section>

        <CurrencySection />

        <Section title="Defaults for new people" description="What an invitation starts with, unless the person inviting chooses otherwise.">
          <Card className="grid gap-4 p-4 sm:grid-cols-2">
            <Field id="ws-role" label="Role">
              <Dropdown id="ws-role" aria-label="Role" value={form.defaultRole} disabled={!canEdit} options={roleOptions} onChange={(v) => set('defaultRole', v)} />
            </Field>
            <Field id="ws-location" label="Location">
              <Dropdown id="ws-location" aria-label="Location" value={form.defaultLocationId ?? ''} disabled={!canEdit}
                options={[{ value: '', label: 'None' }, ...(locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))]}
                onChange={(v) => set('defaultLocationId', v || undefined)} />
            </Field>
            <Field id="ws-language" label="Language and date format" hint="Kept for new people. The app is in English for now.">
              <Dropdown id="ws-language" aria-label="Language and date format" value={form.defaultLanguage} disabled={!canEdit} options={LANGUAGES}
                onChange={(v) => set('defaultLanguage', v as WorkspaceGeneral['defaultLanguage'])} />
            </Field>
          </Card>
        </Section>

        <NumberingSection canEdit={canEdit} />
      </div>
    </Page>
  );
}
