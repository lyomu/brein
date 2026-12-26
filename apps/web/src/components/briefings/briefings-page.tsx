'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Badge, Button, Icon, Page, toast } from '@company-brain/design-system';

import { ActionMenu } from '@/components/records/parts';

import { errorMessage } from '@/lib/api';
import {
  deleteSchedule, getBriefing, getBriefings, getSchedules, getSharedBriefings, unshareBriefing, updateSchedule,
  type Briefing, type BriefingSchedule,
} from '@/lib/insights-ai';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { ScheduleForm, ShareBriefing, WriteBriefing } from './briefing-dialogs';
import { BriefingBody, BriefingFigures, BriefingTitle } from './briefing-view';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function when(s: BriefingSchedule) {
  const at = `${String(s.atHour).padStart(2, '0')}:00 ${s.timezone}`;
  return s.period === 'weekly' ? `Every ${WEEKDAYS[(s.weekday ?? 1) - 1]} at ${at}` : `Every day at ${at}`;
}

function BriefingList({ label, items, current, onOpen }: { label: string; items: Briefing[]; current: string | null; onOpen: (b: Briefing) => void }) {
  if (!items.length) return null;
  return (
    <section aria-label={label} className="space-y-1">
      <h2 className="px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</h2>
      <ul className="space-y-0.5">
        {items.map((b) => (
          <li key={b.id}>
            <button type="button" onClick={() => onOpen(b)} aria-current={b.id === current ? 'true' : undefined}
              className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary aria-[current=true]:bg-secondary">
              <span className="block truncate font-medium">{b.period === 'daily' ? 'Daily' : 'Weekly'}{b.scopeKind === 'company' ? '' : ` · ${b.scopeName}`}</span>
              <span className="block truncate text-xs text-muted-foreground">{b.mine ? '' : `${b.writerName} · `}{new Date(b.createdAt).toLocaleDateString()}{b.scheduled ? ' · scheduled' : ''}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Insights → Briefings: short written summaries built from real figures and cited to them, about the
 * company, a team or a project. Write one now, schedule them, and share them with people or a channel.
 */
export function BriefingsPage() {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const mine = useData('briefings', () => getBriefings(), []);
  const shared = useData('briefings-shared', () => getSharedBriefings(), []);
  const schedules = useData('briefing-schedules', () => getSchedules(), []);
  const [shown, setShown] = useState<Briefing | null>(null);
  const [open, setOpen] = useState<null | { what: 'write' } | { what: 'share' } | { what: 'schedule'; schedule?: BriefingSchedule }>(null);
  const [scheduleList, setScheduleList] = useState<BriefingSchedule[] | null>(null);
  const asked = useSearchParams()?.get('b') ?? null;
  const items = Array.isArray(mine.data) ? mine.data : [];
  const sharedItems = Array.isArray(shared.data) ? shared.data : [];
  const plans = scheduleList ?? (Array.isArray(schedules.data) ? schedules.data : []);
  const current = shown ?? items[0] ?? sharedItems[0] ?? null;

  useEffect(() => {
    if (!asked) return;
    getBriefing(asked).then(setShown).catch((e) => toast.error(errorMessage(e)));
  }, [asked]);

  const act = async (change: () => Promise<BriefingSchedule[]>, done: string) => {
    try {
      setScheduleList(await change());
      toast(done);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const input = (s: BriefingSchedule, paused: boolean) => ({
    period: s.period, scopeKind: s.scopeKind, scopeId: s.scopeId, weekday: s.weekday, atHour: s.atHour, timezone: s.timezone,
    recipients: s.recipients.map((r) => r.id), channelId: s.channelId, paused,
  });

  return (
    <Page
      title="Briefings"
      description="A short written summary of how things are moving, from real figures compared with the period before, each one cited."
      actions={
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setOpen({ what: 'schedule' })}><Icon name="schedule" size={16} />Schedule</Button>
          <Button size="sm" onClick={() => setOpen({ what: 'write' })}><Icon name="edit_note" size={16} />Write a briefing</Button>
        </div>
      }
    >
      {(mine.error || shared.error) && <p role="alert" className="text-sm text-destructive">{mine.error ?? shared.error}</p>}
      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <aside className="space-y-5">
          <BriefingList label="Mine" items={items} current={current?.id ?? null} onOpen={setShown} />
          <BriefingList label="Shared with me" items={sharedItems} current={current?.id ?? null} onOpen={setShown} />
          <section aria-label="Schedules" className="space-y-1">
            <h2 className="px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Schedules</h2>
            {plans.length === 0 ? (
              <p className="px-2 text-xs text-muted-foreground">None yet. Schedule one to have it arrive on its own.</p>
            ) : (
              <ul className="space-y-1">
                {plans.map((s) => (
                  <li key={s.id} className="flex items-start gap-1 rounded-md px-2 py-1.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{s.scopeName}{s.paused && <Badge variant="neutral" className="ml-1">Paused</Badge>}</p>
                      <p className="text-xs text-muted-foreground">{when(s)}</p>
                      {s.recipients.length > 0 && <p className="truncate text-xs text-muted-foreground">Also to {s.recipients.map((r) => r.name).join(', ')}</p>}
                    </div>
                    <ActionMenu label={`Actions for the ${s.scopeName} schedule`} actions={[
                      { label: 'Edit', icon: 'edit', onSelect: () => setOpen({ what: 'schedule', schedule: s }) },
                      { label: s.paused ? 'Resume' : 'Pause', icon: s.paused ? 'play_arrow' : 'pause', onSelect: () => void act(() => updateSchedule(s.id, input(s, !s.paused)), s.paused ? 'Resumed.' : 'Paused.') },
                      { label: 'Delete', icon: 'delete', onSelect: () => void act(() => deleteSchedule(s.id), 'Schedule deleted.') },
                    ]} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
        <div className="min-w-0 space-y-5">
          {!current ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              No briefings yet. Write one about {manager ? 'the company, ' : ''}a team or a project; the figures are gathered first, as you, and the AI cites each one it uses.
            </div>
          ) : (
            <article aria-label="Briefing" className="space-y-5">
              <header className="flex flex-wrap items-start justify-between gap-2">
                <BriefingTitle b={current} />
                {current.mine && <Button size="sm" variant="outline" onClick={() => setOpen({ what: 'share' })}><Icon name="share" size={16} />Share</Button>}
              </header>
              {current.mine && current.sharedWith.length > 0 && (
                <ul aria-label="Shared with" className="flex flex-wrap gap-1.5 text-xs">
                  {current.sharedWith.map((r) => (
                    <li key={r.id} className="flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5">
                      {r.name}
                      <button type="button" aria-label={`Stop sharing with ${r.name}`} className="text-muted-foreground hover:text-foreground"
                        onClick={() => unshareBriefing(current.id, r.id).then(setShown).catch((e) => toast.error(errorMessage(e)))}>
                        <Icon name="close" size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <BriefingBody briefing={current} />
              <BriefingFigures briefing={current} />
            </article>
          )}
        </div>
      </div>
      {open?.what === 'write' && (
        <WriteBriefing manager={manager} onClose={() => setOpen(null)} onWritten={(b) => { setShown(b); setOpen(null); void mine.reload(); }} />
      )}
      {open?.what === 'share' && current && (
        <ShareBriefing briefing={current} me={me.user.membershipId} onClose={() => setOpen(null)} onShared={(b) => { setShown(b); setOpen(null); }} />
      )}
      {open?.what === 'schedule' && (
        <ScheduleForm schedule={open.schedule} manager={manager} me={me.user.membershipId} onClose={() => setOpen(null)} onSaved={(s) => { setScheduleList(s); setOpen(null); }} />
      )}
    </Page>
  );
}
