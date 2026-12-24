'use client';

import { useEffect, useState } from 'react';
import { Button, Card, CardDescription, CardHeader, Field, Heading, Input, toast } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { ProfileFields, profileValue, saveProfile } from '@/components/people/profile-dialog';
import { client, errorMessage, unwrap } from '@/lib/api';
import { sampleDepartments, sampleLocations, sampleMembers } from '@/lib/sample-data';
import { useMe, useSession } from '@/lib/session';
import { useData } from '@/lib/use-data';


/** Account → Profile: your name (every workspace) and your profile in this one. */
export function ProfileSettings() {
  const me = useMe();
  const { refresh } = useSession();
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const departments = useData('departments', () => unwrap(client.GET('/api/v1/departments')), sampleDepartments);
  const locations = useData('locations', () => unwrap(client.GET('/api/v1/locations')), sampleLocations);
  const mine = members.data?.find((m) => m.membershipId === me.user.membershipId);

  const [name, setName] = useState(me.user.name);
  const [value, setValue] = useState(mine ? profileValue(mine) : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mine && !value) setValue(profileValue(mine));
  }, [mine, value]);

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          if (name.trim() !== me.user.name) await unwrap(client.PATCH('/api/v1/auth/me', { body: { name: name.trim() } }));
          if (mine && value) await saveProfile(mine.membershipId, value);
          await refresh();
          void members.reload();
          toast.success('Profile saved.');
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Card>
        <CardHeader>
          <Heading size="section">Your name</Heading>
          <CardDescription>Used in every workspace you belong to.</CardDescription>
        </CardHeader>
        <Field id="profile-name" label="Name">
          <Input id="profile-name" required maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </Card>
      {mine && value && mine.kind === 'member' && (
        <Card>
          <CardHeader>
            <Heading size="section">In {me.tenant.name}</Heading>
            <CardDescription>Shown in the directory and the org chart.</CardDescription>
          </CardHeader>
          <div className="space-y-4">
            <ProfileFields
              idPrefix="profile"
              member={mine}
              members={members.data ?? []}
              departments={departments.data ?? []}
              locations={locations.data ?? []}
              canManage={false}
              value={value}
              onChange={setValue}
            />
          </div>
        </Card>
      )}
      <FormError message={error} />
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Save profile'}
      </Button>
    </form>
  );
}
