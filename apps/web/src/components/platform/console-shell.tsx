'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Button, cn, Icon } from '@company-brain/design-system';

import { AuthCard } from '@/components/auth/auth-card';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { ApiError, errorMessage } from '@/lib/api';
import { platform, roleNames, type StaffMe, type StaffPermission } from '@/lib/platform';

import { StaffSignIn } from './sign-in';

const Me = createContext<{ me: StaffMe; reload: () => Promise<void> } | null>(null);

export function useStaff() {
  const value = useContext(Me);
  if (!value) throw new Error('useStaff needs ConsoleShell');
  /** Hides what a role can't use. The API makes the real decision on every request. */
  const may = (p: StaffPermission) => value.me.permissions.includes(p);
  return { ...value, may };
}

/** For tests, and for ConsoleShell once someone has signed in. */
export const StaffProvider = Me.Provider;

export const consoleNav = [
  { href: '/', label: 'Overview', icon: 'dashboard' },
  { href: '/workspaces', label: 'Workspaces', icon: 'domain' },
  { href: '/users', label: 'Users', icon: 'person_search' },
  { href: '/plans', label: 'Plans', icon: 'sell' },
  { href: '/flags', label: 'Flags and switches', icon: 'toggle_on' },
  { href: '/billing', label: 'Billing', icon: 'payments' },
  { href: '/revenue', label: 'Revenue', icon: 'monitoring' },
  { href: '/installs', label: 'Installs', icon: 'dns' },
  { href: '/install', label: 'This install', icon: 'dns' },
  { href: '/operations', label: 'Operations', icon: 'monitor_heart' },
  { href: '/incidents', label: 'Incidents', icon: 'emergency' },
  { href: '/banners', label: 'Banners', icon: 'campaign' },
  { href: '/abuse', label: 'Abuse reports', icon: 'flag' },
  { href: '/staff', label: 'Staff', icon: 'group' },
  { href: '/approvals', label: 'Approvals', icon: 'approval' },
  { href: '/settings', label: 'Platform settings', icon: 'settings' },
  { href: '/audit', label: 'Audit log', icon: 'history' },
  { href: '/account', label: 'My account', icon: 'account_circle' },
] as const;

/** Pages that only exist on our cloud, or only on a self-hosted install (ADR 0043). The API answers 404 for the others. */
const cloudOnly = new Set<string>(['/billing', '/revenue', '/installs']);
const selfHostedOnly = new Set<string>(['/install']);
export const navFor = (selfHosted: boolean) =>
  consoleNav.filter((n) => (selfHosted ? !cloudOnly.has(n.href) : !selfHostedOnly.has(n.href)));

/** The operator console on admin.<domain>: sign-in, then the menu and one page per address. */
export function ConsoleShell({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<StaffMe | null | 'loading'>('loading');
  const [error, setError] = useState<string | null>(null);
  const path = usePathname();

  const load = useCallback(async () => {
    try {
      setMe(await platform.me());
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setMe(null);
      else setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <AuthCard title="Platform admin">
        <p role="alert" className="mb-4 text-sm text-destructive">
          {error}
        </p>
        <Button onClick={() => void load()}>Try again</Button>
      </AuthCard>
    );
  }
  if (me === 'loading') return <AuthCard title="Platform admin">Loading…</AuthCard>;
  if (!me) return <StaffSignIn onDone={() => void load()} />;

  return (
    <Me.Provider value={{ me, reload: load }}>
      <div className="flex h-dvh flex-col bg-background md:flex-row">
        <aside className="flex shrink-0 flex-col gap-4 border-b border-border p-3 md:w-60 md:border-b-0 md:border-r">
          <div className="flex items-center justify-between gap-2 px-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <span aria-hidden className="flex size-6 items-center justify-center rounded-md bg-primary text-xs text-primary-foreground">
                CB
              </span>
              Platform admin
            </span>
            <ThemeToggle />
          </div>
          <nav aria-label="Console" className="min-h-0 flex-1 overflow-x-auto">
            <ul className="flex gap-1 md:flex-col">
              {navFor(me.selfHosted).map((n) => {
                const current = n.href === '/' ? path === '/' : path === n.href || path.startsWith(`${n.href}/`);
                return (
                  <li key={n.href}>
                    <Link
                      href={n.href}
                      aria-current={current ? 'page' : undefined}
                      className={cn(
                        'flex h-9 items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                        current ? 'bg-secondary font-medium text-foreground' : 'text-body hover:bg-accent hover:text-foreground',
                      )}
                    >
                      <Icon name={n.icon} size={18} />
                      {n.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="flex items-center justify-between gap-2 px-2">
            <div className="min-w-0">
              <p className="truncate text-sm text-foreground">{me.name}</p>
              <p className="text-xs text-muted-foreground">{roleNames[me.role]}</p>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await platform.logout().catch(() => undefined);
                setMe(null);
              }}
            >
              Sign out
            </Button>
          </div>
        </aside>
        <main className="min-h-0 min-w-0 flex-1">{children}</main>
      </div>
    </Me.Provider>
  );
}
