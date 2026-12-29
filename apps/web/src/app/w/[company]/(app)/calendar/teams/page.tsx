import { CalendarPage } from '@/components/calendar/calendar-page';

export const metadata = { title: 'Team calendars' };

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

export default async function Page({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  return <CalendarPage mode="teams" initial={{ view: one(q.view), date: one(q.date), event: one(q.event) }} />;
}
