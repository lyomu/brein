'use client';

import { useState } from 'react';
import { Button, EmptyState, Input, Label, Tabs, TabsContent, TabsList, TabsTrigger, toast } from '@company-brain/design-system';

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
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Requests</h1></header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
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
                    <h2 className="text-sm font-medium text-foreground">{f.name}</h2>
                    <p className="text-xs text-muted-foreground">{f.category.toUpperCase()}{f.slaHours ? `, answered within ${f.slaHours}h` : ''}</p>
                    <Button size="sm" className="mt-2" onClick={() => setOpen(f)}>Fill in</Button>
                  </li>
                ))}
              </ul>
            )}
            {open && (
              <form onSubmit={send} className="max-w-md space-y-2">
                <h2 className="text-sm font-semibold text-foreground">{open.name}</h2>
                {open.fields.map((f) => (
                  <div key={f.key} className="space-y-1">
                    <Label htmlFor={`ff-${f.key}`}>{f.label}{f.required ? ' (required)' : ''}</Label>
                    {f.type === 'select' ? (
                      <select id={`ff-${f.key}`} className="w-full rounded border border-border bg-background px-2 py-1 text-xs" value={data[f.key] ?? ''} onChange={(e) => setData({ ...data, [f.key]: e.target.value })}>
                        <option value="">Choose</option>
                        {f.options.map((o) => <option key={o}>{o}</option>)}
                      </select>
                    ) : (
                      <Input id={`ff-${f.key}`} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={data[f.key] ?? ''} onChange={(e) => setData({ ...data, [f.key]: e.target.value })} />
                    )}
                  </div>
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
            <ul className="divide-y divide-border text-xs">
              {ms.map((r) => <li key={r.id} className="py-1 text-foreground">{r.title} <span className="text-muted-foreground">{r.status.replace('_', ' ')}{r.assigneeName ? `, with ${r.assigneeName}` : ''}</span></li>)}
            </ul>
          </TabsContent>
          <TabsContent value="queue">
            <ul className="divide-y divide-border text-xs">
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
      </div>
    </div>
  );
}
