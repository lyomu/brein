'use client';

import { useMemo, useState } from 'react';
import { Badge, EmptyState, Input } from '@company-brain/design-system';

import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, unwrap } from '@/lib/api';
import { useOnlineCount } from '@/lib/realtime';
import { sampleMembers } from '@/lib/sample-data';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';

/** Everyone in the workspace, with who's online now. */
export function Directory() {
  const { data, error } = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const [query, setQuery] = useState('');
  const online = useOnlineCount();

  const people = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data ?? []).filter((m) => !q || m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q));
  }, [data, query]);

  return (
    <PageContainer>
      <PageHeader
        title="Directory"
        description={data ? `${data.length} people · ${online} online now` : 'Everyone in your workspace.'}
        actions={
          <Input
            type="search"
            placeholder="Search people"
            aria-label="Search people"
            className="w-56"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        }
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {data && people.length === 0 && <EmptyState icon="group" title="No one matches" description="Try another name or email." />}
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="People">
        {people.map((m) => (
          <li key={m.membershipId} className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
            <PersonAvatar membershipId={m.membershipId} name={m.name} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{m.name}</p>
              <p className="truncate text-xs text-muted-foreground">{m.jobTitle ?? m.email}</p>
            </div>
            {m.kind === 'guest' && <Badge variant="neutral">Guest</Badge>}
          </li>
        ))}
      </ul>
    </PageContainer>
  );
}
