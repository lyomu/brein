'use client';

import { useMemo, useState } from 'react';
import { Button, Card, EmptyState, Icon } from '@company-brain/design-system';

import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, unwrap, type Member } from '@/lib/api';
import { sampleLocations, sampleMembers } from '@/lib/sample-data';
import { useData } from '@/lib/use-data';

import { PersonAvatar } from './person-avatar';

type Node = { member: Member; reports: Node[] };

/** Builds the reporting tree. People with no (active) manager are at the top. */
export function buildOrgTree(members: Member[]): Node[] {
  const people = members.filter((m) => m.kind === 'member' && m.status === 'active');
  const byId = new Map(people.map((m) => [m.membershipId, { member: m, reports: [] as Node[] }]));
  const roots: Node[] = [];
  for (const node of byId.values()) {
    const manager = node.member.managerId ? byId.get(node.member.managerId) : undefined;
    (manager ? manager.reports : roots).push(node);
  }
  const sort = (nodes: Node[]) => {
    nodes.sort((a, b) => a.member.name.localeCompare(b.member.name));
    nodes.forEach((n) => sort(n.reports));
  };
  sort(roots);
  return roots;
}

function countAll(node: Node): number {
  return node.reports.reduce((sum, r) => sum + 1 + countAll(r), 0);
}

/** People → Org chart: who reports to whom. */
export function OrgChart() {
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const locations = useData('locations', () => unwrap(client.GET('/api/v1/locations')), sampleLocations);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const tree = useMemo(() => buildOrgTree(members.data ?? []), [members.data]);
  const placeName = useMemo(() => new Map((locations.data ?? []).map((l) => [l.id, l.name])), [locations.data]);
  const anyLines = (members.data ?? []).some((m) => m.managerId);

  function toggle(id: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function renderNode(node: Node) {
    const m = node.member;
    const open = !collapsed.has(m.membershipId);
    const total = countAll(node);
    const subtitle = [m.jobTitle, m.locationId ? placeName.get(m.locationId) : null].filter(Boolean).join(' · ');
    return (
      <li key={m.membershipId}>
        <div className="flex items-center gap-2 py-1">
          {node.reports.length > 0 ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-expanded={open}
              aria-label={`${open ? 'Hide' : 'Show'} ${m.name}’s team`}
              onClick={() => toggle(m.membershipId)}
            >
              <Icon name={open ? 'expand_more' : 'chevron_right'} size={18} />
            </Button>
          ) : (
            <span className="size-8 shrink-0" aria-hidden />
          )}
          <div className="flex min-w-0 flex-1 items-center gap-3 rounded-lg border border-border bg-card px-3 py-2">
            <PersonAvatar membershipId={m.membershipId} name={m.name} size="md" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{m.name}</p>
              {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
            </div>
            {total > 0 && (
              <span className="shrink-0 text-xs text-muted-foreground">
                {node.reports.length} direct{total > node.reports.length ? ` · ${total} in total` : ''}
              </span>
            )}
          </div>
        </div>
        {open && node.reports.length > 0 && (
          <ul className="ml-4 border-l border-border pl-4" aria-label={`Reports to ${m.name}`}>
            {node.reports.map((r) => renderNode(r))}
          </ul>
        )}
      </li>
    );
  }

  return (
    <PageContainer>
      <PageHeader title="Org chart" description="Who reports to whom. Set managers from Administration → Members." />
      {members.error && (
        <p role="alert" className="text-sm text-destructive">
          {members.error}
        </p>
      )}
      {members.data && !anyLines ? (
        <EmptyState
          icon="account_tree"
          title="No reporting lines yet"
          description="Once people have managers on their profiles, the chart builds itself."
        />
      ) : (
        <Card padding="lg">
          <ul aria-label="Org chart">{tree.map((n) => renderNode(n))}</ul>
        </Card>
      )}
    </PageContainer>
  );
}
