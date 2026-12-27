'use client';

import { useMemo } from 'react';
import { Combobox, type ComboboxOption } from '@company-brain/design-system';

import { timeZoneOptions } from '@/lib/time-zones';

export interface TimeZonePickerProps {
  id?: string;
  value: string;
  onChange: (zone: string) => void;
  /** Offers an empty choice first, e.g. "Workspace time zone". */
  noneLabel?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

/** The one way to choose a time zone: every IANA zone, by region, with its offset now; yours first. */
export function TimeZonePicker({ id, value, onChange, noneLabel, size, disabled, className, ...aria }: TimeZonePickerProps) {
  const options = useMemo<ComboboxOption[]>(() => {
    const zones = timeZoneOptions();
    // The one fixed "none" choice carries the empty value.
    return noneLabel ? [{ label: noneLabel, value: '' }, ...zones] : zones;
  }, [noneLabel]);
  // A stored zone the browser doesn't list (renamed or very new) still shows, so saving doesn't lose it.
  const all = value && !options.some((o) => o.value === value) ? [{ value, label: value }, ...options] : options;
  return (
    <Combobox
      id={id}
      value={value}
      onChange={onChange}
      options={all}
      placeholder="Choose a time zone"
      searchPlaceholder="Search cities, regions or offsets"
      emptyText="No time zone matches."
      size={size}
      disabled={disabled}
      className={className}
      {...aria}
    />
  );
}
