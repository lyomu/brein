import Link from 'next/link';

import { Button } from '@company-brain/design-system';

import { SIGN_UP_PATH } from '../content';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';

/** Every public page: the top bar, the page, the footer. Always dark, whatever theme the app uses. */
export function SiteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="dark site site-theme flex min-h-dvh flex-col bg-background text-foreground">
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

type HeroProps = { eyebrow?: string; title: string; text: string; cta?: boolean };

/** The top of a page other than the landing page. */
export function PageHero(props: HeroProps) {
  return (
    <section className="relative overflow-hidden border-b border-border">
      <div aria-hidden="true" className="site-glow absolute inset-0 opacity-60" />
      <div className="relative mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-28">
        <PageHeroBody {...props} />
      </div>
    </section>
  );
}

/** The words of a page's top, for pages that put a picture beside them. */
export function PageHeroBody({ eyebrow, title, text, cta = true }: HeroProps) {
  return (
    <div className="site-intro flex flex-col items-start gap-6">
      {eyebrow && <p className="site-label text-primary">{eyebrow}</p>}
      <h1 className="site-display max-w-4xl">{title}</h1>
      <p className="max-w-2xl text-section leading-relaxed text-body">{text}</p>
      {cta && (
        <Button asChild size="lg">
          <Link href={SIGN_UP_PATH}>Create your workspace</Link>
        </Button>
      )}
    </div>
  );
}
