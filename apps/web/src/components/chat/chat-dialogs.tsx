'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  CheckField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Heading,
  Icon,
  Input,
  toast,
} from '@company-brain/design-system';

import { PeoplePicker } from '@/components/people/people-picker';
import { PersonAvatar } from '@/components/people/person-avatar';
import { client, errorMessage, unwrap } from '@/lib/api';
import { addToChannel, createChannel, createGroup, getChannel, joinChannel, openDm, type Channel } from '@/lib/chat';
import { sampleMembers } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';

export type NewKind = 'channel' | 'announcement' | 'message';

export function NewChat({ kind, open, onOpenChange, onDone }: { kind: NewKind; open: boolean; onOpenChange: (open: boolean) => void; onDone: (c: Channel) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        {/* Mounted only while open, so it starts empty each time. */}
        {open && <NewChatForm kind={kind} onCancel={() => onOpenChange(false)} onDone={onDone} />}
      </DialogContent>
    </Dialog>
  );
}

function NewChatForm({ kind, onCancel, onDone }: { kind: NewKind; onCancel: () => void; onDone: (c: Channel) => void }) {
  const me = useMe();
  const dms = kind === 'message';
  const people = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const [name, setName] = useState('');
  const [topic, setTopic] = useState('');
  const [priv, setPriv] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const others = (Array.isArray(people.data) ? people.data : []).filter((p) => p.membershipId !== me.user.membershipId);
  const title = dms ? 'New message' : kind === 'announcement' ? 'New announcement channel' : 'Create a channel';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (dms) onDone(picked.length === 1 ? await openDm(picked[0]!) : await createGroup(picked, name.trim() || undefined));
      else onDone(await createChannel({ name: name.trim().replace(/^#/, ''), topic: topic.trim() || undefined, isPrivate: priv, announcement: kind === 'announcement' }));
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label={title} className="space-y-5">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          {dms ? 'Pick one person, or several for a group conversation.' : 'Channels keep a topic, a team or a project in one place.'}
        </DialogDescription>
      </DialogHeader>
      {dms ? (
        <>
          <PeoplePicker people={others} picked={picked} onChange={setPicked} />
          {picked.length > 1 && (
            <Field id="chat-group-name" label="Group name (optional)">
              <Input id="chat-group-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          )}
        </>
      ) : (
        <>
          <Field id="chat-new-name" label="Name">
            <div className="relative">
              <Icon name={priv ? 'lock' : 'tag'} size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input id="chat-new-name" className="pl-8" placeholder="e.g. plan-budget" maxLength={80} value={name} autoFocus required onChange={(e) => setName(e.target.value)} />
            </div>
          </Field>
          <Field id="chat-new-topic" label="Topic (optional)">
            <Input id="chat-new-topic" maxLength={300} placeholder="What is this channel about?" value={topic} onChange={(e) => setTopic(e.target.value)} />
          </Field>
          <CheckField id="chat-new-private" label="Make private: only invited people can find and read it">
            <Checkbox id="chat-new-private" checked={priv} onCheckedChange={(v) => setPriv(v === true)} />
          </CheckField>
        </>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={busy || (dms ? picked.length === 0 : !name.trim())}>{dms ? 'Start' : 'Create'}</Button>
      </DialogFooter>
    </form>
  );
}

/** Every channel the person can find: public ones, and private ones they are in. */
export function BrowseChannels({ open, onOpenChange, channels, onOpen, onCreate, onJoined }: {
  open: boolean; onOpenChange: (open: boolean) => void; channels: Channel[]; onOpen: (c: Channel) => void; onCreate: () => void; onJoined: () => void;
}) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const list = channels
    .filter((c) => c.kind === 'channel' && !c.archived)
    .filter((c) => !q.trim() || `${c.name} ${c.topic}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  async function join(c: Channel) {
    setBusy(c.id);
    try {
      const joined = await joinChannel(c.id);
      onJoined();
      onOpen(joined);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Browse channels</DialogTitle>
          <DialogDescription>Join a channel to follow it, or open one to read it first.</DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <label htmlFor="browse-channels" className="sr-only">Search channels</label>
            <Input id="browse-channels" className="pl-8" placeholder="Search channels" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          </div>
          <Button variant="secondary" onClick={onCreate}><Icon name="add" size={16} /> Create</Button>
        </div>
        <p className="text-xs text-muted-foreground">{list.length === 1 ? '1 channel' : `${list.length} channels`}</p>
        <ul aria-label="Channels" className="-mx-2 max-h-96 divide-y divide-border overflow-y-auto">
          {list.map((c) => (
            <li key={c.id} className="group flex items-center gap-3 px-2 py-2.5">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(c)}>
                <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Icon name={c.isPrivate ? 'lock' : c.announcement ? 'campaign' : 'tag'} size={16} /> {c.name}
                  {c.joined && <Badge variant="neutral" className="ml-1">Joined</Badge>}
                </span>
                {c.topic && <span className="block truncate text-xs text-muted-foreground">{c.topic}</span>}
              </button>
              {c.joined ? (
                <Button size="sm" variant="ghost" onClick={() => onOpen(c)}>Open</Button>
              ) : (
                <Button size="sm" variant="secondary" disabled={busy === c.id} onClick={() => void join(c)}>Join</Button>
              )}
            </li>
          ))}
          {list.length === 0 && <li className="px-2 py-8 text-center text-sm text-muted-foreground">No channels match. Create one?</li>}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Who is in a channel or group. Its admins can add more people. */
export function ChannelPeople({ channel, open, onOpenChange, onChanged }: { channel: Channel; open: boolean; onOpenChange: (open: boolean) => void; onChanged: () => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">{open && <ChannelPeopleForm channel={channel} onClose={() => onOpenChange(false)} onChanged={onChanged} />}</DialogContent>
    </Dialog>
  );
}

function ChannelPeopleForm({ channel, onClose, onChanged }: { channel: Channel; onClose: () => void; onChanged: () => void }) {
  const mayAdd = channel.admin && !channel.archived;
  const people = useData(mayAdd ? 'members' : null, () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const full = useData(`chat-channel-${channel.id}`, () => getChannel(channel.id), channel);
  const here = Array.isArray(full.data?.members) ? full.data.members : [];
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await addToChannel(channel.id, picked);
      toast(picked.length === 1 ? 'Added 1 person.' : `Added ${picked.length} people.`);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={add} aria-label="People" className="space-y-5">
      <DialogHeader>
        <DialogTitle>People in {channel.name}</DialogTitle>
        <DialogDescription>{mayAdd ? 'New people can read earlier messages too.' : 'Only an admin of this channel can add people.'}</DialogDescription>
      </DialogHeader>
      {full.error && <p role="alert" className="text-sm text-destructive">{full.error}</p>}
      <ul aria-label="Already here" className="max-h-56 space-y-2 overflow-y-auto">
        {here.map((p) => (
          <li key={p.id} className="flex items-center gap-3 text-sm text-foreground"><PersonAvatar membershipId={p.id} name={p.name} size="sm" /> {p.name}</li>
        ))}
      </ul>
      {mayAdd && (
        <div className="space-y-3 border-t border-border pt-5">
          <Heading as="h3" size="card">Add people</Heading>
          {people.error && <p role="alert" className="text-sm text-destructive">{people.error}</p>}
          {full.data && <PeoplePicker people={Array.isArray(people.data) ? people.data : []} exclude={here.map((p) => p.id)} picked={picked} onChange={setPicked} />}
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
        {mayAdd && <Button type="submit" disabled={busy || picked.length === 0}>Add</Button>}
      </DialogFooter>
    </form>
  );
}
