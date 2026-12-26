'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from '@company-brain/design-system';

import { useMe } from '@/lib/session';

/**
 * Reminds someone without two-step verification that the workspace requires it, until the owner's
 * deadline (ADR 0033 update). After the deadline the session gate sends them to set it up instead.
 */
export function MfaBanner() {
  const me = useMe();
  const pathname = usePathname();
  const notice = me.mfaNotice;
  if (!notice || notice.blocked || pathname?.startsWith('/account/security')) return null;
  const by = notice.deadline
    ? new Date(notice.deadline).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
    : null;
  return (
    <div role="status" className="flex items-center gap-3 border-b border-border bg-warning-subtle px-4 py-2 text-sm text-warning-subtle-foreground">
      <Icon name="passkey" size={18} className="shrink-0" />
      <p className="min-w-0 flex-1">
        This workspace requires two-step verification{by ? `. Turn it on before ${by}` : ''}, or you won&apos;t be able to use it.
      </p>
      <Link href="/account/security" className="shrink-0 font-medium underline underline-offset-2">
        Turn it on
      </Link>
    </div>
  );
}
