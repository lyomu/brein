import type { Department, Invitation, Location, Member, PlatformTenant, Team } from './api';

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
