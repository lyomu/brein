import * as React from 'react';

import { cn } from '../lib/utils';

export interface AIGeneratingStateProps {
  /** What the AI is doing right now, e.g. `Reading 12 sources…`. */
  stage?: string;
  /** Expectation-setting note. */
  hint?: string;
  className?: string;
}

/**
 * Shown while the AI is working. Announced politely to screen readers, so a
 * change of `stage` is read out without stealing focus.
 */
export function AIGeneratingState({
  stage = 'Working…',
  hint = 'This usually takes a few seconds.',
  className,
}: AIGeneratingStateProps) {
  return (
    <div role="status" aria-live="polite" className={cn('flex flex-col items-center gap-4 py-12', className)}>
      <div aria-hidden="true" className="relative size-12">
        <div className="absolute inset-0 rounded-full border-4 border-primary-subtle" />
        <div className="absolute inset-0 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
      <div className="text-center">
        <p className="text-sm font-medium text-foreground">{stage}</p>
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </div>
      <div aria-hidden="true" className="w-64 space-y-2">
        {[100, 70, 50].map((w) => (
          <div key={w} className="h-2 overflow-hidden rounded-full bg-secondary">
            <div className="h-2 animate-pulse rounded-full bg-primary-subtle" style={{ width: `${w}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}
