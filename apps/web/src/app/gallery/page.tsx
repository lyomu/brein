import Link from 'next/link';
import { Button, Icon } from '@company-brain/design-system';

import { Gallery } from '@/components/gallery/gallery';
import { ThemeToggle } from '@/components/shell/theme-toggle';

export const metadata = { title: 'Design gallery' };

/** Every design-system component in each state. Use the theme toggle to check dark mode. */
export default function GalleryPage() {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b border-border bg-card/90 px-4 backdrop-blur md:px-8">
        <Button asChild variant="ghost" size="sm">
          <Link href="/">
            <Icon name="arrow_back" size={18} /> App
          </Link>
        </Button>
        <h1 className="font-display text-sm font-semibold text-foreground">Design gallery</h1>
        <div className="ml-auto">
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-4 md:p-8">
        <p className="mb-8 text-sm text-muted-foreground">
          shadcn/ui components styled with content-engine tokens, set in Instrument Sans.
        </p>
        <Gallery />
      </main>
    </div>
  );
}
