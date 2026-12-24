'use client';

import { useEffect, useState } from 'react';
import {
  EmptyState,
  Heading,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@company-brain/design-system';

import { client, errorMessage, unwrap, type WikiAnalytics } from '@/lib/api';
import { PREVIEW } from '@/lib/host';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Who has opened and edited the page. Only people who can edit the page can see this. */
export function AnalyticsSheet({ open, onClose, pageId }: { open: boolean; onClose: () => void; pageId: string }) {
  const [stats, setStats] = useState<WikiAnalytics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStats(null);
    setError(null);
    if (PREVIEW) {
      setStats({ totalViews: 0, uniqueViewers: 0, recentViewers: [], recentEditors: [] });
      return;
    }
    unwrap(client.GET('/api/v1/wiki/pages/{id}/analytics', { params: { path: { id: pageId } } }))
      .then(setStats)
      .catch((e) => setError(errorMessage(e)));
  }, [open, pageId]);

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Updates & analytics</SheetTitle>
          <SheetDescription>Who has looked at and edited this page.</SheetDescription>
        </SheetHeader>
        <SheetBody className="space-y-5">
          {error && <EmptyState icon="error" title="This didn't load" description={error} />}
          {!error && !stats && <p className="text-sm text-muted-foreground">Loading…</p>}
          {stats && (
            <>
              <dl className="grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">Views</dt>
                  <dd className="text-sm font-semibold text-foreground">{stats.totalViews}</dd>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">People</dt>
                  <dd className="text-sm font-semibold text-foreground">{stats.uniqueViewers}</dd>
                </div>
              </dl>
              <section aria-label="Recent viewers" className="space-y-1">
                <Heading size="card" className="text-muted-foreground">Recent viewers</Heading>
                {stats.recentViewers.length === 0 && <p className="text-sm text-muted-foreground">Nobody yet.</p>}
                <ul className="space-y-1">
                  {stats.recentViewers.map((v) => (
                    <li key={v.name} className="flex items-center gap-2 text-sm text-foreground">
                      <span className="flex-1 truncate">{v.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {v.views} {v.views === 1 ? 'view' : 'views'} · {when(v.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
              <section aria-label="Recent editors" className="space-y-1">
                <Heading size="card" className="text-muted-foreground">Recent editors</Heading>
                {stats.recentEditors.length === 0 && <p className="text-sm text-muted-foreground">Nobody yet.</p>}
                <ul className="space-y-1">
                  {stats.recentEditors.map((v) => (
                    <li key={v.name} className="flex items-center gap-2 text-sm text-foreground">
                      <span className="flex-1 truncate">{v.name}</span>
                      <span className="text-xs text-muted-foreground">{when(v.at)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
