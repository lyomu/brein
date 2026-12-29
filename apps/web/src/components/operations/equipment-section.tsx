'use client';

import Link from '@/lib/nav';
import { Badge, Button, Icon, List, ListRow, Section } from '@company-brain/design-system';

import { plural, useAct, words } from '@/components/records/parts';
import { equipment, returnEquipment, type Equipment } from '@/lib/operations';
import { useData } from '@/lib/use-data';

/**
 * The assets and licence seats one person holds. Shown to them and to managers; anyone else sees nothing.
 * With returnable, a manager can take it all back (on a leaving checklist).
 */
export function EquipmentSection({ personId, returnable = false, onReturned, size = 'section' }: { personId: string; returnable?: boolean; onReturned?: () => void; size?: 'section' | 'card' }) {
  const d = useData(`equipment-${personId}`, () => equipment(personId), null as Equipment | null);
  const act = useAct(d.reload);
  if (!d.data || !Array.isArray(d.data.assets) || !Array.isArray(d.data.licences)) return null;
  const { assets, licences, canReturn, personName } = d.data;
  const nothing = assets.length === 0 && licences.length === 0;

  const takeBack = () => {
    if (!window.confirm(`Take back everything ${personName} holds? ${plural(assets.length, 'asset')} go back into stock and ${plural(licences.length, 'seat')} are freed.`)) return;
    void act(async () => {
      await returnEquipment(personId);
      onReturned?.();
    }, 'Everything is back');
  };

  return (
    <Section
      title="Equipment"
      size={size}
      description={nothing ? undefined : `${plural(assets.length, 'asset')} and ${plural(licences.length, 'licence seat')}.`}
      actions={returnable && canReturn && !nothing && <Button size="sm" variant="outline" onClick={takeBack}><Icon name="assignment_return" size={16} /> Take everything back</Button>}
    >
      {nothing && <p className="text-sm text-muted-foreground">{returnable ? 'Nothing to return.' : 'No equipment or licences.'}</p>}
      {!nothing && (
        <List>
          {assets.map((a) => (
            <ListRow
              key={a.id}
              leading={<Icon name="devices" size={18} className="text-muted-foreground" />}
              title={<Link href={`/operations/assets/${a.id}`} className="hover:underline">{a.name}</Link>}
              detail={[a.tag, [a.make, a.model].filter(Boolean).join(' '), words(a.category)].filter(Boolean).join(' · ')}
              meta={a.condition !== 'good' && a.condition !== 'new' ? <Badge variant="warning">{words(a.condition)}</Badge> : undefined}
            />
          ))}
          {licences.map((l) => (
            <ListRow
              key={l.id}
              leading={<Icon name="key" size={18} className="text-muted-foreground" />}
              title={<Link href={`/operations/licences/${l.id}`} className="hover:underline">{l.name}</Link>}
              detail={['Licence seat', l.vendor].filter(Boolean).join(' · ')}
            />
          ))}
        </List>
      )}
    </Section>
  );
}
