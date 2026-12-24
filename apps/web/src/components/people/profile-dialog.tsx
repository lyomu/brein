'use client';

import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { client, errorMessage, unwrap, type Department, type Location, type Member } from '@/lib/api';

/** Radix Select can't hold an empty value, so "nobody / none" uses this. */
export const NONE = '__none';
const fromSelect = (v: string) => (v === NONE ? null : v);

export function ProfileFields({
  idPrefix,
  member,
  members,
  departments,
  locations,
  canManage,
  value,
  onChange,
}: {
  idPrefix: string;
  member: Member;
  members: Member[];
  departments: Department[];
  locations: Location[];
  canManage: boolean;
  value: { jobTitle: string; departmentId: string; managerId: string; locationId: string };
  onChange: (v: { jobTitle: string; departmentId: string; managerId: string; locationId: string }) => void;
}) {
  const managers = members.filter((m) => m.kind === 'member' && m.status === 'active' && m.membershipId !== member.membershipId);
  const lockedHint = canManage ? undefined : 'Ask an admin to change this.';
  return (
    <>
      <Field id={`${idPrefix}-title`} label="Job title">
        <Input
          id={`${idPrefix}-title`}
          maxLength={120}
          value={value.jobTitle}
          onChange={(e) => onChange({ ...value, jobTitle: e.target.value })}
        />
      </Field>
      <Field id={`${idPrefix}-department`} label="Department" hint={lockedHint}>
        <Select value={value.departmentId} disabled={!canManage} onValueChange={(v) => onChange({ ...value, departmentId: v })}>
          <SelectTrigger id={`${idPrefix}-department`} aria-describedby={lockedHint ? `${idPrefix}-department-hint` : undefined}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No department</SelectItem>
            {departments.map((d) => (
              <SelectItem key={d.id} value={d.id}>
                {d.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field id={`${idPrefix}-manager`} label="Manager" hint={lockedHint}>
        <Select value={value.managerId} disabled={!canManage} onValueChange={(v) => onChange({ ...value, managerId: v })}>
          <SelectTrigger id={`${idPrefix}-manager`} aria-describedby={lockedHint ? `${idPrefix}-manager-hint` : undefined}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No manager</SelectItem>
            {managers.map((m) => (
              <SelectItem key={m.membershipId} value={m.membershipId}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field id={`${idPrefix}-location`} label="Location">
        <Select value={value.locationId} onValueChange={(v) => onChange({ ...value, locationId: v })}>
          <SelectTrigger id={`${idPrefix}-location`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No location</SelectItem>
            {locations.map((l) => (
              <SelectItem key={l.id} value={l.id}>
                {l.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </>
  );
}

export function profileValue(m: Member) {
  return {
    jobTitle: m.jobTitle ?? '',
    departmentId: m.departmentId ?? NONE,
    managerId: m.managerId ?? NONE,
    locationId: m.locationId ?? NONE,
  };
}

export async function saveProfile(membershipId: string, v: ReturnType<typeof profileValue>) {
  return unwrap(
    client.PUT('/api/v1/members/{membershipId}/profile', {
      params: { path: { membershipId } },
      body: {
        jobTitle: v.jobTitle.trim() || null,
        departmentId: fromSelect(v.departmentId),
        managerId: fromSelect(v.managerId),
        locationId: fromSelect(v.locationId),
      },
    }),
  );
}

/** Admins editing someone's job title, department, manager and location. */
export function EditProfileDialog({
  member,
  members,
  departments,
  locations,
  onClose,
  onSaved,
}: {
  member: Member | null;
  members: Member[];
  departments: Department[];
  locations: Location[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(() => (member ? profileValue(member) : null));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setValue(member ? profileValue(member) : null);
    setError(null);
  }, [member]);

  return (
    <Dialog open={!!member} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Edit {member?.name}’s profile</DialogTitle>
          <DialogDescription>Shown in the directory and the org chart.</DialogDescription>
        </DialogHeader>
        {member && value && (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                await saveProfile(member.membershipId, value);
                toast.success('Profile saved.');
                onSaved();
                onClose();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <ProfileFields
              idPrefix="edit-profile"
              member={member}
              members={members}
              departments={departments}
              locations={locations}
              canManage
              value={value}
              onChange={setValue}
            />
            <FormError message={error} />
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
