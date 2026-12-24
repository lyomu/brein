'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Dropdown,
  Field,
  FormRow,
  FormStack,
  Input,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';
import { sampleMembers } from '@/lib/sample-data';
import { useMe } from '@/lib/session';
import { useData } from '@/lib/use-data';
import { canEdit, createTask, listProjects, PRIORITIES, taskHref } from '@/lib/work';

/** Adds a task to a project from anywhere. It is assigned to you unless you choose someone else. */
export function NewTaskDialog({ projectId: startIn, onClose, onCreated }: { projectId?: string; onClose: () => void; onCreated?: () => void }) {
  const me = useMe();
  const router = useRouter();
  const projects = useData('work-projects', () => listProjects(), []);
  const members = useData('members', () => unwrap(client.GET('/api/v1/members')), sampleMembers);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [assignee, setAssignee] = useState(me.user.membershipId);
  const [priority, setPriority] = useState('0');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  const choices = (Array.isArray(projects.data) ? projects.data : []).filter((p) => canEdit(p.access) && !p.archived);
  const projectId = picked ?? (choices.some((p) => p.id === startIn) ? startIn! : choices.length === 1 ? choices[0]!.id : '');
  const others = (Array.isArray(members.data) ? members.data : []).filter((m) => m.status === 'active' && m.membershipId !== me.user.membershipId);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const made = await createTask(projectId, {
        title: title.trim(),
        description: description.trim() || undefined,
        assigneeId: assignee || undefined,
        priority: Number(priority),
        dueDate: due || undefined,
      });
      onCreated?.();
      onClose();
      toast.success(`${made.key} added.`, { action: { label: 'Open', onClick: () => router.push(taskHref(made.key)) } });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>New task</DialogTitle>
            <DialogDescription>
              {projects.data && choices.length === 0 ? 'Every task belongs to a project. Create a project first.' : 'Only the task and its project are needed.'}
            </DialogDescription>
          </DialogHeader>
          <FormStack className="py-4">
            <Field id="new-task-title" label="Task">
              <Input id="new-task-title" required autoFocus maxLength={300} placeholder="What needs doing?" value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field id="new-task-project" label="Project">
              <Dropdown id="new-task-project" value={projectId} onChange={setPicked} options={[{ value: '', label: 'Choose a project' }, ...choices.map((p) => ({ value: p.id, label: p.name }))]} />
            </Field>
            <Field id="new-task-description" label="Description">
              <Textarea id="new-task-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <Field id="new-task-assignee" label="Assignee">
              <Dropdown id="new-task-assignee" value={assignee} onChange={setAssignee} options={[{ value: me.user.membershipId, label: `${me.user.name} (you)` }, ...others.map((m) => ({ value: m.membershipId, label: m.name })), { value: '', label: 'No one yet' }]} />
            </Field>
            <FormRow>
              <Field id="new-task-priority" label="Priority">
                <Dropdown id="new-task-priority" value={priority} onChange={setPriority} options={PRIORITIES.map((p) => ({ value: String(p.key), label: p.label }))} />
              </Field>
              <Field id="new-task-due" label="Due">
                <Input id="new-task-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              </Field>
            </FormRow>
          </FormStack>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy || !projectId || !title.trim()}>Add task</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
