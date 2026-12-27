import * as React from 'react';

import { cn } from '../lib/utils';
import { Label } from './label';

export interface FieldProps extends Omit<React.ComponentProps<'div'>, 'id'> {
  /** The id of the control inside; the label points at it. */
  id: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string | null;
  /** `row` puts the label beside the control, for a column of details. */
  layout?: 'stack' | 'row';
}

/**
 * A label above its control. The gap between them, and to the hint or error, is set here and nowhere
 * else.
 */
function Field({ id, label, hint, error, layout = 'stack', className, children, ...props }: FieldProps) {
  return (
    <div data-slot="field" className={cn(layout === 'row' ? 'grid min-h-8 min-w-0 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-2' : 'flex min-w-0 flex-col gap-2', className)} {...props}>
      <Label htmlFor={id} className={layout === 'row' ? 'font-normal text-muted-foreground' : undefined}>{label}</Label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** A checkbox or switch with its label beside it. */
function CheckField({ id, label, hint, className, children, ...props }: Omit<FieldProps, 'error'>) {
  return (
    <div data-slot="check-field" className={cn('flex min-h-6 items-start gap-2.5', className)} {...props}>
      <span className="flex h-5 items-center">{children}</span>
      <div className="min-w-0">
        <Label htmlFor={id} className="font-normal">
          {label}
        </Label>
        {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

/**
 * Fields and buttons side by side, wrapping on narrow screens. Fields line up by their top edge, so
 * labels share a line and controls share a line however long a field's hint is. Anything else in a
 * row of fields, such as a button, drops by the label's height (20px line plus the 8px gap) to sit
 * level with the controls.
 */
function FormRow({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="form-row"
      className={cn(
        'flex flex-wrap items-start gap-4',
        'has-[>[data-slot=field]]:[&>:not([data-slot=field])]:mt-7',
        className,
      )}
      {...props}
    />
  );
}

/** Fields stacked, with more room between fields than between a label and its own field. */
function FormStack({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="form-stack" className={cn('flex flex-col gap-5', className)} {...props} />;
}

export { CheckField, Field, FormRow, FormStack };
