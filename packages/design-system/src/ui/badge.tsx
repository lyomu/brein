import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from '../lib/utils';

/*
 * Variants from content-engine. Text uses the `*-subtle-foreground` shades
 * rather than content-engine's base status colours, which fell below WCAG AA
 * contrast on the tinted backgrounds (warning was about 3:1).
 */
const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium',
  {
    variants: {
      variant: {
        default: 'bg-primary-subtle text-primary-subtle-foreground',
        success: 'bg-success-subtle text-success-subtle-foreground',
        warning: 'bg-warning-subtle text-warning-subtle-foreground',
        danger: 'bg-destructive-subtle text-destructive-subtle-foreground',
        info: 'bg-info-subtle text-info-subtle-foreground',
        neutral: 'bg-secondary text-body',
        outline: 'border border-border text-body',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

const dotColours = {
  default: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-destructive',
  info: 'bg-info',
  neutral: 'bg-faint-foreground',
  outline: 'bg-faint-foreground',
} as const;

export type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

function Badge({
  className,
  variant,
  dot = false,
  children,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { dot?: boolean }) {
  return (
    <span data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props}>
      {/* Decorative: the label carries the meaning, so colour is never the only signal. */}
      {dot && <span aria-hidden="true" className={cn('size-1.5 rounded-full', dotColours[variant ?? 'default'])} />}
      {children}
    </span>
  );
}

export { Badge, badgeVariants };
