import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '../lib/utils';

/* The only place heading sizes are set. `page` once per screen, `section` for its parts, `card` inside those. */
const headingVariants = cva('min-w-0 font-display text-foreground', {
  variants: {
    size: {
      page: 'text-title font-bold tracking-tight',
      section: 'text-section font-semibold tracking-tight',
      card: 'text-card font-semibold',
    },
  },
  defaultVariants: { size: 'section' },
});

const DEFAULT_TAG = { page: 'h1', section: 'h2', card: 'h3' } as const;

export interface HeadingProps extends React.ComponentProps<'h2'>, VariantProps<typeof headingVariants> {
  /** The tag, when the document outline needs a different level from the size. */
  as?: 'h1' | 'h2' | 'h3' | 'h4';
}

function Heading({ as, size, className, ...props }: HeadingProps) {
  const Tag = as ?? DEFAULT_TAG[size ?? 'section'];
  return <Tag data-slot="heading" className={cn(headingVariants({ size }), className)} {...props} />;
}

export { Heading };
