import * as React from 'react';

import { cn } from '../lib/utils';

/* content-engine's Card: surface, 1px border, 7px radius, soft shadow. */

const paddings = { none: '', sm: 'p-4', md: 'p-5', lg: 'p-6' } as const;

function Card({
  className,
  padding = 'md',
  interactive = false,
  ...props
}: React.ComponentProps<'div'> & { padding?: keyof typeof paddings; interactive?: boolean }) {
  return (
    <div
      data-slot="card"
      className={cn(
        'rounded-lg border border-border bg-card text-card-foreground shadow-card',
        paddings[padding],
        interactive && 'transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-card-hover',
        className,
      )}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-header" className={cn('mb-3 flex flex-col gap-1', className)} {...props} />;
}

function CardTitle({ className, ...props }: React.ComponentProps<'h3'>) {
  return (
    <h3 data-slot="card-title" className={cn('font-display text-card font-semibold text-foreground', className)} {...props} />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return <p data-slot="card-description" className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-footer" className={cn('mt-4 flex items-center gap-2', className)} {...props} />;
}

export { Card, CardDescription, CardFooter, CardHeader, CardTitle };
