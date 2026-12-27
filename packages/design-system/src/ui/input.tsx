import * as React from 'react';

import { cn } from '../lib/utils';

const fieldBase =
  'w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm text-foreground transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20';

/** Looks like plain text until it is pointed at or focused, for pages that are read more than edited. */
const quietField = 'border-transparent bg-transparent shadow-none hover:border-input hover:bg-card disabled:hover:border-transparent disabled:hover:bg-transparent disabled:cursor-default disabled:opacity-100';

export interface InputProps extends React.ComponentProps<'input'> {
  quiet?: boolean;
}

function Input({ className, type, quiet, ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        fieldBase,
        'h-8 py-1 touch:h-10 file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium',
        quiet && quietField,
        className,
      )}
      {...props}
    />
  );
}

export { Input, fieldBase, quietField };
