'use client';

import * as React from 'react';

import { cn } from '../lib/utils';
import { Icon } from './icon';
import { Input } from './input';

/** A password box with a button to show or hide what was typed. Hidden to start with. */
function PasswordInput({ className, disabled, ...props }: Omit<React.ComponentProps<'input'>, 'type'>) {
  const [shown, setShown] = React.useState(false);
  return (
    <div className="relative">
      <Input type={shown ? 'text' : 'password'} disabled={disabled} className={cn('pr-10', className)} {...props} />
      <button
        type="button"
        disabled={disabled}
        aria-label={shown ? 'Hide password' : 'Show password'}
        onClick={() => setShown((s) => !s)}
        className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center rounded-r-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
      >
        <Icon name={shown ? 'visibility_off' : 'visibility'} size={18} />
      </button>
    </div>
  );
}

export { PasswordInput };
