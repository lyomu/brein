'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Badge, Button, EmptyState, Icon, Input } from '@company-brain/design-system';

import { useCreate } from '@/components/shell/create';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, unwrap } from '@/lib/api';
import { useOnlineCount } from '@/lib/realtime';
import { sampleLocations, sampleMembers } from '@/lib/sample-data';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';

/** Everyone in the workspace, with who's online now. */
export function Directory() {
  const me = useMe();
  const create = useCreate();
  const { data, error } = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  // Search results link here with ?q=, so the list opens already narrowed.
  const linked = useSearchParams().get('q') ?? '';
  const [query, setQuery] = useState(linked);
  useEffect(() => setQuery(linked), [linked]);
  const online = useOnlineCount();
  const locations = useData('locations', () => unwrap(client.GET('/api/v1/locations')), sampleLocations);
  const placeName = useMemo(() => new Map((locations.data ?? []).map((l) => [l.id, l.name])), [locations.data]);

  const people = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data ?? []).filter((m) => {
      if (!q) return true;
      const place = m.locationId ? placeName.get(m.locationId) : undefined;
      return [m.name, m.email, m.jobTitle, place].some((v) => v?.toLowerCase().includes(q));
    });
  }, [data, query, placeName]);

  return (
    <PageContainer>
      <PageHeader
        title="Directory"
        description={data ? `${data.length} people · ${online} online now` : 'Everyone in your workspace.'}
        actions={
          <>
          <Input
            type="search"
            placeholder="Search people"
            aria-label="Search people"
            className="w-56"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {can(me, 'members.invite') && <Button size="sm" onClick={create.invite}><Icon name="person_add" size={16} /> Invite people</Button>}
          </>
        }
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {data && people.length === 0 && <EmptyState icon="group" title="No one matches" description="Try a name, email, job title or place." />}
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="People">
        {people.map((m) => (
          <li key={m.membershipId} className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
            <PersonAvatar membershipId={m.membershipId} name={m.name} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{m.name}</p>
              <p className="truncate text-xs text-muted-foreground">{m.jobTitle ?? m.email}</p>
              {m.locationId && placeName.get(m.locationId) && (
                <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                  <Icon name="location_on" size={14} /> {placeName.get(m.locationId)}
                </p>
              )}
            </div>
            {m.kind === 'guest' && <Badge variant="neutral">Guest</Badge>}
            {m.status === 'deactivated' && <Badge variant="warning">Deactivated</Badge>}
          </li>
        ))}
      </ul>
    </PageContainer>
  );
}
