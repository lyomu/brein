'use client';

import { useState } from 'react';
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Icon,
  Input,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { PageContainer, PageHeader } from '@/components/shell/page-header';
import { client, errorMessage, unwrap } from '@/lib/api';
import { sampleLocations } from '@/lib/sample-data';
import { can, useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { TimeZonePicker } from '@/components/time-zone-picker';

/** Administration → Locations: the offices (and "Remote") people can be based at. */
export function LocationsAdmin() {
  const me = useMe();
  const mayManage = can(me, 'org.manage');
  const locations = useData('locations', () => unwrap(client.GET('/api/v1/locations')), sampleLocations);
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; timezone: string } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const saveEdit = async () => {
    if (!editing) return;
    setEditError(null);
    try {
      await unwrap(client.PUT('/api/v1/locations/{id}', { params: { path: { id: editing.id } }, body: { name: editing.name, timezone: editing.timezone.trim() || null } }));
      toast.success('Location saved.');
      setEditing(null);
      void locations.reload();
    } catch (e) {
      setEditError(errorMessage(e));
    }
  };

  return (
    <PageContainer>
      <PageHeader title="Locations" description="Offices and places people are based. Each person picks one on their profile." />
      {mayManage && (
        <Card>
          <form
            className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                await unwrap(client.POST('/api/v1/locations', { body: { name, timezone: timezone.trim() || null } }));
                toast.success(`${name.trim()} added.`);
                setName('');
                setTimezone('');
                void locations.reload();
              } catch (err) {
                setError(errorMessage(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Field id="location-name" label="Name">
              <Input id="location-name" required maxLength={120} placeholder="Nairobi office" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field id="location-tz" label="Time zone (optional)">
              <TimeZonePicker id="location-tz" noneLabel="Workspace time zone" value={timezone} onChange={setTimezone} />
            </Field>
            <Button type="submit" disabled={busy}>
              <Icon name="add" size={18} /> Add
            </Button>
            <div className="sm:col-span-3">
              <FormError message={error} />
            </div>
          </form>
        </Card>
      )}
      {locations.error && (
        <p role="alert" className="text-sm text-destructive">
          {locations.error}
        </p>
      )}
      {locations.data && locations.data.length === 0 ? (
        <EmptyState icon="location_on" title="No locations yet" description={mayManage ? 'Add your first office above.' : 'An admin hasn’t added any yet.'} />
      ) : (
        <Card padding="none">
          <ul className="divide-y divide-border" aria-label="Locations">
            {(locations.data ?? []).map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-5 py-3">
                <Icon name="location_on" size={18} className="text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{l.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {l.timezone ?? 'No time zone'} · {l.members === 1 ? '1 person' : `${l.members} people`}
                  </p>
                </div>
                {mayManage && (
                  <Button variant="ghost" size="sm" aria-label={`Edit ${l.name}`} onClick={() => { setEditError(null); setEditing({ id: l.id, name: l.name, timezone: l.timezone ?? '' }); }}>
                    Edit
                  </Button>
                )}
                {mayManage && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${l.name}`}
                    onClick={async () => {
                      try {
                        await unwrap(client.DELETE('/api/v1/locations/{id}', { params: { path: { id: l.id } } }));
                        toast(`${l.name} removed. People based there now have no location.`);
                        void locations.reload();
                      } catch (e) {
                        toast.error(errorMessage(e));
                      }
                    }}
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit location</DialogTitle>
          </DialogHeader>
          {editing && (
            <form id="edit-location" className="space-y-4" onSubmit={(e) => { e.preventDefault(); void saveEdit(); }}>
              <Field id="edit-location-name" label="Name">
                <Input id="edit-location-name" required maxLength={120} value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </Field>
              <Field id="edit-location-tz" label="Time zone (optional)">
                <TimeZonePicker id="edit-location-tz" noneLabel="Workspace time zone" value={editing.timezone} onChange={(v) => setEditing({ ...editing, timezone: v })} />
              </Field>
              <FormError message={editError} />
            </form>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit" form="edit-location" disabled={!editing?.name.trim()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
