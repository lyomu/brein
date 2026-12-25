'use client';

import { AppShell } from '@/components/shell/app-shell';
import { RealtimeProvider } from '@/lib/realtime';
import { useMe } from '@/lib/session';

import { SupportShell } from './support-shell';

/** A support session gets its own read-only frame and no live connection; everyone else gets the app (ADR 0041 decision 31). */
export function ShellSwitch({ children }: { children: React.ReactNode }) {
  const me = useMe();
  if (me.support) {
    return (
      <SupportShell support={me.support} workspace={me.tenant.name}>
        {children}
      </SupportShell>
    );
  }
  return (
    <RealtimeProvider>
      <AppShell>{children}</AppShell>
    </RealtimeProvider>
  );
}
