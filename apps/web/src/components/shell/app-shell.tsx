'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { cn } from '@company-brain/design-system';

import { ClassicSidebar } from './classic-sidebar';
import { ClassicTopBar } from './classic-top-bar';
import { CommandCentre } from './command-centre';
import { CreateProvider } from './create';
import { NavChoiceProvider } from './nav-choice';
import { NAV_LAYOUT_KEY, NavLayoutContext, type NavLayout } from './nav-layout';
import { useHomeCurrency } from '@/components/operations/ops-parts';

import { MfaBanner } from './mfa-banner';
import { MobileChromeContext } from './mobile-chrome';
import { MobileNav } from './mobile-nav';
import { MobileTabBar } from './mobile-tab-bar';
import { PlatformBanner } from './platform-banner';
import { SetupBanner } from './setup-banner';
import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';

const COLLAPSE_KEY = 'cb.sidebar.collapsed';

/** Loads the workspace currency once, so amounts everywhere use it (lib/money). */
function CurrencyKeeper() {
  useHomeCurrency();
  return null;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [layout, setLayoutState] = useState<NavLayout>('rail');
  const [navOpen, setNavOpen] = useState(false);
  const [tabBarHidden, setTabBarHidden] = useState(false);

  // Restore after mount, so server and first client render match.
  useEffect(() => {
    setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
    const saved = localStorage.getItem(NAV_LAYOUT_KEY);
    if (saved === 'rail' || saved === 'classic') setLayoutState(saved);
  }, []);

  function toggle() {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      return !c;
    });
  }

  function setLayout(l: NavLayout) {
    localStorage.setItem(NAV_LAYOUT_KEY, l);
    setLayoutState(l);
  }

  const openCommand = () => setCommandOpen(true);
  const openNav = useCallback(() => setNavOpen(true), []);
  const chrome = useMemo(() => ({ openNav, setTabBarHidden }), [openNav]);

  return (
    <NavLayoutContext.Provider value={{ layout, setLayout }}>
      <MobileChromeContext.Provider value={chrome}>
      <CreateProvider>
      <NavChoiceProvider>
      <div className={cn('flex h-dvh overflow-hidden bg-background', layout === 'rail' && 'md:bg-shell')}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:shadow-overlay"
        >
          Skip to content
        </a>
        {layout === 'rail' ? (
          <Sidebar collapsed={collapsed} onToggle={toggle} onOpenCommand={openCommand} />
        ) : (
          <ClassicSidebar collapsed={collapsed} onToggle={toggle} onOpenCommand={openCommand} />
        )}
        <div className={cn('flex min-w-0 flex-1 flex-col', layout === 'rail' && 'md:my-2 md:mr-2 md:overflow-hidden md:rounded-lg md:border md:border-sidebar-border md:bg-background')}>
          {layout === 'rail' ? <TopBar onOpenCommand={openCommand} /> : <ClassicTopBar onOpenCommand={openCommand} />}
          <PlatformBanner />
          <MfaBanner />
          <SetupBanner />
          <CurrencyKeeper />
          {/* On a phone the bottom tab bar covers the last 56px (plus the home bar); the page keeps clear of it. */}
          <main
            id="main"
            tabIndex={-1}
            className={cn(
              'relative min-h-0 flex-1 overflow-y-auto outline-none',
              !tabBarHidden && 'max-md:pb-[calc(3.5rem+env(safe-area-inset-bottom))]',
            )}
          >
            {children}
          </main>
        </div>
        <CommandCentre open={commandOpen} onOpenChange={setCommandOpen} />
        <MobileNav open={navOpen} onOpenChange={setNavOpen} />
        <MobileTabBar onSearch={openCommand} onMore={openNav} hidden={tabBarHidden || commandOpen} />
      </div>
      </NavChoiceProvider>
      </CreateProvider>
      </MobileChromeContext.Provider>
    </NavLayoutContext.Provider>
  );
}
