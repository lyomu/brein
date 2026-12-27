import { Avatar, AvatarFallback, Badge, cn, Icon } from '@company-brain/design-system';

import type { Visual } from '../content';

/*
 * Small pictures of the product, drawn with the app's own components. The words beside each one already say what it
 * shows, so they are hidden from assistive technology.
 */

function Panel({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn('w-full rounded-xl border border-border bg-card p-4 text-left shadow-overlay', className)}>{children}</div>;
}

function Person({ name }: { name: string }) {
  return (
    <Avatar size="sm">
      <AvatarFallback name={name} />
    </Avatar>
  );
}

function Row({ icon, tone, children, end }: { icon: string; tone?: string; children: React.ReactNode; end?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 py-1.5 text-sm text-body">
      <Icon name={icon} size={18} className={tone ?? 'text-muted-foreground'} />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {end}
    </div>
  );
}

function Sources() {
  return (
    <Panel>
      <p className="text-sm font-medium text-foreground">When did we agree to change suppliers?</p>
      <p className="mt-2 text-sm text-body">On 3 June, in the operations review.</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Badge variant="outline"><Icon name="menu_book" size={12} /> Operations review</Badge>
        <Badge variant="outline"><Icon name="chat" size={12} /> #purchasing</Badge>
      </div>
    </Panel>
  );
}

function Tasks() {
  return (
    <Panel>
      <Row icon="menu_book" tone="text-primary">Autumn launch plan</Row>
      <div className="ml-2 border-l border-primary/50 pl-4">
        <Row icon="radio_button_unchecked" end={<Person name="Amara Okafor" />}>Write the pricing page</Row>
        <Row icon="radio_button_unchecked" end={<Person name="Tomás Rivera" />}>Brief the support team</Row>
      </div>
    </Panel>
  );
}

function Approve() {
  return (
    <Panel>
      <p className="text-xs text-muted-foreground">Planning agent asks</p>
      <p className="mt-1 text-sm font-medium text-foreground">Move 3 tasks to next week?</p>
      <div className="mt-3 flex gap-2 text-xs font-medium">
        <span className="rounded-md bg-primary px-3 py-1.5 text-primary-foreground">Approve</span>
        <span className="rounded-md border border-border px-3 py-1.5 text-body">Decline</span>
      </div>
    </Panel>
  );
}

function Models() {
  return (
    <Panel>
      <Row icon="cloud">A hosted provider</Row>
      <div className="-mx-2 rounded-md bg-primary-subtle px-2">
        <Row icon="dns" tone="text-primary" end={<Icon name="check" size={16} className="text-primary" />}>
          <span className="text-foreground">Your own servers</span>
        </Row>
      </div>
      <div className="mt-3 h-1.5 rounded-full bg-border"><div className="h-full w-2/5 rounded-full bg-success" /></div>
      <p className="mt-1.5 text-xs text-muted-foreground">40% of this month’s budget</p>
    </Panel>
  );
}

function Search() {
  return (
    <Panel>
      <div className="flex items-center gap-2 rounded-md border border-primary/60 px-3 py-2 text-sm text-foreground">
        <Icon name="search" size={18} className="text-primary" /> warehouse lease
      </div>
      <div className="mt-2">
        <Row icon="menu_book">Lease terms, 2026</Row>
        <Row icon="mail">Re: warehouse lease renewal</Row>
        <Row icon="task_alt">Sign the new lease</Row>
      </div>
    </Panel>
  );
}

function Permissions() {
  return (
    <Panel>
      <Row icon="public" end={<Badge variant="success">Everyone</Badge>}>Holiday policy</Row>
      <Row icon="group" end={<Badge variant="info">Finance</Badge>}>Budget 2027</Row>
      <Row icon="lock" end={<Badge variant="neutral">Only you</Badge>}>My review notes</Row>
    </Panel>
  );
}

function Doc() {
  return (
    <Panel className="p-6">
      <p className="text-xs text-muted-foreground">Knowledge · Launch</p>
      <p className="mt-2 text-title font-semibold text-foreground">Autumn launch plan</p>
      <p className="mt-2 text-sm text-body">We launch on 14 October. Before then we need the pricing page, a briefed support team and a launch review.</p>
      <div className="mt-5 border-t border-border pt-3">
        <Row icon="check_circle" tone="text-success" end={<Person name="Mei Lin" />}>Book the launch review</Row>
        <Row icon="pending" tone="text-info" end={<Person name="Amara Okafor" />}>Write the pricing page</Row>
        <Row icon="radio_button_unchecked" end={<Person name="Tomás Rivera" />}>Brief the support team</Row>
      </div>
    </Panel>
  );
}

const week = [
  { name: 'Amara Okafor', days: [80, 100, 100, 60, 40] },
  { name: 'Tomás Rivera', days: [60, 50, 0, 0, 0] },
  { name: 'Mei Lin', days: [40, 60, 80, 60, 20] },
];

function Workload() {
  return (
    <Panel className="p-6">
      <p className="mb-4 text-sm font-semibold text-foreground">Workload, this week</p>
      <div className="flex flex-col gap-4">
        {week.map((p) => (
          <div key={p.name} className="flex items-center gap-3">
            <Person name={p.name} />
            <div className="flex h-10 flex-1 items-end gap-1.5">
              {p.days.map((d, i) =>
                d === 0 ? (
                  <span key={i} className="flex h-full flex-1 items-center justify-center rounded-sm border border-dashed border-border text-2xs text-muted-foreground">Away</span>
                ) : (
                  <span key={i} className={cn('flex-1 rounded-sm', d === 100 ? 'bg-warning' : 'bg-primary')} style={{ height: `${d}%` }} />
                ),
              )}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function Desk() {
  return (
    <Panel className="p-6">
      <div className="flex items-center gap-3">
        <Person name="Priya Nair" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">Priya Nair starts on Monday</p>
          <p className="text-xs text-muted-foreground">Design team, Nairobi</p>
        </div>
      </div>
      <div className="mt-4 border-t border-border pt-3">
        <Row icon="devices" end={<Badge variant="success">Assigned</Badge>}>Laptop</Row>
        <Row icon="key" end={<Badge variant="success">Assigned</Badge>}>Design licence</Row>
        <Row icon="payments" end={<Badge variant="warning">Needs approval</Badge>}>Second monitor</Row>
      </div>
    </Panel>
  );
}

const visuals: Record<Visual, () => React.ReactNode> = {
  sources: Sources,
  tasks: Tasks,
  approve: Approve,
  models: Models,
  search: Search,
  permissions: Permissions,
  doc: Doc,
  workload: Workload,
  desk: Desk,
};

export function Picture({ of }: { of: Visual }) {
  const Drawn = visuals[of];
  return (
    <div aria-hidden="true" className="w-full">
      <Drawn />
    </div>
  );
}
