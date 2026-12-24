'use client';

import * as React from 'react';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

export interface DropdownOption {
  value: string | number;
  label: string;
  disabled?: boolean;
}

export interface DropdownProps {
  id?: string;
  value: string | number;
  /** An option with an empty value is allowed, e.g. "None" or "Choose…". */
  options: readonly DropdownOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  /** Plain text until pointed at or focused. */
  quiet?: boolean;
  className?: string;
  'aria-label'?: string;
}

/* Radix keeps '' for "nothing chosen", so an empty option travels under this name. */
const EMPTY = '__empty';
const toRadix = (v: string | number) => (v === '' ? EMPTY : String(v));

/** Pick one of a short list: the design-system Select without its five parts. */
function Dropdown({ id, value, options, onChange, disabled, size, quiet, className, ...aria }: DropdownProps) {
  return (
    <Select value={toRadix(value)} onValueChange={(v) => onChange(v === EMPTY ? '' : v)} disabled={disabled}>
      <SelectTrigger id={id} size={size} quiet={quiet} className={className} {...aria}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={toRadix(o.value)} value={toRadix(o.value)} disabled={o.disabled}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export { Dropdown };
