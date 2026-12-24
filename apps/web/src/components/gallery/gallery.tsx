'use client';

import { useState } from 'react';
import {
  AIGeneratingState,
  Avatar,
  AvatarFallback,
  AvatarPlaceholder,
  Badge,
  Button,
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  CheckField,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  ConfidenceIndicator,
  DataList,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Dropdown,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  FormRow,
  Heading,
  Icon,
  Input,
  List,
  ListRow,
  MetricCard,
  PasswordInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  type Presence,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  StatGroup,
  StatusChip,
  type StatusDefinition,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@company-brain/design-system';

/* Example workflow statuses: in the product these come from configuration. */
const taskStatuses: StatusDefinition[] = [
  { key: 'backlog', label: 'Backlog', tone: 'neutral' },
  { key: 'in_progress', label: 'In progress', tone: 'info' },
  { key: 'in_review', label: 'In review', tone: 'warning' },
  { key: 'done', label: 'Done', tone: 'success' },
  { key: 'blocked', label: 'Blocked', tone: 'danger' },
];

const swatches = [
  ['background', 'bg-background'],
  ['card', 'bg-card'],
  ['secondary', 'bg-secondary'],
  ['muted', 'bg-muted'],
  ['primary', 'bg-primary'],
  ['primary-subtle', 'bg-primary-subtle'],
  ['destructive', 'bg-destructive'],
  ['success', 'bg-success'],
  ['warning', 'bg-warning'],
  ['info', 'bg-info'],
  ['border', 'bg-border'],
  ['sidebar', 'bg-sidebar'],
] as const;

/** Sample people: each gets their own colour from their name. */
const galleryPeople: [string, Presence][] = [
  ['Amara Okafor', 'away'],
  ['leo', 'offline'],
  ['Wanjiru Kamau', 'offline'],
  ['Tomás Herrera', 'online'],
  ['Priya Raman', 'offline'],
  ['Kofi Mensah', 'away'],
  ['Hana S.', 'busy'],
  ['Mateo Rossi', 'offline'],
  ['Zainab Yusuf', 'online'],
  ['Elif Demir', 'offline'],
  ['noah.peters@example.com', 'offline'],
  ['Sipho Ndlovu', 'online'],
];

const tasks = [
  { id: 'CB-101', title: 'Draft onboarding policy', owner: 'AM', status: 'in_review', due: '19 Dec' },
  { id: 'CB-102', title: 'Set up SSO for finance', owner: 'JK', status: 'in_progress', due: '22 Dec' },
  { id: 'CB-103', title: 'Q1 hiring plan', owner: 'GL', status: 'blocked', due: '15 Dec' },
  { id: 'CB-104', title: 'Retire old wiki', owner: 'AI', status: 'done', due: '10 Dec', agent: true },
];

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <Heading id={id} size="section">
        {title}
      </Heading>
      <div className="rounded-xl border border-border bg-card p-6">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
      <p className="w-28 shrink-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="flex flex-wrap items-center gap-3">{children}</div>
    </div>
  );
}

