'use client';

import Link from '@/lib/nav';
import { useState } from 'react';

import {
  Button,
  Icon,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@company-brain/design-system';

import { nav, SIGN_UP_PATH } from '../content';
import { Wordmark } from './wordmark';
import { WorkspaceSignIn } from './workspace-sign-in';

/** The site's top bar: the main links from md up, and a sheet with the same links on a phone. */
export function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Wordmark />
        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 md:flex">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className="rounded-md px-2.5 py-1.5 text-sm text-body hover:bg-accent hover:text-accent-foreground">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" className="hidden sm:inline-flex">
                Sign in
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="dark site-theme w-80 max-w-[calc(100vw-2rem)] text-foreground">
              <WorkspaceSignIn id="header-sign-in" />
            </PopoverContent>
          </Popover>
          <Button asChild className="hidden sm:inline-flex">
            <Link href={SIGN_UP_PATH}>Create your workspace</Link>
          </Button>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden">
                <Icon name="menu" label="Open the menu" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="dark site-theme text-foreground">
              <SheetHeader>
                <SheetTitle>Menu</SheetTitle>
              </SheetHeader>
              <SheetBody className="flex flex-col gap-6">
                <nav aria-label="Main" className="flex flex-col">
                  {nav.map((n) => (
                    <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className="rounded-md px-2 py-2.5 text-body hover:bg-accent">
                      {n.label}
                    </Link>
                  ))}
                </nav>
                <Button asChild size="lg">
                  <Link href={SIGN_UP_PATH} onClick={() => setOpen(false)}>
                    Create your workspace
                  </Link>
                </Button>
                <div className="border-t border-border pt-4">
                  <WorkspaceSignIn id="menu-sign-in" />
                </div>
              </SheetBody>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
