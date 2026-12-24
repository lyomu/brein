'use client';

import { useState } from 'react';
import { Badge, Button, Heading, Page, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { createBriefing, getBriefings, type Briefing } from '@/lib/insights-ai';
import { useData } from '@/lib/use-data';

/** Insights → Briefings: a short written summary of how the company is doing, built from real figures and cited to them. */
export function BriefingsPage() {
  const list = useData('briefings', () => getBriefings(), []);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<Briefing | null>(null);
  const items = Array.isArray(list.data) ? list.data : [];
  const current = shown ?? items[0] ?? null;

  const make = async (period: 'daily' | 'weekly') => {
    setBusy(true);
    try { setShown(await createBriefing(period)); void list.reload(); } catch (e) { toast(errorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Page title="Executive briefings"
      actions={<div className="flex gap-1">
          <Button size="sm" disabled={busy} onClick={() => void make('daily')}>Write today&apos;s briefing</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void make('weekly')}>Write the weekly briefing</Button>
        </div>}>
        {list.error && <p role="alert" className="text-sm text-destructive">{list.error}</p>}
        <p className="text-xs text-muted-foreground">Only managers can write briefings, and each is private to its writer. The figures are gathered first; the AI only words them and cites each one [F1], [F2].</p>
        {!current && <p className="text-xs text-muted-foreground">No briefings yet.</p>}
        {current && (
          <article aria-label="Briefing" className="rounded-md border border-border p-3 text-sm">
            <div className="mb-2 flex items-center gap-2">
              <Badge variant="outline">{current.period}</Badge>
              {!current.ai && <Badge variant="warning">Facts only</Badge>}
              <span className="text-muted-foreground">{new Date(current.createdAt).toLocaleString()}</span>
            </div>
            <p className="whitespace-pre-wrap text-foreground">{current.body}</p>
            <details className="mt-2">
              <summary className="cursor-pointer text-muted-foreground">The figures behind it</summary>
              <pre className="mt-1 whitespace-pre-wrap text-muted-foreground">{current.facts}</pre>
            </details>
          </article>
        )}
        {items.length > 1 && (
          <section aria-label="Earlier briefings">
            <Heading as="h2" size="card" className="mb-1">Earlier</Heading>
            <ul className="space-y-1">
              {items.map((b) => (
                <li key={b.id}><Button size="sm" variant="link" onClick={() => setShown(b)}>{b.period} · {new Date(b.createdAt).toLocaleDateString()}</Button></li>
              ))}
            </ul>
          </section>
        )}
      </Page>
  );
}
