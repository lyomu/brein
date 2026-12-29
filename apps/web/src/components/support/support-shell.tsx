'use client';

import Link, { usePathname } from '@/lib/nav';
import { useEffect, useState } from 'react';
import { Button, toast } from '@company-brain/design-system';

import { errorMessage, type Me } from '@/lib/api';
import { supportAccess } from '@/lib/support-access';
import { apiUrl, pagePath } from '@/lib/company';

type Support = NonNullable<Me['support']>;

const links = [
  { area: 'work', label: 'Projects', href: '/work/projects' },
  { area: 'work', label: 'Wiki', href: '/knowledge/wiki' },
  { area: 'settings', label: 'Roles', href: '/admin/roles' },
  { area: 'settings', label: 'Single sign-on', href: '/admin/sso' },
  { area: 'settings', label: 'Integrations', href: '/admin/integrations' },
  { area: 'settings', label: 'Locations', href: '/admin/locations' },
];

export const ENDED = '/support/enter?ended=1';
/** Set while this tab is a support session, so a reload after it ends shows the ended page rather than the workspace's sign-in. */
export const SUPPORT_FLAG = 'cb.support-session';

/**
 * The frame around a Company Brain support session (ADR 0041 decision 31): a banner that stays on screen saying it is read-only and
 * when it ends, a way to leave, and links to only the areas the workspace opened. No chat, search, AI or live connection.
 */
export function SupportShell({ support, workspace, children }: { support: Support; workspace: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [leaving, setLeaving] = useState(false);
  const ends = new Date(support.endsAt);

  // Revoked by the workspace or left in another tab: notice within half a minute rather than leave a broken screen.
  useEffect(() => {
    sessionStorage.setItem(SUPPORT_FLAG, '1');
    const timer = window.setInterval(() => {
      void fetch(apiUrl('/api/v1/support/session'), { credentials: 'same-origin' })
        .then((r) => {
          // Ended: on its own path a session that is gone gets the same answer as a company that doesn't exist.
          if (r.status === 401 || r.status === 403 || r.status === 404) window.location.assign(pagePath(ENDED));
        })
        .catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // When time runs out the API refuses the session; send staff to the ended page rather than leave a broken screen.
  useEffect(() => {
    const left = ends.getTime() - Date.now();
    const timer = window.setTimeout(() => window.location.assign(pagePath(ENDED)), Math.max(0, Math.min(left, 2_147_000_000)));
    return () => window.clearTimeout(timer);
  }, [ends]);

  const leave = async () => {
    setLeaving(true);
    try {
      await supportAccess.leave();
    } catch (e) {
      toast(errorMessage(e));
    }
    window.location.assign(pagePath(ENDED));
  };

  const shown = [
    ...links.filter((l) => support.areas.includes(l.area)),
    ...((support.repairs ?? []).length > 0 ? [{ area: 'repairs', label: 'Repairs', href: '/support-repairs' }] : []),
  ];
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-warning-subtle text-warning-subtle-foreground">
        <div role="region" aria-label="Support session" className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm">
          <p className="grow">
            <strong>Company Brain support</strong>
            {support.kind === 'break_glass' ? ' · emergency access' : ''} · {(support.repairs ?? []).length > 0 ? 'session with repairs' : 'read-only session'} in{' '}
            {workspace} as {support.staffName} · ends{' '}
            {ends.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. Every page you open is logged.
          </p>
          <Button size="sm" variant="secondary" disabled={leaving} onClick={() => void leave()}>
            {leaving ? 'Leaving…' : 'Leave session'}
          </Button>
        </div>
        <nav aria-label="Support areas" className="flex gap-1 overflow-x-auto px-3 pb-2">
          {shown.map((l) => {
            const current = pathname === l.href || pathname.startsWith(`${l.href}/`);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={current ? 'page' : undefined}
                className={`rounded-md px-3 py-1 text-sm ${current ? 'bg-background font-medium text-foreground' : 'hover:bg-background/60'}`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
      </header>
      <main id="main" className="grow">
        {children}
      </main>
    </div>
  );
}
