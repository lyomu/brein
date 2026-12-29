'use client';

import Link from '@/lib/nav';
import { useRouter } from '@/lib/nav';
import { useState } from 'react';
import { Badge, Button, Checkbox, cn, DataList, Dropdown, EmptyState, Field, FormRow, Icon, Input, List, ListRow, Page, Section, StatGroup, Textarea } from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { FormattedText } from '@/components/formatted-text';
import { ActionMenu, Facts, plural, RecordLayout, rows, useAct, usePeople, words } from '@/components/records/parts';
import { RecordFiles } from '@/components/records/record-files';
import { RecordForm } from '@/components/records/record-form';
import {
  addFollowUp,
  addHistory,
  addOnboarding,
  archiveCustomer,
  contacts,
  createQuote,
  contracts,
  crmInvoices,
  customer,
  deleteContact,
  deleteHistory,
  deleteOnboarding,
  deleteOpportunity,
  followUps,
  history,
  onboarding,
  opportunities,
  quotes,
  saveContact,
  setStage,
  tickOnboarding,
  type Contact,
  type Customer,
  type HistoryItem,
  type Opportunity,
} from '@/lib/business';
import { shortDate } from '@/lib/dates';
import { money } from '@/lib/money';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { canEdit, listProjects } from '@/lib/work';

import { ClientDocumentsSection } from './client-documents';
import { ContractsTable } from './contracts-table';
import { CrmInvoicesTable, NewCrmInvoiceForm } from './crm-invoices';
import { ContractForm, CustomerForm, LostForm, OpportunityForm } from './crm-forms';
import { STAGES } from './pipeline-board';
import { quoteHref, QuotesTable } from './quotes-table';

const KINDS: Record<HistoryItem['kind'], { label: string; icon: string }> = {
  note: { label: 'Note', icon: 'sticky_note_2' },
  call: { label: 'Call', icon: 'call' },
  meeting: { label: 'Meeting', icon: 'groups' },
  email: { label: 'Email', icon: 'forward_to_inbox' },
  mail: { label: 'Mail', icon: 'mail' },
};

