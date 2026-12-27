import Link from 'next/link';

import { Button } from '@company-brain/design-system';

import { SIGN_UP_PATH } from '../content';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';

/** Every public page: the top bar, the page, the footer. */
export function SiteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="site flex min-h-dvh flex-col bg-background">
      <a href="#main" className="sr-only z-50 rounded-md bg-card px-3 py-2 text-sm focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

/** The top of a page other than the landing page. */
export function PageHero({ eyebrow, title, text, cta = true }: { eyebrow?: string; title: string; text: string; cta?: boolean }) {
  return (
    <section className="site-hero border-b border-border">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-5 px-4 py-14 sm:px-6 md:py-20">
        {eyebrow && <p className="text-sm font-medium text-primary">{eyebrow}</p>}
        <h1 className="site-display max-w-3xl text-foreground">{title}</h1>
        <p className="max-w-2xl text-section leading-relaxed text-body">{text}</p>
        {cta && (
          <Button asChild size="lg">
            <Link href={SIGN_UP_PATH}>Create your workspace</Link>
          </Button>
        )}
      </div>
    </section>
  );
}
