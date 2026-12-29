import { Avatar, AvatarFallback, Badge, cn, Icon } from '@company-brain/design-system';

import type { Mock, Tone, Visual } from '../content';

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
        <Badge variant="outline"><Icon name="mic" size={12} /> Supplier review notes</Badge>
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

function Memory() {
  return (
    <Panel>
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">Memory saved · Support team</p>
        <Icon name="psychology" size={18} className="text-primary" />
      </div>
      <p className="mt-2 text-section font-medium text-foreground">Refunds over $500 need a manager’s yes.</p>
      <p className="mt-2 text-xs text-muted-foreground">Written by Kofi Mensah · read before every answer</p>
    </Panel>
  );
}

function Meeting() {
  return (
    <Panel>
      <p className="text-sm font-medium text-foreground">Supplier review · Tuesday</p>
      <div className="mt-3 flex items-center gap-1.5">
        {['Amara Okafor', 'Kofi Mensah', 'Mei Lin', 'Tomás Rivera'].map((n) => (
          <span key={n} className="relative">
            <Person name={n} />
            <Icon name="check_circle" size={14} className="absolute -right-1 -bottom-1 rounded-full bg-card text-success" />
          </span>
        ))}
        <span className="ml-2 text-xs text-muted-foreground">4 of 4 agreed</span>
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-md bg-primary-subtle px-3 py-2 text-xs text-foreground">
        <Icon name="graphic_eq" size={16} className="site-breathe text-primary" /> Transcript and summary ready
      </div>
    </Panel>
  );
}

function Briefing() {
  return (
    <Panel>
      <p className="text-xs text-muted-foreground">Monday briefing · Design team</p>
      <p className="mt-2 text-sm text-body">
        Open tasks fell 8% <Fact n={1} />. One milestone slipped <Fact n={2} />. Two approvals are waiting <Fact n={3} />.
      </p>
      <div className="mt-3 flex h-10 items-end gap-1">
        {[60, 72, 66, 80, 74, 58, 52].map((h, i) => (
          <span key={i} className={cn('flex-1 rounded-sm', i === 6 ? 'bg-primary' : 'bg-border')} style={{ height: `${h}%` }} />
        ))}
      </div>
    </Panel>
  );
}

function Fact({ n }: { n: number }) {
  return <span className="rounded bg-primary-subtle px-1 text-2xs font-medium text-primary">F{n}</span>;
}

const apps = [
  { icon: 'mail', name: 'Google' },
  { icon: 'calendar_month', name: 'Microsoft' },
  { icon: 'code', name: 'GitHub' },
  { icon: 'forum', name: 'Slack' },
  { icon: 'handshake', name: 'HubSpot' },
  { icon: 'cloud', name: 'Salesforce' },
];

function Apps() {
  return (
    <Panel>
      <div className="grid grid-cols-3 gap-1.5">
        {apps.map((a) => (
          <span key={a.name} className="flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-xs text-body">
            <Icon name={a.icon} size={14} className="text-muted-foreground" />
            {a.name}
          </span>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between rounded-md border border-primary/50 px-3 py-2 text-xs">
        <span className="flex items-center gap-2 text-foreground">
          <span className="site-breathe size-2 rounded-full bg-success" /> MCP · Inventory server
        </span>
        <span className="text-muted-foreground">2 of 5 tools on</span>
      </div>
    </Panel>
  );
}

function Skills() {
  return (
    <Panel>
      {[
        { name: 'Research', steps: '4 steps', check: 'Answer checked' },
        { name: 'My week', steps: '3 steps', check: 'Answer checked' },
        { name: 'Summarise', steps: '3 steps', check: 'Answer checked' },
      ].map((k) => (
        <Row key={k.name} icon="bolt" tone="text-primary" end={<span className="text-2xs text-muted-foreground">{k.steps}</span>}>
          <span className="text-foreground">{k.name}</span> <span className="text-xs text-success">· {k.check}</span>
        </Row>
      ))}
    </Panel>
  );
}

function Alerts() {
  return (
    <Panel>
      <Row icon="hourglass_top" tone="text-warning" end={<Badge variant="warning">3 days</Badge>}>Approval: PO-0142</Row>
      <Row icon="gavel" tone="text-warning" end={<Badge variant="warning">14 days</Badge>}>Decision: new supplier</Row>
      <Row icon="event_busy" tone="text-destructive" end={<Badge variant="danger">Overdue</Badge>}>Milestone: fit-out</Row>
    </Panel>
  );
}

function Audit() {
  return (
    <Panel className="font-mono text-xs">
      {[
        ['09:14', 'skill.run', 'research · 2 tools · valid'],
        ['09:15', 'agent.proposal', 'move 3 tasks'],
        ['09:18', 'approval.granted', 'by Mei Lin'],
      ].map(([t, what, detail]) => (
        <div key={t} className="flex gap-3 py-1.5 text-body">
          <span className="text-muted-foreground">{t}</span>
          <span className="text-primary">{what}</span>
          <span className="truncate">{detail}</span>
        </div>
      ))}
    </Panel>
  );
}

const tones: Record<Tone, string> = {
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  info: 'text-info',
  destructive: 'text-destructive',
  muted: 'text-muted-foreground',
};

/**
 * A panel described by data (see Mock in content.ts). Hidden from assistive technology when the words beside it
 * already say what it shows; the role tabs show it as their content, so there it is read.
 */
export function MockPanel({ mock: m, className, decorative = true }: { mock: Mock; className?: string; decorative?: boolean }) {
  return (
    <div aria-hidden={decorative || undefined} className="w-full">
      <Panel className={cn('p-5 sm:p-6', className)}>
        {m.kicker && <p className="text-xs text-muted-foreground">{m.kicker}</p>}
        <p className="mt-1.5 text-section font-semibold text-foreground">{m.title}</p>
        {m.text && <p className="mt-2 text-sm leading-relaxed text-body">{m.text}</p>}
        {m.rows && (
          <div className="mt-3 border-t border-border pt-2">
            {m.rows.map((r) => (
              <div key={r.text} className={cn(r.indent && 'ml-2 border-l border-primary/50 pl-4')}>
                <Row
                  icon={r.icon}
                  tone={tones[r.tone ?? 'muted']}
                  end={
                    <>
                      {r.badge && <Badge variant={r.badge.variant}>{r.badge.label}</Badge>}
                      {r.person && <Person name={r.person} />}
                    </>
                  }
                >
                  {r.text}
                </Row>
              </div>
            ))}
          </div>
        )}
        {m.sources && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted-foreground">Sources</span>
            {m.sources.map((x) => (
              <Badge key={x.label} variant="outline">
                <Icon name={x.icon} size={12} /> {x.label}
              </Badge>
            ))}
          </div>
        )}
        {m.actions && (
          <div className="mt-4 flex gap-2 text-xs font-medium">
            {m.actions.map((a, i) => (
              <span key={a} className={cn('rounded-md px-3 py-1.5', i === 0 ? 'bg-primary text-primary-foreground' : 'border border-border text-body')}>
                {a}
              </span>
            ))}
          </div>
        )}
        {m.foot && <p className="mt-3 text-xs text-muted-foreground">{m.foot}</p>}
      </Panel>
    </div>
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
  memory: Memory,
  meeting: Meeting,
  briefing: Briefing,
  apps: Apps,
  skills: Skills,
  alerts: Alerts,
  audit: Audit,
};

export function Picture({ of }: { of: Visual }) {
  const Drawn = visuals[of];
  return (
    <div aria-hidden="true" className="w-full">
      <Drawn />
    </div>
  );
}
