import { EventEditor } from '@/components/calendar/event-editor';

export const metadata = { title: 'New event' };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: Search }) {
  const q = await searchParams;
  const params = Object.fromEntries(Object.entries(q).filter((e): e is [string, string] => typeof e[1] === 'string'));
  return <EventEditor params={params} />;
}
