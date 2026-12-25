'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, DataList, Dropdown, EmptyState, FormRow, Icon, Page } from '@company-brain/design-system';

import { rows } from '@/components/records/parts';
import { addDays } from '@/lib/calendar';
import { listMeetings } from '@/lib/planning';
import { useData } from '@/lib/use-data';

const RANGES: Record<string, { label: string; from: number; to: number }> = {
  next: { label: 'Next 30 days', from: 0, to: 30 },
  month: { label: 'Last 30 days', from: -30, to: 0 },
  quarter: { label: 'Last 90 days', from: -90, to: 0 },
};

/** Calendar → Meetings: events with an agenda, notes and actions, coming up or past. */
export function MeetingsPage() {
  const router = useRouter();
  const [range, setRange] = useState('next');
  const { from, to } = RANGES[range]!;
  const m = useData(`meetings-${range}`, () => listMeetings(addDays(new Date(), from), addDays(new Date(), to + 1)), []);
  const past = to === 0;
  const start = () => router.push('/calendar/events/new?meeting=1');
  const now = Date.now();
  const list = rows(m.data).filter((x) => (past ? Date.parse(x.startsAt) < now : true)).sort((a, b) => (past ? b.startsAt.localeCompare(a.startsAt) : a.startsAt.localeCompare(b.startsAt)));

  return (
    <Page title="Meetings" description="Agendas, notes, decisions and what people agreed to do." actions={<Button size="sm" onClick={start}><Icon name="add" size={16} /> New meeting</Button>}>
      <FormRow><Dropdown aria-label="When" className="w-44" value={range} onChange={setRange} options={Object.entries(RANGES).map(([value, r]) => ({ value, label: r.label }))} /></FormRow>
      {m.error && <p role="alert" className="text-sm text-destructive">{m.error}</p>}
      <DataList
        key={range}
        label="Meetings"
        rows={list}
        rowKey={(x) => `${x.id}-${x.startsAt}`}
        search={(x) => x.title}
        columns={[
          { key: 'title', header: 'Meeting', sort: (x) => x.title.toLowerCase(), cell: (x) => <Link href={`/calendar/meetings/${x.eventId}`} className="font-medium text-foreground hover:underline">{x.title}</Link> },
          { key: 'when', header: 'When', sort: (x) => x.startsAt, cell: (x) => new Date(x.startsAt).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) },
        ]}
        empty={m.data && <EmptyState icon="groups" title={past ? 'No meetings in this time' : 'No meetings coming up'} description="Plan one here, or open an event in your calendar and choose “Make this a meeting”." cta={{ label: 'New meeting', onClick: start }} />}
      />
    </Page>
  );
}
