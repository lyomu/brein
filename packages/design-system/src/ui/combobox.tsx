'use client';

import * as React from 'react';

import { cn } from '../lib/utils';
import { useIsMobile } from '../lib/use-is-mobile';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from './command';
import { Icon } from './icon';
import { Dialog, DialogContent, DialogTitle } from './dialog';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

export interface ComboboxOption {
  value: string;
  label: string;
  /** Muted text after the label, e.g. an offset or a role. */
  hint?: string;
  /** Heading the option sits under. Options keep the order given; groups appear in first-seen order. */
  group?: string;
  /** Shown before the label, e.g. an avatar. */
  leading?: React.ReactNode;
  /** More words the search matches, e.g. a currency's code and name. */
  keywords?: string[];
  disabled?: boolean;
}

export interface ComboboxProps {
  id?: string;
  value: string;
  options: readonly ComboboxOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
}

/**
 * Pick one of a long list by typing: time zones, currencies, people. Looks like Dropdown when closed;
 * opens a search box over the options.
 */
function Combobox({
  id,
  value,
  options,
  onChange,
  placeholder = 'Choose…',
  searchPlaceholder = 'Search…',
  emptyText = 'Nothing matches.',
  disabled,
  size = 'md',
  className,
  ...aria
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const chosen = options.find((o) => o.value === value);
  const groups = React.useMemo(() => {
    const out = new Map<string, ComboboxOption[]>();
    for (const o of options) {
      const g = o.group ?? '';
      if (!out.has(g)) out.set(g, []);
      out.get(g)!.push(o);
    }
    return [...out.entries()];
  }, [options]);

  const mobile = useIsMobile();

  const list = (
    <Command>
      <CommandInput placeholder={searchPlaceholder} />
      <CommandList className={mobile ? 'max-h-[60dvh]' : 'max-h-72'}>
        <CommandEmpty>{emptyText}</CommandEmpty>
        {groups.map(([group, items]) => (
          <CommandGroup key={group || '_'} heading={group || undefined}>
            {items.map((o) => (
              <CommandItem
                key={o.value}
                value={`${o.label} ${o.value} ${(o.keywords ?? []).join(' ')}`}
                disabled={o.disabled}
                onSelect={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
              >
                {o.leading && <span aria-hidden="true" className="contents">{o.leading}</span>}
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.hint && <span className="shrink-0 text-xs text-muted-foreground">{o.hint}</span>}
                {o.value === value && <Icon name="check" size={16} className="shrink-0 text-primary" />}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  );

  const trigger = (
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          data-size={size}
          className={cn(
            'flex w-full min-w-0 items-center justify-between gap-2 whitespace-nowrap rounded-md border border-input bg-card px-3 text-left text-sm text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 data-[size=md]:h-8 data-[size=sm]:h-7 touch:data-[size=md]:h-10',
            className,
          )}
          {...aria}
        >
          <span className={cn('flex min-w-0 items-center gap-2', !chosen && 'text-muted-foreground')}>
            {chosen?.leading}
            <span className="truncate">{chosen ? chosen.label : placeholder}</span>
            {chosen?.hint && <span className="truncate text-xs text-muted-foreground">{chosen.hint}</span>}
          </span>
          <Icon name="expand_more" size={18} className="shrink-0 text-muted-foreground" />
        </button>
  );

  // On a phone the list slides up from the bottom, with room for the keyboard; elsewhere it drops down.
  if (mobile) {
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        {React.cloneElement(trigger, { onClick: () => setOpen(true) })}
        <DialogContent showCloseButton={false} className="gap-2 p-0 max-sm:px-0 max-sm:pb-[env(safe-area-inset-bottom)]">
          <DialogTitle className="sr-only">{aria['aria-label'] ?? placeholder}</DialogTitle>
          {list}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] min-w-64 max-w-[calc(100vw-1rem)] p-0">
        {list}
      </PopoverContent>
    </Popover>
  );
}

export { Combobox };
