import { EventEditor } from '@/components/calendar/event-editor';

export const metadata = { title: 'Edit event' };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const { id } = await params;
  const q = await searchParams;
  const extra = Object.fromEntries(Object.entries(q).filter((e): e is [string, string] => typeof e[1] === 'string'));
  return <EventEditor key={id} eventId={id} params={extra} />;
}
