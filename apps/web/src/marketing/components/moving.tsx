'use client';

import { useState } from 'react';

import { cn, Icon } from '@company-brain/design-system';

/**
 * Wraps something that moves on its own, with a button to pause it (WCAG 2.2.2). The movement itself is CSS
 * (`.site-move`), which also stops when the pointer or focus is inside, and never runs for people who ask for less
 * motion; the button is hidden then too.
 */
export function Moving({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  const [paused, setPaused] = useState(false);
  return (
    <div className={cn('site-moving relative', className)} data-paused={paused ? '' : undefined}>
      {children}
      <button
        type="button"
        aria-pressed={paused}
        onClick={() => setPaused((p) => !p)}
        className="site-move-toggle absolute right-3 bottom-3 z-10 inline-flex size-9 items-center justify-center rounded-full border border-border bg-card text-body outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon name={paused ? 'play_arrow' : 'pause'} size={18} />
        <span className="sr-only">Pause {label}</span>
      </button>
    </div>
  );
}
