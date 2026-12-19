import * as React from 'react';

import { cn } from '../lib/utils';
import { Icon } from '../ui/icon';

export interface EmptyStateProps {
  /** Material Symbols name. */
  icon?: string;
  title: string;
  description: string;
  /** A custom control under the description. Prefer `cta` for the usual "do the first thing" link. */
  action?: React.ReactNode;
  /** The call to action: a plain, semibold text link in the primary colour, last in the message. */
  cta?: { label: string; onClick?: () => void; href?: string };
  className?: string;
}

const ctaClass =
  'inline-flex items-center gap-1 rounded text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function EmptyState({ icon, title, description, action, cta, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-4 py-20 text-center', className)}>
      {icon && (
        <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-secondary text-faint-foreground">
          <Icon name={icon} size={28} />
        </div>
      )}
      <h3 className="mb-1 font-display text-sm font-semibold text-foreground">{title}</h3>
      <p className={cn('max-w-xs text-sm text-muted-foreground', action || cta ? 'mb-4' : 'mb-6')}>{description}</p>
      {action}
      {cta &&
        (cta.href ? (
          <a href={cta.href} className={ctaClass}>
            {cta.label} <Icon name="arrow_forward" size={16} />
          </a>
        ) : (
          <button type="button" onClick={cta.onClick} className={ctaClass}>
            {cta.label} <Icon name="arrow_forward" size={16} />
          </button>
        ))}
    </div>
  );
}
