'use client';

import { useEffect, useState } from 'react';
import { Button, cn, Icon } from '@company-brain/design-system';
import type { Schema } from '@company-brain/api-client';

import { TermsPrompt } from '@/components/auth/terms-prompt';
import { client, unwrap } from '@/lib/api';
import { PREVIEW } from '@/lib/host';
import { pagePath } from '@/lib/company';

export type ProductBanner = Schema<'ProductBanner'>;

const DISMISSED_KEY = 'cb.banners.dismissed';
const REFRESH_MS = 5 * 60_000;

function dismissedIds(): string[] {
  try {
    const raw = sessionStorage.getItem(DISMISSED_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

/**
 * Notices from the platform team (incidents, maintenance, plan changes) and the read-only notice when a
 * trial has ended or a payment is late. They sit in the page's flow above the content, so they never
 * cover it. Each can be hidden for the session, except the read-only notice. Also asks owners to
 * accept new terms (ADR 0041, decisions 21 to 23).
 */
export function PlatformBanner({ initial }: { initial?: ProductBanner[] }) {
  const [banners, setBanners] = useState<ProductBanner[]>(initial ?? []);
  const [dismissed, setDismissed] = useState<string[]>([]);

  useEffect(() => {
    setDismissed(dismissedIds());
    if (PREVIEW || initial) return;
    let live = true;
    const load = () =>
      unwrap(client.GET('/api/v1/banners'))
        .then((b) => live && setBanners(b))
        .catch(() => undefined); // a notice is never worth an error on every page
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [initial]);

  function dismiss(id: string) {
    const next = [...dismissed, id];
    setDismissed(next);
    try {
      sessionStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    } catch {
      // private mode: hidden until the page reloads
    }
  }

  const shown = banners.filter((b) => !b.dismissible || !dismissed.includes(b.id));
  return (
    <>
      {shown.length > 0 && (
        <div role="status" aria-label="Notices" className="flex flex-col">
          {shown.map((b) => (
            <div
              key={b.id}
              className={cn(
                'flex items-start gap-3 border-b border-border px-4 py-2 text-sm',
                b.tone === 'warning' ? 'bg-warning-subtle text-warning-subtle-foreground' : 'bg-info-subtle text-info-subtle-foreground',
              )}
            >
              <Icon name={b.tone === 'warning' ? 'warning' : 'info'} size={18} className="mt-0.5 shrink-0" />
              <p className="min-w-0 flex-1">
                {b.message}
                {b.link && (
                  <>
                    {' '}
                    <a href={pagePath(b.link)} className="font-medium underline underline-offset-2">
                      {b.linkLabel || 'Read more'}
                    </a>
                  </>
                )}
              </p>
              {b.dismissible && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="-my-1.5 shrink-0"
                  onClick={() => dismiss(b.id)}
                  aria-label="Hide this notice"
                >
                  <Icon name="close" size={16} />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
      <TermsPrompt />
    </>
  );
}