export function Gallery() {
  const [level, setLevel] = useState('');
  const [notify, setNotify] = useState(true);
  const [showDone, setShowDone] = useState(true);

  return (
    <div className="space-y-10">
      <Section id="g-foundations" title="Foundations">
        <div className="space-y-6">
          <div className="space-y-1">
            <Heading as="h3" size="page">Page title, 20px</Heading>
            <Heading as="h3" size="section">Section title, 15px</Heading>
            <Heading size="card">Card title, 13px</Heading>
            <p className="text-sm text-body">Body text in Instrument Sans: the quick brown fox jumps over the lazy dog.</p>
            <p className="text-sm text-muted-foreground">Secondary text for descriptions and metadata.</p>
            <p className="text-sm">
              <span className="font-normal">Regular 400</span> · <span className="font-medium">Medium 500</span> ·{' '}
              <span className="font-semibold">Semibold 600</span> · <span className="font-bold">Bold 700</span>
            </p>
          </div>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {swatches.map(([name, cls]) => (
              <li key={name} className="space-y-1.5">
                <div className={`h-12 rounded-lg border border-border ${cls}`} />
                <p className="font-mono text-xs text-muted-foreground">{name}</p>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-4">
            {[
              ['sm 3px', 'rounded-sm'],
              ['md 5px', 'rounded-md'],
              ['lg 7px', 'rounded-lg'],
              ['xl 10px', 'rounded-xl'],
            ].map(([r, cls]) => (
              <div key={r} className="flex flex-col items-center gap-1.5">
                <div className={`size-14 border-2 border-primary bg-primary-subtle ${cls}`} />
                <p className="font-mono text-xs text-muted-foreground">{r}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-4 text-body">
            {['task_alt', 'menu_book', 'group', 'calendar_month', 'auto_awesome', 'smart_toy', 'search', 'settings'].map((n) => (
              <span key={n} className="flex flex-col items-center gap-1">
                <Icon name={n} size={24} />
                <span className="font-mono text-2xs text-muted-foreground">{n}</span>
              </span>
            ))}
          </div>
        </div>
      </Section>

      <Section id="g-buttons" title="Button">
        <div className="divide-y divide-border">
          <Row label="Variants">
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="link">Link</Button>
          </Row>
          <Row label="Sizes">
            <Button size="sm">Small</Button>
            <Button size="md">Medium</Button>
            <Button size="lg">Large</Button>
            <Button size="icon" variant="secondary" aria-label="Add">
              <Icon name="add" size={20} />
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label="More options">
              <Icon name="more_horiz" size={18} />
            </Button>
          </Row>
          <Row label="States">
            <Button>
              <Icon name="add" size={18} /> With icon
            </Button>
            <Button loading>Saving</Button>
            <Button disabled>Disabled</Button>
            <Button variant="secondary" disabled>
              Disabled
            </Button>
          </Row>
        </div>
      </Section>

      <Section id="g-badges" title="Badge, StatusChip, ConfidenceIndicator">
        <div className="divide-y divide-border">
          <Row label="Badge">
            <Badge>Default</Badge>
            <Badge variant="success">Success</Badge>
            <Badge variant="warning">Warning</Badge>
            <Badge variant="danger">Danger</Badge>
            <Badge variant="info">Info</Badge>
            <Badge variant="neutral">Neutral</Badge>
            <Badge variant="outline">Outline</Badge>
            <Badge variant="success" dot>
              With dot
            </Badge>
          </Row>
          <Row label="StatusChip">
            {taskStatuses.map((s) => (
              <StatusChip key={s.key} status={s.key} statuses={taskStatuses} />
            ))}
            <StatusChip status="unknown_status" statuses={taskStatuses} />
          </Row>
          <Row label="Confidence">
            <ConfidenceIndicator level="high" />
            <ConfidenceIndicator level="medium" />
            <ConfidenceIndicator level="low" />
          </Row>
        </div>
      </Section>

      <Section id="g-forms" title="Form fields">
        <div className="grid gap-6 md:grid-cols-2">
          <Field id="g-name" label="Project name">
            <Input id="g-name" placeholder="e.g. Website relaunch" />
          </Field>
          <Field id="g-email" label="Email (invalid)" error="Enter a valid email address.">
            <Input id="g-email" defaultValue="not-an-email" aria-invalid aria-describedby="g-email-error" />
          </Field>
          <Field id="g-disabled" label="Disabled">
            <Input id="g-disabled" disabled defaultValue="Read only value" />
          </Field>
          <Field id="g-priority" label="Priority">
            <Select defaultValue="medium">
              <SelectTrigger id="g-priority">
                <SelectValue placeholder="Choose priority" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="urgent">Urgent</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="low">Low</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field id="g-desc" label="Description" className="md:col-span-2">
            <Textarea id="g-desc" placeholder="What needs to happen, and why?" />
          </Field>
          <Field id="g-password" label="Password" hint="The eye shows what you typed.">
            <PasswordInput id="g-password" aria-describedby="g-password-hint" />
          </Field>
          <Field id="g-dropdown" label="Dropdown">
            <Dropdown id="g-dropdown" value={level} onChange={setLevel} options={[{ value: '', label: 'Any' }, { value: 'high', label: 'High' }, { value: 'low', label: 'Low' }]} />
          </Field>
          <FormRow className="md:col-span-2">
            <Field id="g-row-a" label="In a row"><Input id="g-row-a" /></Field>
            <Button>Button on the same line</Button>
          </FormRow>
          <CheckField id="g-check" label="Notify assignees"><Checkbox id="g-check" defaultChecked /></CheckField>
          <CheckField id="g-check-off" label="Disabled checkbox"><Checkbox id="g-check-off" disabled /></CheckField>
          <CheckField id="g-switch" label={<>Email notifications {notify ? 'on' : 'off'}</>}><Switch id="g-switch" checked={notify} onCheckedChange={setNotify} /></CheckField>
          <CheckField id="g-switch-off" label={<>Disabled switch</>}><Switch id="g-switch-off" disabled /></CheckField>
        </div>
      </Section>

      <Section id="g-lists" title="List, StatGroup, DataList">
        <div className="space-y-6">
          <StatGroup stats={[{ label: 'Annual leave', value: '17 days', sub: 'of 20 left' }, { label: 'Sick leave', value: '9 days', sub: 'of 10 left' }]} />
          <List>
            <ListRow leading={<Icon name="task_alt" size={18} />} title="A row with a title" detail="And a quieter second line" meta="2 Mar" actions={<Button size="sm" variant="secondary">Open</Button>} />
            <ListRow title="Rows share one height, padding and gap" />
          </List>
          <DataList
            label="People"
            rows={galleryPeople}
            rowKey={([name]) => name}
            search={([name]) => name}
            columns={[
              { key: 'name', header: 'Name', cell: ([name]) => name, sort: ([name]) => name },
              { key: 'presence', header: 'Presence', cell: ([, presence]) => presence, sort: ([, presence]) => presence },
            ]}
            filters={[{ key: 'presence', label: 'Presence', options: [{ value: 'online', label: 'Online' }, { value: 'away', label: 'Away' }], matches: ([, p], v) => p === v }]}
          />
        </div>
      </Section>

      <Section id="g-avatars" title="Avatar">
        <Row label="Sizes">
          <Avatar size="sm" presence="online">
            <AvatarFallback name="Amina Mwangi" />
          </Avatar>
          <Avatar presence="away">
            <AvatarFallback name="Joseph Kamau" />
          </Avatar>
          <Avatar size="lg" presence="offline">
            <AvatarFallback name="Grace Lema" />
          </Avatar>
          <Avatar size="lg" shape="square">
            <AvatarFallback className="bg-secondary text-body">
              <Icon name="smart_toy" size={20} label="AI agent: Project Coordinator" />
            </AvatarFallback>
          </Avatar>
          <p className="text-xs text-muted-foreground">Square = AI agent</p>
        </Row>
        <Row label="People list">
          <ul className="w-64 space-y-0.5">
            <li className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground">
              <AvatarPlaceholder size="sm" />
              No assignee
            </li>
            {galleryPeople.map(([name, presence]) => (
              <li key={name} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-secondary">
                <Avatar size="sm" presence={presence}>
                  <AvatarFallback name={name} />
                </Avatar>
                <span className="truncate">{name}</span>
              </li>
            ))}
          </ul>
        </Row>
      </Section>

      <Section id="g-tabs" title="Tabs">
        <div className="space-y-8">
          <Tabs defaultValue="list">
            <TabsList>
              <TabsTrigger value="list">List</TabsTrigger>
              <TabsTrigger value="board">Board</TabsTrigger>
              <TabsTrigger value="timeline">Timeline</TabsTrigger>
            </TabsList>
            <TabsContent value="list" className="text-sm text-body">
              Underline tabs (default).
            </TabsContent>
            <TabsContent value="board" className="text-sm text-body">
              Board view content.
            </TabsContent>
            <TabsContent value="timeline" className="text-sm text-body">
              Timeline view content.
            </TabsContent>
          </Tabs>
          <Tabs defaultValue="week">
            <TabsList variant="pill">
              <TabsTrigger value="day">Day</TabsTrigger>
              <TabsTrigger value="week">Week</TabsTrigger>
              <TabsTrigger value="month">Month</TabsTrigger>
            </TabsList>
            <TabsContent value="day" className="text-sm text-body">
              Pill tabs.
            </TabsContent>
            <TabsContent value="week" className="text-sm text-body">
              Pill tabs.
            </TabsContent>
            <TabsContent value="month" className="text-sm text-body">
              Pill tabs.
            </TabsContent>
          </Tabs>
        </div>
      </Section>

      <Section id="g-table" title="Table">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Task</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Due</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tasks
              .filter((t) => showDone || t.status !== 'done')
              .map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-mono text-xs text-muted-foreground">{t.id}</TableCell>
                  <TableCell className="font-medium text-foreground">{t.title}</TableCell>
                  <TableCell>
                    <Avatar size="sm" shape={t.agent ? 'square' : 'circle'}>
                      <AvatarFallback>{t.agent ? <Icon name="smart_toy" size={14} label="AI agent" /> : t.owner}</AvatarFallback>
                    </Avatar>
                  </TableCell>
                  <TableCell>
                    <StatusChip status={t.status} statuses={taskStatuses} />
                  </TableCell>
                  <TableCell>{t.due}</TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </Section>

      <Section id="g-cards" title="Card, MetricCard">
        <div className="grid gap-4 md:grid-cols-3">
          <MetricCard label="Open tasks" value="128" icon="task_alt" trend="+12%" sub="vs last week" />
          <MetricCard label="Overdue" value="7" icon="schedule" tone="warning" trend="+2" trendPositive={false} />
          <MetricCard label="Cycle time" value="3.2d" icon="speed" tone="success" trend="-0.4d" trendDirection="down" trendPositive />
          <Card interactive className="md:col-span-3">
            <CardHeader>
              <CardTitle>Interactive card</CardTitle>
              <CardDescription>Lifts on hover, as in content-engine.</CardDescription>
            </CardHeader>
            <CardFooter>
              <Button size="sm">Open</Button>
              <Button size="sm" variant="ghost">
                Dismiss
              </Button>
            </CardFooter>
          </Card>
        </div>
      </Section>

      <Section id="g-states" title="EmptyState, AIGeneratingState">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-lg border border-dashed border-border">
            <EmptyState
              icon="inbox"
              title="No requests yet"
              description="When someone submits a form, it lands here."
              cta={{ label: 'Create a form', href: '#g-states' }}
            />
          </div>
          <div className="rounded-lg border border-dashed border-border">
            <AIGeneratingState stage="Reading 12 sources…" />
          </div>
        </div>
      </Section>

      <Section id="g-overlays" title="Overlays">
        <div className="divide-y divide-border">
          <Row label="Dialog">
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="secondary">Open dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Invite a teammate</DialogTitle>
                  <DialogDescription>They will get an email with a link to join Acme Inc.</DialogDescription>
                </DialogHeader>
                <Field id="g-invite" label="Email"><Input id="g-invite" type="email" placeholder="name@company.com" /></Field>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="secondary">Cancel</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button onClick={() => toast.success('Invitation sent.')}>Send invite</Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="danger">Delete project</Button>
              </DialogTrigger>
              <DialogContent size="sm">
                <DialogHeader>
                  <DialogTitle>Delete this project?</DialogTitle>
                  <DialogDescription>Its tasks and documents move to trash for 30 days.</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="secondary">Cancel</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button variant="danger">Delete</Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </Row>
          <Row label="Sheet">
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="secondary">Open side panel</Button>
              </SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle>CB-102 · Set up SSO for finance</SheetTitle>
                  <SheetDescription>Task details open in a side panel, keeping the list in view.</SheetDescription>
                </SheetHeader>
                <SheetBody className="space-y-4 text-sm text-body">
                  <StatusChip status="in_progress" statuses={taskStatuses} />
                  <p>Configure SAML with the finance team’s identity provider and test with two users.</p>
                </SheetBody>
                <SheetFooter>
                  <Button>Save</Button>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          </Row>
          <Row label="Menu">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">
                  Actions <Icon name="expand_more" size={18} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56">
                <DropdownMenuLabel>Task</DropdownMenuLabel>
                <DropdownMenuItem>
                  <Icon name="edit" size={18} /> Edit <DropdownMenuShortcut>E</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem>
                  <Icon name="person_add" size={18} /> Assign
                </DropdownMenuItem>
                <DropdownMenuCheckboxItem checked={showDone} onCheckedChange={(v) => setShowDone(v === true)}>
                  Show done in table
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="danger">
                  <Icon name="delete" size={18} /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </Row>
          <Row label="Popover">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="secondary">Filters</Button>
              </PopoverTrigger>
              <PopoverContent className="space-y-3">
                <p className="text-sm font-medium text-foreground">Filter tasks</p>
                <CheckField id="g-pop-mine" label="Assigned to me"><Checkbox id="g-pop-mine" /></CheckField>
              </PopoverContent>
            </Popover>
          </Row>
          <Row label="Tooltip">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Share">
                  <Icon name="share" size={20} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Share</TooltipContent>
            </Tooltip>
            <p className="text-xs text-muted-foreground">Hover or focus the icon button.</p>
          </Row>
          <Row label="Toast">
            <Button variant="secondary" onClick={() => toast('Task moved to In review.')}>
              Default
            </Button>
            <Button variant="secondary" onClick={() => toast.success('Project created.')}>
              Success
            </Button>
            <Button variant="secondary" onClick={() => toast.warning('Two tasks overlap this deadline.')}>
              Warning
            </Button>
            <Button variant="secondary" onClick={() => toast.error('Could not save. Try again.')}>
              Error
            </Button>
          </Row>
        </div>
      </Section>

      <Section id="g-command" title="Command (inline preview of the ⌘K centre)">
        <Command label="Command search" className="rounded-lg border border-border">
          <CommandInput placeholder="Type a command or search…" />
          <CommandList>
            <CommandEmpty>No matches.</CommandEmpty>
            <CommandGroup heading="Create">
              <CommandItem>
                <Icon name="add_task" size={18} /> New task <CommandShortcut>T</CommandShortcut>
              </CommandItem>
              <CommandItem>
                <Icon name="note_add" size={18} /> New page <CommandShortcut>P</CommandShortcut>
              </CommandItem>
            </CommandGroup>
            <CommandGroup heading="Go to">
              <CommandItem>
                <Icon name="menu_book" size={18} /> Knowledge
              </CommandItem>
              <CommandItem>
                <Icon name="smart_toy" size={18} /> AI Workforce
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </Section>
    </div>
  );
}
