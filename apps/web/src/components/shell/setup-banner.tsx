'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button, Icon, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { can, useMe } from '@/lib/session';
import { dismissSetup, getSetup, type SetupProgress } from '@/lib/setup';
import { useData } from '@/lib/use-data';

const WELCOMED = 'cb.setup.welcomed';

/**
 * Reminds owners and admins to finish setting up the workspace, with how far they've got (ADR 0033). Closing it puts it
 * away for a week; "Don't remind me" for good. It goes once every step is done or skipped. The first time a brand-new
 * workspace opens, it goes straight to the setup guide.
 */
export function SetupBanner() {
  const me = useMe();
  const manager = can(me, 'org.manage');
  const pathname = usePathname();
  const router = useRouter();
  const setup = useData(manager ? 'workspace-setup' : null, getSetup, null);
  const [hidden, setHidden] = useState(false);
  const p: SetupProgress | null = setup.data;

  useEffect(() => {
    if (!p || !p.showBanner || p.dealtWith > 0 || pathname?.startsWith('/admin/setup')) return;
    try {
      if (window.localStorage.getItem(WELCOMED)) return;
      window.localStorage.setItem(WELCOMED, '1');
    } catch {
      return;
    }
    router.push('/admin/setup?welcome=1');
  }, [p, pathname, router]);

  if (!manager || !p || !p.showBanner || hidden || pathname?.startsWith('/admin/setup')) return null;

  const put = async (forGood: boolean) => {
    setHidden(true);
    try {
      await dismissSetup(forGood);
      if (forGood) toast('Setup reminders are off. You can finish setting up from Administration → Setup.');
    } catch (e) {
      setHidden(false);
      toast.error(errorMessage(e));
    }
  };

  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-primary-subtle px-4 py-2 sm:gap-x-4 text-sm text-foreground">
      <Icon name="checklist" size={18} className="shrink-0 text-primary" />
      <p className="min-w-0">
        Set up your workspace: <span className="font-medium">{p.dealtWith} of {p.total} done</span>
      </p>
      <div
        className="h-1.5 w-32 overflow-hidden rounded-full bg-border max-sm:hidden"
        role="progressbar"
        aria-label="Setup progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={p.percent}
      >
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${p.percent}%` }} />
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">{p.percent}%</span>
      <div className="ml-auto flex items-center gap-1">
        <Link href="/admin/setup" className="font-medium text-primary underline-offset-2 hover:underline">
          Continue setup
        </Link>
        <Button variant="ghost" size="sm" onClick={() => void put(true)}>
          Don&apos;t remind me
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Hide for a week" title="Hide for a week" onClick={() => void put(false)}>
          <Icon name="close" size={16} />
        </Button>
      </div>
    </div>
  );
}
