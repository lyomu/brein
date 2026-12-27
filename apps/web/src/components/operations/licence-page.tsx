'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Button, Field, FormRow, Icon, List, ListRow, Page, Section } from '@company-brain/design-system';

import { PersonSelect } from '@/components/people/people-picker';
import { FormattedText } from '@/components/formatted-text';
import { PersonAvatar } from '@/components/people/person-avatar';
import { Facts, plural, RecordLayout, useAct, usePeople } from '@/components/records/parts';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/dates';
import { moneyIn } from '@/lib/money';
import { deleteLicence, getLicence, giveSeat, takeSeat, type LicenceDetail } from '@/lib/operations';
import { useData } from '@/lib/use-data';

import { LicenceForm } from './asset-forms';
import { useHomeCurrency } from './ops-parts';

type Event = LicenceDetail['history'][number];

const BILLED: Record<string, string> = { monthly: 'Monthly', yearly: 'Yearly', one_off: 'Once' };

/** One line of a licence's history, in words. */
const said = (e: Event) => {
  const who = e.personName ?? 'someone who has left';
  return e.kind === 'added' ? `Added${e.detail ? ` with ${e.detail}` : ''}`
    : e.kind === 'seat_given' ? `Seat given to ${who}`
    : e.kind === 'seat_taken' ? `Seat taken back from ${who}`
    : `Changed: ${e.detail}`;
};

const daysTo = (day: string) => Math.round((new Date(`${day}T00:00:00`).getTime() - new Date(new Date().toLocaleDateString('en-CA') + 'T00:00:00').getTime()) / 86_400_000);

/** One licence: what it costs, when it renews or expires, who has a seat, and what has changed. */
export function LicencePage({ id }: { id: string }) {
  const router = useRouter();
  const home = useHomeCurrency();
  const people = usePeople();
  const d = useData(`licence-${id}`, () => getLicence(id), null as LicenceDetail | null);
  const act = useAct(d.reload);
  const [editing, setEditing] = useState(false);
  const [who, setWho] = useState('');
  const crumb = <Link href="/operations/assets?tab=licences" className="hover:underline">Licences</Link>;
  if (!d.data) return <Page title={d.error ? 'Licence' : 'Loading…'} breadcrumb={crumb}>{d.error && <p role="alert" className="text-sm text-destructive">{d.error}</p>}</Page>;

  const { licence: l, holders, history, canEdit } = d.data;
  const free = l.seats - l.seatsUsed;
  const options = people.options.filter((p) => !holders.some((h) => h.personId === p.value));
  const left = l.renewsOn ? daysTo(l.renewsOn) : null;
  const ends = l.renewal === 'expires' ? 'Expires' : 'Renews';

  async function remove() {
    if (!window.confirm(`Delete ${l.name}? ${l.seatsUsed ? `The ${plural(l.seatsUsed, 'seat')} in use are freed. ` : ''}This can't be undone.`)) return;
    try {
      await deleteLicence(id);
      router.push('/operations/assets?tab=licences');
    } catch (err) {
      window.alert(errorMessage(err));
    }
  }

  return (
    <Page
      title={l.name}
      breadcrumb={crumb}
      description={l.vendor || undefined}
      actions={canEdit && (
        <>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}><Icon name="edit" size={16} /> Edit</Button>
          <Button size="sm" variant="ghost" onClick={() => void remove()}><Icon name="delete" size={16} /> Delete</Button>
        </>
      )}
    >
      <RecordLayout
        aside={
          <>
            <Section title="Details" size="card">
              <Facts
                items={[
                  { label: 'Seats', value: <span className="flex flex-wrap items-center gap-2">{l.seatsUsed} of {l.seats} used{free <= 0 && <Badge variant="warning">Full</Badge>}</span> },
                  { label: ends, value: l.renewsOn && left != null && <span className={left < 0 ? 'font-medium text-destructive' : left <= 30 ? 'font-medium text-warning-subtle-foreground' : undefined}>{shortDate(l.renewsOn)}{left < 0 ? ', passed' : `, in ${plural(left, 'day')}`}</span> },
                  { label: 'Billed', value: BILLED[l.billing] ?? l.billing },
                  ...(canEdit
                    ? [
                        { label: 'Cost', value: l.costCents != null && `${moneyIn(l.costCents, home)}${l.costPerSeat ? ' a seat' : ''}${l.billing === 'monthly' ? ' a month' : l.billing === 'yearly' ? ' a year' : ''}` },
                        { label: 'A year', value: l.yearlyCostCents != null && l.billing !== 'one_off' && moneyIn(l.yearlyCostCents, home) },
                        { label: 'Per seat used', value: l.yearlyCostCents != null && l.seatsUsed > 0 && l.billing !== 'one_off' && `${moneyIn(Math.round(l.yearlyCostCents / l.seatsUsed), home)} a year` },
                      ]
                    : []),
                ]}
              />
            </Section>
            {l.notes && <Section title="Notes" size="card"><FormattedText text={l.notes} /></Section>}
          </>
        }
      >
        <Section title="Seats">
          {!canEdit && <p className="text-sm text-muted-foreground">{l.mine ? 'You have a seat.' : 'You have no seat.'}</p>}
          {canEdit && (
            <>
              {free > 0 ? (
                <FormRow>
                  <Field id="licence-seat-who" label="Give a seat to" className="flex-1">
                    <PersonSelect id="licence-seat-who" value={who} onChange={setWho} people={options.map((o) => ({ membershipId: o.value, name: o.label }))} placeholder="Choose a person" />
                  </Field>
                  <Button disabled={!who} onClick={() => { void act(() => giveSeat(id, who)); setWho(''); }}>Give seat</Button>
                </FormRow>
              ) : (
                <p className="text-sm text-muted-foreground">All {l.seats} seats are in use. Take one back or add seats to give another.</p>
              )}
              {holders.length === 0 && <p className="text-sm text-muted-foreground">Nobody has a seat yet.</p>}
              {holders.length > 0 && (
                <List>
                  {holders.map((h) => (
                    <ListRow
                      key={h.personId}
                      leading={<PersonAvatar membershipId={h.personId} name={h.name} size="sm" />}
                      title={<Link href={`/people/${h.personId}`} className="hover:underline">{h.name}</Link>}
                      actions={<Button size="sm" variant="ghost" aria-label={`Take back the seat of ${h.name}`} onClick={() => void act(() => takeSeat(id, h.personId))}>Take back</Button>}
                    />
                  ))}
                </List>
              )}
            </>
          )}
        </Section>
        {canEdit && (
          <Section title="History">
            {history.length === 0 && <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>}
            {history.length > 0 && (
              <List>
                {history.map((e) => <ListRow key={e.id} title={said(e)} detail={`by ${e.actorName}`} meta={<time dateTime={e.createdAt}>{shortDate(e.createdAt)}</time>} />)}
              </List>
            )}
          </Section>
        )}
      </RecordLayout>
      {editing && <LicenceForm licence={l} currency={home} onClose={() => setEditing(false)} onSaved={() => void d.reload()} />}
    </Page>
  );
}
