'use client';

import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormStack,
  Input,
  Textarea,
  toast,
} from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { people, platform, type Audience, type MessagePreview } from '@/lib/platform';

/**
 * Emails the owners and admins of one workspace, or of every active workspace on a plan. Shows who it reaches first;
 * any change to the message or audience needs a new preview before it can be sent.
 */
export function MessageDialog({ open, onOpenChange, workspace }: { open: boolean; onOpenChange: (o: boolean) => void; workspace?: { id: string; name: string } }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">{open && <MessageForm workspace={workspace} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  );
}

function MessageForm({ workspace, onClose }: { workspace?: { id: string; name: string }; onClose: () => void }) {
  const [plan, setPlan] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [preview, setPreview] = useState<MessagePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const to: Audience = workspace ? { workspaceId: workspace.id } : { plan: plan.trim() };
  const edit = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    set(e.target.value);
    setPreview(null);
  };

  async function run(step: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await step();
    } catch (err) {
      setError(errorMessage(err));
      setPreview(null);
    } finally {
      setBusy(false);
    }
  }

  const check = () => run(async () => setPreview(await platform.previewMessage(to, subject, body)));
  const send = (count: number) =>
    run(async () => {
      const sent = await platform.sendMessage(to, subject, body, count);
      toast.success(sent.delivered === sent.recipients ? `Sent to ${people(sent.recipients)}.` : `Sent to ${sent.delivered} of ${sent.recipients}; some emails didn’t go.`);
      onClose();
    });

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (preview) void send(preview.recipients);
        else void check();
      }}
    >
      <DialogHeader>
        <DialogTitle>{workspace ? `Message ${workspace.name}’s admins` : 'Message admins on a plan'}</DialogTitle>
        <DialogDescription>Owners and admins get it by email. It is recorded in the audit log.</DialogDescription>
      </DialogHeader>
      <FormStack>
        {!workspace && (
          <Field id="msg-plan" label="Plan" hint="Every active workspace on this plan, such as trial or growth.">
            <Input id="msg-plan" required aria-describedby="msg-plan-hint" value={plan} onChange={edit(setPlan)} />
          </Field>
        )}
        <Field id="msg-subject" label="Subject">
          <Input id="msg-subject" required maxLength={200} value={subject} onChange={edit(setSubject)} />
        </Field>
        <Field id="msg-body" label="Message">
          <Textarea id="msg-body" required maxLength={10000} rows={6} value={body} onChange={edit(setBody)} />
        </Field>
      </FormStack>
      {preview && (
        <div role="status" className="space-y-1 rounded-md border border-border p-3 text-sm">
          <p className="font-medium text-foreground">
            Reaches {people(preview.recipients)} in {preview.workspaces === 1 ? '1 workspace' : `${preview.workspaces} workspaces`}.
          </p>
          {preview.sample.map((s) => (
            <p key={s} className="text-muted-foreground">
              {s}
            </p>
          ))}
          {preview.recipients > preview.sample.length && <p className="text-muted-foreground">and {preview.recipients - preview.sample.length} more.</p>}
        </div>
      )}
      <FormError message={error} />
      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose}>
          Close
        </Button>
        <Button type="submit" disabled={busy || (preview !== null && preview.recipients === 0)}>
          {busy ? 'Working…' : preview ? `Send to ${people(preview.recipients)}` : 'Preview'}
        </Button>
      </DialogFooter>
    </form>
  );
}
