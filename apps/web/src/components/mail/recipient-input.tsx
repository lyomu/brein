'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Icon, cn } from '@company-brain/design-system';

import { suggestContacts, type Contact } from '@/lib/mail';
import { isAddress, parseAddresses } from '@/lib/mail-compose';

/**
 * To, Cc or Bcc: addresses as chips, typed or picked from suggestions (workspace members and people
 * you have mail from). Enter, comma, Tab or leaving the field turns text into chips; Backspace in an
 * empty field removes the last one. A combobox, so suggestions are announced and keyboard-driven.
 */
export function RecipientInput({
  label,
  value,
  onChange,
  autoFocus,
  trailing,
}: {
  label: string;
  value: string[];
  onChange: (next: string[]) => void;
  autoFocus?: boolean;
  trailing?: React.ReactNode;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const [text, setText] = useState('');
  const [options, setOptions] = useState<Contact[]>([]);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const q = text.trim();
    if (q.length < 1) {
      setOptions([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      void suggestContacts(q)
        .then((list) => live && setOptions((Array.isArray(list) ? list : []).filter((c) => !value.includes(c.address))))
        .catch(() => live && setOptions([]));
    }, 180);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, value]);

  function add(raw: string) {
    const found = parseAddresses(raw).filter((a) => !value.includes(a));
    if (found.length) onChange([...value, ...found]);
    setText('');
    setOptions([]);
    setActive(0);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const open = options.length > 0;
    if (e.key === 'ArrowDown' && open) {
      e.preventDefault();
      setActive((a) => (a + 1) % options.length);
    } else if (e.key === 'ArrowUp' && open) {
      e.preventDefault();
      setActive((a) => (a - 1 + options.length) % options.length);
    } else if (e.key === 'Enter' || e.key === 'Tab' || e.key === ',' || e.key === ';') {
      const pick = open ? options[active] : undefined;
      if (pick) {
        e.preventDefault();
        add(pick.address);
      } else if (text.trim()) {
        if (e.key !== 'Tab') e.preventDefault();
        add(text);
      }
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOptions([]);
    } else if (e.key === 'Backspace' && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    <div className="relative flex min-h-10 items-start gap-2 border-b border-border px-3 py-1.5" onClick={() => input.current?.focus()}>
      <label htmlFor={id} className="mt-1.5 w-10 shrink-0 text-sm text-muted-foreground">{label}</label>
      <ul className="flex min-w-0 flex-1 flex-wrap items-center gap-1" aria-label={`${label} recipients`}>
        {value.map((a) => (
          <li
            key={a}
            className={cn(
              'flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-sm',
              isAddress(a) ? 'bg-secondary text-foreground' : 'bg-destructive-subtle text-destructive-subtle-foreground',
            )}
          >
            <span className="truncate" title={isAddress(a) ? a : `${a} is not an email address`}>{a}</span>
            <button
              type="button"
              className="flex size-5 items-center justify-center rounded-full hover:bg-muted"
              aria-label={`Remove ${a}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange(value.filter((v) => v !== a));
              }}
            >
              <Icon name="close" size={14} />
            </button>
          </li>
        ))}
        <li className="min-w-32 flex-1">
          <input
            ref={input}
            id={id}
            autoFocus={autoFocus}
            role="combobox"
            aria-expanded={options.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={options.length ? `${listId}-${active}` : undefined}
            autoComplete="off"
            className="h-7 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            value={text}
            onChange={(e) => {
              const v = e.target.value;
              // pasting a list of addresses turns them into chips at once
              if (/[,;]\s*\S/.test(v) || (/\s/.test(v.trim()) && v.includes('@') && parseAddresses(v).length > 1)) add(v);
              else setText(v);
            }}
            onKeyDown={onKeyDown}
            onBlur={() => text.trim() && add(text)}
          />
        </li>
      </ul>
      {trailing}
      {options.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Suggestions" className="absolute left-14 top-full z-50 mt-1 w-80 overflow-hidden rounded-md border border-border bg-popover py-1 shadow-lg">
          {options.map((c, i) => (
            <li
              key={c.address}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn('cursor-pointer px-3 py-1.5 text-sm', i === active ? 'bg-accent text-accent-foreground' : 'text-foreground')}
              onMouseDown={(e) => {
                e.preventDefault();
                add(c.address);
              }}
              onMouseEnter={() => setActive(i)}
            >
              <span className="block truncate">{c.name || c.address}</span>
              {c.name && <span className="block truncate text-xs text-muted-foreground">{c.address}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