const webHref = (site: string) => (/^https?:\/\//i.test(site) ? site : `https://${site}`);

/** Everything about one customer: what was said, what is being sold, and what happens next. */
export function CustomerPage({ id, document }: { id: string; document?: string }) {
  const router = useRouter();
  const c = useData(`customer-${id}`, () => customer(id), null as Customer | null);
  const people = useData(`customer-${id}-contacts`, () => contacts(id), []);
  const opps = useData('crm-opps', () => opportunities(), []);
  const deals = useData('crm-contracts', () => contracts(), []);
  const steps = useData(`customer-${id}-onboarding`, () => onboarding(id), []);
  const offers = useData(`customer-${id}-quotes`, () => quotes({ customerId: id }), []);
  const bills = useData(`crm-invoices-${id}`, () => crmInvoices({ customerId: id }), []);
  const [form, setForm] = useState<{ what: 'customer' | 'opportunity' | 'contract' | 'contact' | 'lost' | 'invoice'; opportunity?: Opportunity; contact?: Contact } | null>(null);
  const act = useAct(c.reload, people.reload, opps.reload, deals.reload, steps.reload, offers.reload, bills.reload);
  const close = () => setForm(null);
  const mine = rows(opps.data).filter((o) => o.customerId === id);
  const d = c.data;

  const crumb = <Link href="/operations/crm" className="hover:underline">CRM</Link>;
  if (!d) return <Page title={c.error ? 'Customer' : 'Loading…'} breadcrumb={crumb}>{c.error && <p role="alert" className="text-sm text-destructive">{c.error}</p>}</Page>;

  return (
    <Page
      title={d.name}
      breadcrumb={crumb}
      description={<>Owner {d.ownerName}{d.website && <> · <a href={webHref(d.website)} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">{d.website}</a></>}</>}
      actions={
        <>
          <Button size="sm" variant="outline" onClick={() => setForm({ what: 'customer' })}><Icon name="edit" size={16} /> Edit</Button>
          <ActionMenu label={`More for ${d.name}`} actions={[
            { label: 'Archive', icon: 'inventory_2', hidden: d.archived, onSelect: () => { if (window.confirm(`Archive ${d.name}? Their history stays, and you can restore them later.`)) void act(() => archiveCustomer(id, true), `${d.name} is archived.`); } },
            { label: 'Restore', icon: 'unarchive', hidden: !d.archived, onSelect: () => void act(() => archiveCustomer(id, false), `${d.name} is restored.`) },
          ]} />
        </>
      }
    >
      {d.archived && (
        <p role="status" className="flex items-center gap-2 rounded-md border border-border bg-secondary/60 px-3 py-2 text-sm">
          <Icon name="inventory_2" size={16} /> {d.name} is archived. Restore them to add opportunities, quotes or contracts.
        </p>
      )}
      <StatGroup
        stats={[
          { label: 'In the pipeline', value: money(d.openCents), sub: plural(d.openOpportunities, 'open opportunity', 'open opportunities') },
          { label: 'Won', value: money(d.wonCents) },
          { label: 'Invoiced', value: money(d.invoicedCents), sub: `${money(d.paidCents)} paid` },
          { label: 'Outstanding', value: money(d.outstandingCents) },
          { label: 'Onboarding', value: d.onboardingTotal ? `${d.onboardingDone} of ${d.onboardingTotal}` : '–', sub: `Customer since ${shortDate(d.createdOn)}` },
        ]}
      />
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts
                items={[
                  { label: 'Industry', value: d.industry },
                  { label: 'Billing email', value: d.email && <a href={`mailto:${d.email}`} className="text-primary hover:underline">{d.email}</a> },
                  { label: 'Phone', value: d.phone && <a href={`tel:${d.phone.replace(/\s/g, '')}`} className="hover:underline">{d.phone}</a> },
                  { label: 'Address', value: d.address && <span className="whitespace-pre-line">{d.address}</span> },
                ]}
              />
            </Section>
            {d.notes && <Section title="Notes" size="card"><FormattedText text={d.notes} /></Section>}
            <Section title="Contacts" size="card" actions={<Button size="sm" variant="ghost" onClick={() => setForm({ what: 'contact' })}><Icon name="add" size={16} /> Add contact</Button>}>
              {people.data && rows(people.data).length === 0 && <p className="text-sm text-muted-foreground">Add the people you talk to. Mail with them then shows in the history.</p>}
              {rows(people.data).length > 0 && (
                <List>
                  {rows(people.data).map((p) => (
                    <ListRow key={p.id} actions={
                      <ActionMenu label={`Actions for ${p.name}`} actions={[
                        { label: 'Email', icon: 'mail', hidden: !p.email, onSelect: () => router.push(`/mail?compose=1&to=${encodeURIComponent(p.email)}`) },
                        { label: 'Edit', icon: 'edit', onSelect: () => setForm({ what: 'contact', contact: p }) },
                        { label: 'Remove', icon: 'delete', onSelect: () => { if (window.confirm(`Remove ${p.name}?`)) void act(() => deleteContact(id, p.id)); } },
                      ]} />
                    }>
                      <div className="min-w-0 flex-1 basis-40 text-xs text-muted-foreground">
                        <p className="flex items-center gap-2 text-sm font-medium text-foreground"><span className="truncate">{p.name}</span>{p.main && <Badge variant="info">Main</Badge>}</p>
                        {p.jobTitle && <p>{p.jobTitle}</p>}
                        {p.email && <p className="truncate"><a href={`mailto:${p.email}`} className="hover:underline">{p.email}</a></p>}
                        {p.phone && <p><a href={`tel:${p.phone.replace(/\s/g, '')}`} className="hover:underline">{p.phone}</a></p>}
                      </div>
                    </ListRow>
                  ))}
                </List>
              )}
            </Section>
            <FollowUpList customerId={id} />
            <Onboarding items={rows(steps.data)} act={act} customerId={id} />
            <RecordFiles type="customer" id={id} canEdit />
          </>
        }
      >
        <History customerId={id} people={rows(people.data)} />
        <Section title="Opportunities" actions={<Button size="sm" variant="outline" disabled={d.archived} onClick={() => setForm({ what: 'opportunity' })}><Icon name="add" size={16} /> New opportunity</Button>}>
          <DataList
            label="Opportunities"
            rows={mine}
            rowKey={(o) => o.id}
            columns={[
              { key: 'name', header: 'Name', cell: (o) => <Link href={`/operations/crm/opportunities/${o.id}`} className="font-medium text-foreground hover:underline">{o.name}</Link> },
              {
                key: 'stage',
                header: 'Stage',
                cell: (o) => (
                  <>
                    <Dropdown quiet size="sm" aria-label={`Stage of ${o.name}`} value={o.stage} options={STAGES.map((s) => ({ value: s, label: words(s) }))}
                      onChange={(s) => (s === 'lost' ? setForm({ what: 'lost', opportunity: o }) : void act(() => setStage(o.id, s)))} />
                    {o.stage === 'lost' && o.lostReason && <span className="block text-xs text-muted-foreground">{o.lostReason}</span>}
                  </>
                ),
              },
              { key: 'close', header: 'Closes', cell: (o) => shortDate(o.closedOn ?? o.expectedClose) || '–' },
              {
                key: 'value',
                header: 'Value',
                align: 'right',
                cell: (o) => (
                  <>
                    {money(o.amountCents)}
                    {o.stage !== 'won' && o.stage !== 'lost' && <span className="block text-xs text-muted-foreground">{o.probability}% chance</span>}
                  </>
                ),
              },
              {
                key: 'actions',
                header: '',
                align: 'right',
                cell: (o) => (
                  <ActionMenu label={`Actions for ${o.name}`} actions={[
                    { label: 'Edit', icon: 'edit', onSelect: () => setForm({ what: 'opportunity', opportunity: o }) },
                    { label: 'New quote', icon: 'request_quote', hidden: d.archived || !['prospecting', 'proposal', 'negotiation'].includes(o.stage), onSelect: () => void act(async () => router.push(quoteHref((await createQuote(o.id)).id))) },
                    { label: 'Remove', icon: 'delete', hidden: o.stage === 'won', onSelect: () => { if (window.confirm(`Remove “${o.name}” and its quotes?`)) void act(() => deleteOpportunity(o.id), 'Opportunity removed.'); } },
                  ]} />
                ),
              },
            ]}
            empty={opps.data && <p className="text-sm text-muted-foreground">No opportunities with {d.name} yet.</p>}
          />
        </Section>
        <Section title="Quotes" description="Write one from an opportunity's menu.">
          <QuotesTable quotes={rows(offers.data)} empty={offers.data && <p className="text-sm text-muted-foreground">No quotes for {d.name} yet.</p>} />
        </Section>
        <Section title="Invoices" actions={<Button size="sm" variant="outline" disabled={d.archived} onClick={() => setForm({ what: 'invoice' })}><Icon name="add" size={16} /> New invoice</Button>}>
          <CrmInvoicesTable invoices={rows(bills.data)} empty={bills.data && <p className="text-sm text-muted-foreground">No invoices for {d.name} yet. Invoice an accepted quote or a contract from its page.</p>} />
        </Section>
        <Section title="Contracts" actions={<Button size="sm" variant="outline" disabled={d.archived} onClick={() => setForm({ what: 'contract' })}><Icon name="add" size={16} /> New contract</Button>}>
          <ContractsTable contracts={rows(deals.data).filter((k) => k.customerId === id)} reload={deals.reload} empty={deals.data && <p className="text-sm text-muted-foreground">No contracts yet. Winning an opportunity drafts one.</p>} />
        </Section>
        <ClientDocumentsSection customerId={id} customerName={d.name} archived={d.archived} opened={document} onChanged={deals.reload} />
      </RecordLayout>
      {form?.what === 'customer' && <CustomerForm customer={d} onClose={close} onSaved={() => void c.reload()} />}
      {form?.what === 'opportunity' && <OpportunityForm customerId={id} opportunity={form.opportunity} onClose={close} onSaved={() => { void opps.reload(); void c.reload(); }} />}
      {form?.what === 'invoice' && <NewCrmInvoiceForm customers={[]} customerId={id} onClose={close} />}
      {form?.what === 'contract' && <ContractForm customerId={id} onClose={close} onSaved={() => void deals.reload()} />}
      {form?.what === 'lost' && form.opportunity && <LostForm opportunity={form.opportunity} onClose={close} onSaved={() => { void opps.reload(); void c.reload(); }} />}
      {form?.what === 'contact' && (
        <RecordForm
          title={form.contact ? 'Edit contact' : 'New contact'}
          submitLabel={form.contact ? 'Save' : 'Add contact'}
          initial={form.contact ? { ...form.contact, id: '', main: form.contact.main ? 'yes' : 'no' } : { main: rows(people.data).length === 0 ? 'yes' : 'no' }}
          fields={[
            { key: 'name', label: 'Name', required: true, maxLength: 120 },
            { key: 'jobTitle', label: 'Job title', maxLength: 120 },
            { key: 'email', label: 'Email', type: 'email', maxLength: 254 },
            { key: 'phone', label: 'Phone', maxLength: 40 },
            { key: 'main', label: 'Main contact', type: 'select', required: true, options: [{ value: 'yes', label: 'Yes, contact them first' }, { value: 'no', label: 'No' }] },
          ]}
          onSubmit={async (v) => { await saveContact(id, form.contact?.id ?? null, { ...v, main: v.main === 'yes' }); await people.reload(); }}
          onClose={close}
        />
      )}
    </Page>
  );
}

function History({ customerId, people }: { customerId: string; people: Contact[] }) {
  // Contacts bring mail with them, so the history is read again when they change.
  const h = useData(`customer-${customerId}-history-${people.map((p) => p.email).join()}`, () => history(customerId), []);
  const act = useAct(h.reload);
  const [kind, setKind] = useState('note');
  const [body, setBody] = useState('');
  const [who, setWho] = useState('');
  const [when, setWhen] = useState('');
  const items = rows(h.data);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    await act(async () => {
      await addHistory(customerId, { kind, body, contactId: who || null, happenedAt: when ? new Date(`${when}T12:00:00`).toISOString() : null });
      setBody('');
      setWhen('');
    });
  }

  return (
    <Section title="History" description="Notes, calls and meetings, with mail from the mailboxes you can open.">
      <form onSubmit={add} className="space-y-4 rounded-lg border border-border bg-card p-4">
        <Field id="h-body" label="What happened?">
          <Textarea id="h-body" rows={3} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        <FormRow>
          <Field id="h-kind" label="Kind"><Dropdown id="h-kind" className="w-32" value={kind} onChange={setKind} options={['note', 'call', 'meeting', 'email'].map((k) => ({ value: k, label: words(k) }))} /></Field>
          {people.length > 0 && <Field id="h-who" label="With"><PersonSelect id="h-who" className="w-44" value={who} onChange={setWho} people={people.map((p) => ({ membershipId: p.id, name: p.name }))} noneLabel="Nobody in particular" /></Field>}
          <Field id="h-when" label="When"><Input id="h-when" type="date" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
          <Button type="submit" disabled={!body.trim()} className="ml-auto">Add to history</Button>
        </FormRow>
      </form>
      {h.error && <p role="alert" className="text-sm text-destructive">{h.error}</p>}
      {h.data && items.length === 0 && <EmptyState icon="history" title="Nothing here yet" description="Write down the first call or meeting." />}
      <ol className="space-y-4">
        {items.map((i) => (
          <li key={`${i.kind}-${i.id}`} className="flex gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground"><Icon name={KINDS[i.kind].icon} size={16} /></span>
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{KINDS[i.kind].label}</span>
                {i.contactName && ` with ${i.contactName}`}{i.authorName && ` · ${i.authorName}`} · <time dateTime={i.happenedAt}>{shortDate(i.happenedAt)}</time>
              </p>
              {i.link ? (
                <p className="mt-1"><Link href={i.link} className="font-medium text-foreground hover:underline">{i.title || 'No subject'}</Link><span className="block truncate text-muted-foreground">{i.body}</span></p>
              ) : (
                <FormattedText text={i.body} className="mt-1" />
              )}
            </div>
            {i.canDelete && <Button size="icon-sm" variant="ghost" aria-label={`Delete this ${KINDS[i.kind].label.toLowerCase()}`} onClick={() => { if (window.confirm('Delete this from the history?')) void act(() => deleteHistory(customerId, i.id)); }}><Icon name="delete" size={16} /></Button>}
          </li>
        ))}
      </ol>
    </Section>
  );
}

function FollowUpList({ customerId }: { customerId: string }) {
  const me = useMe();
  const people = usePeople();
  const f = useData(`customer-${customerId}-follow-ups`, () => followUps(customerId), { items: [], hidden: 0 });
  const [adding, setAdding] = useState(false);
  const projects = useData(adding ? 'work-projects' : null, () => listProjects(), []);
  const items = f.data?.items ?? [];
  const usable = rows(projects.data).filter((p) => canEdit(p.access));
  return (
    <Section title="Follow-ups" size="card" actions={<Button size="sm" variant="ghost" onClick={() => setAdding(true)}><Icon name="add" size={16} /> Add follow-up</Button>}>
      {f.data && items.length === 0 && <p className="text-sm text-muted-foreground">Nothing planned.</p>}
      {items.length > 0 && (
        <List>
          {items.map((t) => (
            <ListRow
              key={t.taskId}
              title={<Link href={`/work/tasks/${t.key}`} className={cn('hover:underline', t.done && 'text-muted-foreground line-through')}>{t.title}</Link>}
              detail={[t.assigneeName, t.statusName, t.dueDate && `due ${shortDate(t.dueDate)}`].filter(Boolean).join(' · ')}
            />
          ))}
        </List>
      )}
      {!!f.data?.hidden && <p className="text-xs text-muted-foreground">{plural(f.data.hidden, 'more is', 'more are')} in projects you can&apos;t open.</p>}
      {adding && projects.data && (
        <RecordForm
          title="New follow-up"
          description={usable.length ? 'This makes a task. Whoever it is for is reminded on the day.' : 'A follow-up is a task, so it needs a project you can edit. Create one in Work first.'}
          submitLabel="Add follow-up"
          initial={{ assigneeId: me.user.membershipId, projectId: usable[0]?.id ?? '' }}
          fields={[
            { key: 'title', label: 'What needs doing', required: true, maxLength: 300 },
            { key: 'dueDate', label: 'When', type: 'date', required: true, half: true },
            { key: 'assigneeId', label: 'Who', type: 'person', required: true, half: true, people: people.pickable },
            { key: 'projectId', label: 'Project', type: 'select', required: true, options: usable.map((p) => ({ value: p.id, label: p.name })) },
          ]}
          onSubmit={async (v) => { await addFollowUp(customerId, v); await f.reload(); }}
          onClose={() => setAdding(false)}
        />
      )}
    </Section>
  );
}

function Onboarding({ items, act, customerId }: { items: { id: string; title: string; done: boolean }[]; act: ReturnType<typeof useAct>; customerId: string }) {
  const [adding, setAdding] = useState(false);
  return (
    <Section title="Onboarding" size="card" actions={<Button size="sm" variant="ghost" onClick={() => setAdding(true)}><Icon name="add" size={16} /> Add step</Button>}>
      {items.length === 0 && <p className="text-sm text-muted-foreground">Steps appear when an opportunity is won, or add your own.</p>}
      {items.length > 0 && (
        <List>
          {items.map((s) => (
            <ListRow key={s.id} actions={<Button size="icon-sm" variant="ghost" aria-label={`Remove step ${s.title}`} onClick={() => void act(() => deleteOnboarding(customerId, s.id))}><Icon name="close" size={16} /></Button>}>
              <label htmlFor={`step-${s.id}`} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                <Checkbox id={`step-${s.id}`} checked={s.done} onCheckedChange={(v) => void act(() => tickOnboarding(s.id, v === true))} />
                <span className={cn('min-w-0 break-words', s.done ? 'text-muted-foreground line-through' : 'text-foreground')}>{s.title}</span>
              </label>
            </ListRow>
          ))}
        </List>
      )}
      {adding && <RecordForm title="New onboarding step" submitLabel="Add step" fields={[{ key: 'title', label: 'Step', required: true, maxLength: 160 }]} onSubmit={(v) => act(() => addOnboarding(customerId, v.title!))} onClose={() => setAdding(false)} />}
    </Section>
  );
}
