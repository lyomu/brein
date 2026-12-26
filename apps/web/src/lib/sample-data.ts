import type {
  Department,
  Inbox,
  Invitation,
  Location,
  Member,
  NotificationPreference,
  PlatformTenant,
  SearchResult,
  SearchType,
  Team,
  WikiPageNode,
} from './api';

/* Invented sample data for preview mode (pnpm dev:preview) only. */

const person = (
  i: number,
  name: string,
  email: string,
  roles: string[],
  kind: 'member' | 'guest' = 'member',
  extra: Partial<Member> = {},
): Member => ({
  membershipId: `m-${i}`,
  userId: `u-${i}`,
  name,
  email,
  kind,
  status: 'active',
  jobTitle: null,
  departmentId: null,
  managerId: null,
  locationId: null,
  teamIds: [],
  roles,
  ...extra,
});

export const sampleMembers: Member[] = [
  person(1, 'Alex Morgan', 'alex@acme.example', ['owner']),
  person(2, 'Amara Okafor', 'amara@acme.example', ['admin'], 'member', { jobTitle: 'Head of Operations', managerId: 'm-1', locationId: 'l-1' }),
  person(3, 'Tomás Herrera', 'tomas@acme.example', ['manager'], 'member', { jobTitle: 'Engineering Lead', managerId: 'm-1', locationId: 'l-2' }),
  person(4, 'Priya Raman', 'priya@acme.example', ['member'], 'member', { jobTitle: 'Engineer', managerId: 'm-3', locationId: 'l-2' }),
  person(5, 'Kofi Mensah', 'kofi@acme.example', ['member'], 'member', { jobTitle: 'Operations Analyst', managerId: 'm-2', locationId: 'l-1' }),
  person(6, 'Elif Demir', 'elif@partner.example', [], 'guest'),
];

export const sampleInvitations: Invitation[] = [
  {
    id: 'i-1',
    email: 'zainab@acme.example',
    kind: 'member',
    roleKey: 'member',
    invitedBy: 'Alex Morgan',
    status: 'pending',
    expiresAt: new Date(Date.now() + 6 * 86_400_000).toISOString(),
    createdAt: new Date().toISOString(),
  },
];

export const sampleDepartments: Department[] = [
  { id: 'd-1', organisationId: 'o-1', parentId: null, name: 'Engineering', members: 0 },
  { id: 'd-2', organisationId: 'o-1', parentId: 'd-1', name: 'Platform', members: 0 },
  { id: 'd-3', organisationId: 'o-1', parentId: null, name: 'Marketing', members: 0 },
];

export const sampleTeams: Team[] = [
  { id: 't-1', departmentId: 'd-2', name: 'Core API', memberIds: ['m-3', 'm-4'] },
  { id: 't-2', departmentId: 'd-3', name: 'Growth', memberIds: ['m-5'] },
];

export const sampleTenants: PlatformTenant[] = [
  { id: 'p-1', slug: 'acme', name: 'Acme Inc.', plan: 'trial', status: 'active', members: 6, createdAt: new Date().toISOString(), url: 'http://acme.localhost:3000' },
];

export const sampleLocations: Location[] = [
  { id: 'l-1', name: 'Nairobi office', timezone: 'Africa/Nairobi', members: 2 },
  { id: 'l-2', name: 'Remote', timezone: null, members: 2 },
];

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

export const sampleInbox: Inbox = {
  unread: 2,
  items: [
    { id: 'n-1', type: 'member.joined', title: 'Zainab Yusuf joined the workspace', body: 'Zainab Yusuf accepted an invitation as a member.', link: '/admin/members', actorId: 'm-7', actorName: 'Zainab Yusuf', createdAt: minutesAgo(4), readAt: null },
    { id: 'n-2', type: 'reporting.changed', title: 'Kofi Mensah now reports to you', body: null, link: '/people/org-chart', actorId: 'm-2', actorName: 'Amara Okafor', createdAt: minutesAgo(95), readAt: null },
    { id: 'n-3', type: 'team.added', title: 'You’ve been added to Platform', body: null, link: '/people/teams', actorId: 'm-3', actorName: 'Tomás Herrera', createdAt: minutesAgo(60 * 26), readAt: minutesAgo(60 * 20) },
  ],
};

export const sampleNotificationPreferences: NotificationPreference[] = [
  { type: 'team.added', label: 'Added to a team', description: 'When someone adds you to a team.', inApp: true, email: false },
  { type: 'role.changed', label: 'Your role changed', description: 'When an admin changes your role in this workspace.', inApp: true, email: true },
  { type: 'reporting.changed', label: 'Reporting lines', description: 'When you get a new manager, or someone starts reporting to you.', inApp: true, email: false },
  { type: 'member.joined', label: 'New members', description: 'When someone accepts an invitation. Only for people who manage members.', inApp: true, email: false },
];

/** Preview-mode search over the sample data: every word must start a word in the title or subtitle. */
export function sampleSearch(query: string, types?: SearchType[], limit = 20): SearchResult[] {
  const words = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const deptName = new Map(sampleDepartments.map((d) => [d.id, d.name]));
  const all: SearchResult[] = [
    ...sampleMembers.map((m) => ({
      id: m.membershipId,
      type: 'person' as const,
      title: m.name,
      subtitle: [m.jobTitle, m.departmentId ? deptName.get(m.departmentId) : null].filter(Boolean).join(' · ') || null,
      link: `/people/directory?q=${encodeURIComponent(m.name)}`,
    })),
    ...sampleTeams.map((t) => ({
      id: t.id,
      type: 'team' as const,
      title: t.name,
      subtitle: deptName.get(t.departmentId) ?? null,
      link: `/people/teams#team-${t.id}`,
    })),
    ...sampleDepartments.map((d) => ({
      id: d.id,
      type: 'department' as const,
      title: d.name,
      subtitle: d.parentId ? `Part of ${deptName.get(d.parentId)}` : 'Department',
      link: `/people/teams#department-${d.id}`,
    })),
    ...sampleLocations.map((l) => ({
      id: l.id,
      type: 'location' as const,
      title: l.name,
      subtitle: l.timezone,
      link: `/people/directory?q=${encodeURIComponent(l.name)}`,
    })),
  ];
  return all
    .filter((r) => !types?.length || types.includes(r.type))
    .filter((r) => {
      const have = `${r.title} ${r.subtitle ?? ''}`.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
      return words.length > 0 && words.every((w) => have.some((h) => h.startsWith(w)));
    })
    .slice(0, limit);
}

export const sampleWikiPages: WikiPageNode[] = [
  { id: 'w-1', parentId: null, title: 'Company handbook', position: 1, visibility: 'workspace', updatedAt: minutesAgo(40), draft: false },
  { id: 'w-2', parentId: 'w-1', title: 'Time off', position: 1, visibility: 'workspace', updatedAt: minutesAgo(90), draft: false },
  { id: 'w-3', parentId: 'w-1', title: 'Expenses', position: 2, visibility: 'workspace', updatedAt: minutesAgo(200), draft: false },
  { id: 'w-4', parentId: null, title: 'Engineering', position: 2, visibility: 'workspace', updatedAt: minutesAgo(15), draft: false },
  { id: 'w-5', parentId: 'w-4', title: 'On-call runbook', position: 1, visibility: 'workspace', updatedAt: minutesAgo(5), draft: false },
  { id: 'w-6', parentId: null, title: 'Leadership notes', position: 3, visibility: 'private', updatedAt: minutesAgo(300), draft: false },
];
