/* People: shapes from services/api organisation (ADR 0045), the directory's choices as they sit in the address bar, and labels.
   Plain code, so server pages can read the address with it. */
import type { Schema } from '@company-brain/api-client';
import { apiUrl } from './company';

export type PersonCard = Schema<'PersonCard'>;
export type PersonProfile = Schema<'PersonProfile'>;
export type PersonSkill = Schema<'PersonSkill'>;
export type PersonRef = Schema<'PersonRef'>;
export type JobSnapshot = Schema<'JobSnapshot'>;
export type JobChange = Schema<'JobChange'>;
export type OrgChartNode = Schema<'OrgChartNode'>;
export type PersonWorkSummary = Schema<'PersonWorkSummary'>;
export type PeopleAnswer = Schema<'PeopleAnswer'>;
export type SkillOption = Schema<'SkillOption'>;
export type Organisation = Schema<'Organisation'>;
export type DepartmentDetail = Schema<'DepartmentDetail'>;
export type TeamDetail = Schema<'TeamDetail'>;

export const EMPLOYMENT_TYPES = [
  { value: 'full_time', label: 'Full-time' },
  { value: 'part_time', label: 'Part-time' },
  { value: 'contractor', label: 'Contractor' },
  { value: 'intern', label: 'Intern' },
] as const;

export const EMPLOYMENT_STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'on_leave', label: 'On leave' },
  { value: 'notice', label: 'Notice period' },
  { value: 'left', label: 'Left' },
] as const;

export const SKILL_LEVELS = ['Learning', 'Working', 'Strong', 'Expert'] as const;

export const employmentTypeLabel = (v: string | null | undefined) => EMPLOYMENT_TYPES.find((t) => t.value === v)?.label ?? '—';
export const employmentStatusLabel = (v: string | null | undefined) => EMPLOYMENT_STATUSES.find((t) => t.value === v)?.label ?? '—';
export const skillLevelLabel = (level: number) => SKILL_LEVELS[Math.min(Math.max(level, 1), 4) - 1];

export const photoUrl = (fileId: string | null | undefined) => (fileId ? apiUrl(`/api/v1/files/${fileId}/picture`) : undefined);

/** "4:12 pm" in someone's time zone, or null when the zone is unknown. */
export function localTime(zone: string | null | undefined, now = new Date()): string | null {
  if (!zone) return null;
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: zone }).format(now);
  } catch {
    return null;
  }
}

/** "3 March 2025" for a date-only value, or null. */
export function longDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Labels for the fields a job change touched, as History shows them. */
export const CHANGE_LABELS: Record<string, string> = {
  started: 'Joined',
  jobTitle: 'Title',
  departmentId: 'Department',
  teamId: 'Team',
  managerId: 'Manager',
  organisationId: 'Organisation',
  employmentType: 'Employment type',
  employmentStatus: 'Status',
};

export interface DirectoryQuery {
  q?: string;
  view?: 'cards' | 'table';
  group?: 'none' | 'department' | 'team' | 'location';
  organisation?: string;
  department?: string;
  team?: string;
  location?: string;
  skill?: string;
  type?: string;
}

/** Reads the directory's choices from the address bar (the page hands over its searchParams). */
export function parseDirectoryQuery(sp: Record<string, string | string[] | undefined>): DirectoryQuery {
  const one = (k: string) => {
    const v = sp[k];
    const s = Array.isArray(v) ? v[0] : v;
    return s && s.length <= 200 ? s : undefined;
  };
  const view = one('view');
  const group = one('group');
  return {
    q: one('q'),
    view: view === 'table' ? 'table' : undefined,
    group: group === 'department' || group === 'team' || group === 'location' ? group : undefined,
    organisation: one('organisation'),
    department: one('department'),
    team: one('team'),
    location: one('location'),
    skill: one('skill'),
    type: one('type'),
  };
}

/** The directory's choices as an address-bar query, leaving out defaults. */
export function directoryQueryString(q: DirectoryQuery): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v && !(k === 'view' && v === 'cards') && !(k === 'group' && v === 'none')) p.set(k, v);
  return p.toString();
}

export type ProfileTab = 'about' | 'job' | 'work' | 'documents' | 'history';
export const PROFILE_TABS: ProfileTab[] = ['about', 'job', 'work', 'documents', 'history'];
export const parseProfileTab = (v: string | string[] | undefined): ProfileTab => {
  const s = Array.isArray(v) ? v[0] : v;
  return PROFILE_TABS.includes(s as ProfileTab) ? (s as ProfileTab) : 'about';
};
