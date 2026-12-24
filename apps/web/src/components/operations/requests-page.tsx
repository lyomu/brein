'use client';

import { useState } from 'react';
import {
  Button,
  Dropdown,
  EmptyState,
  Field,
  Heading,
  Input,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { listForms, myRequests, queue, submitForm, updateRequest, type Form } from '@/lib/operations';
import { useData } from '@/lib/use-data';

/** Operations → Requests: pick a form, see your requests, and (for handlers) work the queue. */
export function RequestsPage() {
  const forms = useData('forms', () => listForms(), []);
  const mine = useData('my-requests', () => myRequests(), []);
  const q = useData('queue', () => queue(), []);
  const [open, setOpen] = useState<Form | null>(null);
  const [data, setData] = useState<Record<string, string>>({});
  const fs = Array.isArray(forms.data) ? forms.data : [];
  const ms = Array.isArray(mine.data) ? mine.data : [];
  const qs = Array.isArray(q.data) ? q.data : [];

  async function send(e: React.FormEvent) {
    e.preventDefault();
    try {
      await submitForm(open!.id, data);
      toast('Request sent.');
      setOpen(null);
      setData({});
      void mine.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  }
  const setStatus = async (id: string, status: string) => {
    try {
      await updateRequest(id, { status });
      void q.reload();
    } catch (err) {
      toast(errorMessage(err));
    }
  };

  return (
    <Page title="Requests">
        {forms.error && <p role="alert" className="text-sm text-destructive">{forms.error}</p>}
        <Tabs defaultValue="new">
          <TabsList>
            <TabsTrigger value="new">New request</TabsTrigger>
            <TabsTrigger value="mine">My requests</TabsTrigger>
            {qs.length > 0 && <TabsTrigger value="queue">Queue</TabsTrigger>}
          </TabsList>
          <TabsContent value="new">
            {fs.length === 0 && <EmptyState icon="support_agent" title="No forms yet" description="Ask an admin to publish the HR, IT, leave or procurement forms." />}
            {!open && (
              <ul className="grid gap-2 sm:grid-cols-2">
                {fs.filter((f) => f.published).map((f) => (
                  <li key={f.id} className="rounded-md border border-border p-3">
                    <Heading size="section">{f.name}</Heading>
                    <p className="text-xs text-muted-foreground">{f.category.toUpperCase()}{f.slaHours ? `, answered within ${f.slaHours}h` : ''}</p>
                    <Button size="sm" className="mt-2" onClick={() => setOpen(f)}>Fill in</Button>
                  </li>
                ))}
              </ul>
            )}
            {open && (
              <form onSubmit={send} className="max-w-md space-y-2">
                <Heading size="section">{open.name}</Heading>
                {open.fields.map((f) => (
                  <Field key={f.key} id={`ff-${f.key}`} label={<>{f.label}{f.required ? ' (required)' : ''}</>}>
                    {f.type === 'select' ? (
                      <Dropdown id={`ff-${f.key}`} value={data[f.key] ?? ''} onChange={(v) => setData({ ...data, [f.key]: v })} options={[{ value: '', label: 'Choose' }, ...f.options.map((o) => ({ value: '', label: o }))]} />
                    ) : (
                      <Input id={`ff-${f.key}`} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={data[f.key] ?? ''} onChange={(e) => setData({ ...data, [f.key]: e.target.value })} />
                    )}
                  </Field>
                ))}
                <div className="flex gap-2">
                  <Button type="submit" size="sm">Send request</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(null)}>Cancel</Button>
                </div>
              </form>
            )}
          </TabsContent>
          <TabsContent value="mine">
            {ms.length === 0 && <p className="text-xs text-muted-foreground">You haven't sent any requests.</p>}
            <ul className="divide-y divide-border text-sm">
              {ms.map((r) => <li key={r.id} className="py-1 text-foreground">{r.title} <span className="text-muted-foreground">{r.status.replace('_', ' ')}{r.assigneeName ? `, with ${r.assigneeName}` : ''}</span></li>)}
            </ul>
          </TabsContent>
          <TabsContent value="queue">
            <ul className="divide-y divide-border text-sm">
              {qs.map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-1">
                  <span className="flex-1 text-foreground">{r.title} <span className="text-muted-foreground">from {r.requesterName}, {r.status.replace('_', ' ')}{r.overdue ? ', overdue' : ''}</span></span>
                  {r.status === 'open' && <Button size="sm" variant="outline" onClick={() => void setStatus(r.id, 'in_progress')}>Start</Button>}
                  {(r.status === 'open' || r.status === 'in_progress') && <Button size="sm" variant="outline" onClick={() => void setStatus(r.id, 'resolved')}>Resolve</Button>}
                </li>
              ))}
            </ul>
          </TabsContent>
        </Tabs>
      </Page>
  );
}
