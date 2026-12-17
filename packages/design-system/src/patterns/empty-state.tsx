import * as React from 'react';

import { cn } from '../lib/utils';
import { Icon } from '../ui/icon';

export interface EmptyStateProps {
  /** Material Symbols name. */
  icon?: string;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-4 py-20 text-center', className)}>
      {icon && (
        <div className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-secondary text-faint-foreground">
          <Icon name={icon} size={28} />
        </div>
      )}
      <h3 className="mb-1 font-display text-sm font-semibold text-foreground">{title}</h3>
      <p className="mb-6 max-w-xs text-sm text-muted-foreground">{description}</p>
      {action}
    </div>
  );
}
