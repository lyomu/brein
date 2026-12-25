'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Button,
  Dropdown,
  Field,
  Heading,
  Input,
  Label,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { addNote, assignThread, listLinks, listNotes, removeLink, setThreadStatus, threadToTask, type Mailbox, type ThreadRow } from '@/lib/mail';
import { useData } from '@/lib/use-data';
import { listProjects } from '@/lib/work';

/** The conversation's side panel: shared-inbox work (status, who has it, internal notes), linked items and making a task. */
export function ThreadDetails({
  open,
  onOpenChange,
  thread,
  mailbox,
  myId,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  thread: ThreadRow;
  mailbox: Mailbox;
  myId: string | null | undefined;
  onChanged: () => void;
}) {
  const shared = mailbox.kind === 'shared';
  const notes = useData(open && shared ? `notes-${thread.id}` : null, () => listNotes(thread.id), []);
  const links = useData(open ? `links-${thread.id}` : null, () => listLinks(thread.id), []);
  const projects = useData(open ? 'work-projects' : null, () => listProjects(), []);
  const [note, setNote] = useState('');
  const [project, setProject] = useState('');

  async function run(p: Promise<unknown>, after?: () => void) {
    try {
      await p;
      after?.();
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  const writable = (Array.isArray(projects.data) ? projects.data : []).filter((p) => p.access === 'owner' || p.access === 'editor');

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Details</SheetTitle>
          <SheetDescription className="truncate">{thread.subject || '(no subject)'}</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-6">
          {shared && (
            <section aria-labelledby="mail-work" className="space-y-3">
              <Heading id="mail-work" size="card">Shared inbox</Heading>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <Label htmlFor="mail-status" className="mb-1 block text-xs text-muted-foreground">Status</Label>
                  <Dropdown id="mail-status" className="w-32" value={thread.status}
                    onChange={(v) => void run(setThreadStatus(thread.id, v), onChanged)}
                    options={[{ value: 'open', label: 'Open' }, { value: 'waiting', label: 'Waiting' }, { value: 'closed', label: 'Closed' }]} />
                </div>
                <Button size="sm" variant="secondary" onClick={() => myId && void run(assignThread(thread.id, thread.assigneeId === myId ? null : myId), onChanged)}>
                  {thread.assigneeId === myId ? 'Unassign me' : thread.assigneeId ? 'Take over' : 'Assign to me'}
                </Button>
              </div>
              <div>
                <Heading size="card" className="text-sm">Internal notes</Heading>
                <p className="text-xs text-muted-foreground">Only people in this inbox see these. They are never sent.</p>
                <ul className="mt-2 space-y-1.5">
                  {(Array.isArray(notes.data) ? notes.data : []).map((n) => (
                    <li key={n.id} className="rounded-md bg-warning-subtle px-3 py-2 text-sm">
                      <span className="font-medium text-foreground">{n.authorName}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{new Date(n.createdAt).toLocaleString()}</span>
                      <p className="mt-0.5 whitespace-pre-line text-body">{n.body}</p>
                    </li>
                  ))}
                </ul>
                <form className="mt-2 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(addNote(thread.id, note), () => { setNote(''); void notes.reload(); }); }}>
                  <Field id="mail-note" label="Add a note" className="flex-1"><Input id="mail-note" required value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                  <Button size="sm" type="submit" variant="secondary">Add</Button>
                </form>
              </div>
            </section>
          )}
          <section aria-labelledby="mail-linked" className="space-y-2">
            <Heading id="mail-linked" size="card">Linked</Heading>
            <ul className="space-y-1">
              {(Array.isArray(links.data) ? links.data : []).map((l) => (
                <li key={l.id} className="flex items-center gap-2 text-sm">
                  <span className="w-16 shrink-0 capitalize text-muted-foreground">{l.type}</span>
                  {l.type === 'customer' && l.visible ? (
                    <Link href={`/operations/customers/${l.entityId}`} className="min-w-0 flex-1 truncate text-foreground hover:underline">{l.label}</Link>
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-foreground">{l.label ?? 'Private item'}</span>
                  )}
                  <Button size="sm" variant="ghost" aria-label={`Remove link to ${l.label ?? 'private item'}`} onClick={() => void run(removeLink(l.id), () => void links.reload())}>Remove</Button>
                </li>
              ))}
              {links.data && (Array.isArray(links.data) ? links.data : []).length === 0 && <li className="text-xs text-muted-foreground">Nothing linked yet. Senders who are CRM leads or customer contacts are linked automatically.</li>}
            </ul>
          </section>
          <section aria-labelledby="mail-task" className="space-y-2">
            <Heading id="mail-task" size="card">Make a task</Heading>
            <div className="flex items-end gap-2">
              <Field id="mail-project" label="Project" className="flex-1">
                <Dropdown id="mail-project" value={project} onChange={(v) => setProject(v)}
                  options={[{ value: '', label: 'Choose a project' }, ...writable.map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` }))]} />
              </Field>
              <Button size="sm" variant="secondary" disabled={!project}
                onClick={() => void run(threadToTask(thread.id, project), () => { setProject(''); void links.reload(); toast('Task created.'); })}>
                Create task
              </Button>
            </div>
          </section>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
