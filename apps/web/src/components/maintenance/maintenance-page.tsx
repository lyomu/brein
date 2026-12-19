'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { getDuplicates, getStale, markReviewed } from '@/lib/maintenance';
import { useData } from '@/lib/use-data';

/** Knowledge → Keep it true: pages nobody has edited or reviewed for a while, and pages that look like copies of each other. */
export function MaintenancePage() {
  const stale = useData('wiki-stale', () => getStale(), []);
  const dupes = useData('wiki-dupes', () => getDuplicates(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const pages = Array.isArray(stale.data) ? stale.data : [];
  const pairs = Array.isArray(dupes.data) ? dupes.data : [];

  const review = async (id: string, everyDays?: number) => {
    setBusy(id);
    try {
      await markReviewed(id, everyDays);
      toast('Marked as reviewed.');
      void stale.reload();
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4"><h1 className="text-sm font-semibold text-foreground">Keep knowledge true</h1></header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {(stale.error || dupes.error) && <p role="alert" className="text-sm text-destructive">{stale.error ?? dupes.error}</p>}
        <section aria-label="Pages to review">
          <h2 className="mb-1 text-sm font-semibold text-foreground">Pages to review</h2>
          <p className="mb-2 text-xs text-muted-foreground">Pages nobody has edited or reviewed within their review period (180 days unless you change it). Reading a page and finding it still right counts as a review. Only pages you can open are listed.</p>
          {pages.length === 0 && <p className="text-xs text-muted-foreground">Nothing is overdue.</p>}
          <ul className="space-y-2">
            {pages.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-xs">
                <div>
                  <Link href={`/knowledge/wiki/${p.id}`} className="font-semibold text-foreground underline">{p.title}</Link>
                  <p className="text-muted-foreground">Untouched for {p.daysSince} days (reviewed every {p.reviewEveryDays}). Created by {p.creatorName}{p.lastReviewedBy ? `, last reviewed by ${p.lastReviewedBy}` : ''}.</p>
                </div>
                {p.canReview ? (
                  <div className="flex gap-1">
                    <Button size="sm" disabled={busy === p.id} onClick={() => void review(p.id)} aria-label={`Mark ${p.title} as reviewed`}>Still right</Button>
                    <Button size="sm" variant="outline" disabled={busy === p.id} onClick={() => void review(p.id, 30)} aria-label={`Mark ${p.title} reviewed and check it every 30 days`}>Review monthly</Button>
                  </div>
                ) : <Badge variant="neutral">You can read it but not edit it</Badge>}
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="Possible duplicates">
          <h2 className="mb-1 text-sm font-semibold text-foreground">Possible duplicates</h2>
          <p className="mb-2 text-xs text-muted-foreground">Pairs of pages whose wording overlaps a lot. Open both and keep one, or link them.</p>
          {pairs.length === 0 && <p className="text-xs text-muted-foreground">No look-alike pages found.</p>}
          <ul className="space-y-2">
            {pairs.map((d) => (
              <li key={`${d.firstId}-${d.secondId}`} className="rounded-md border border-border p-3 text-xs">
                <p className="flex flex-wrap items-center gap-2 text-foreground">
                  <Link href={`/knowledge/wiki/${d.firstId}`} className="font-semibold underline">{d.firstTitle}</Link>
                  <span className="text-muted-foreground">and</span>
                  <Link href={`/knowledge/wiki/${d.secondId}`} className="font-semibold underline">{d.secondTitle}</Link>
                  <Badge variant="warning">{Math.round(d.similarity * 100)}% the same</Badge>
                </p>
                <p className="text-muted-foreground">{d.reason}.</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
