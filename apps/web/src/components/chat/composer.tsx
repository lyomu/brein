'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { Avatar, AvatarFallback, Icon, Tooltip, TooltipContent, TooltipTrigger, cn, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { kb, postMessage, uploadFile, type Channel, type ChatFile, type Message, type Person } from '@/lib/chat';

import { toStored } from './chat-markdown';
import { EmojiPicker } from './emoji-picker';
import { scopedKey } from '@/lib/company';

const MAX_FILE = 10 * 1024 * 1024;
const MAX_FILES = 10;
const FORMAT_KEY = 'cb.chat.show-format';

interface Pending { key: string; name: string; type: string; size: number; preview: string | null; uploaded: ChatFile | null; failed: boolean }
interface Draft { text: string; picked: Person[] }

const draftKey = (channelId: string, parentId?: string) => scopedKey(`cb.chat.draft.${channelId}${parentId ? `:${parentId}` : ''}`);

function readDraft(key: string): Draft {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft | null;
    if (v && typeof v.text === 'string' && Array.isArray(v.picked)) return v;
  } catch {
    // ignore a damaged draft
  }
  return { text: '', picked: [] };
}

function ToolbarButton({ label, icon, onClick, shortcut }: { label: string; icon: string; onClick: () => void; shortcut?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClick}
          className="flex size-7 items-center justify-center rounded-md text-body hover:bg-muted hover:text-foreground"
        >
          <Icon name={icon} size={18} />
        </button>
      </TooltipTrigger>
      <TooltipContent>{shortcut ? `${label} (${shortcut})` : label}</TooltipContent>
    </Tooltip>
  );
}

export interface ComposerProps {
  channel: Channel;
  people: Person[];
  meId: string;
  parentId?: string;
  placeholder: string;
  label?: string;
  onSent: (m: Message) => void;
  onTyping: () => void;
  /** The arrow-up key in an empty box edits the person's last message. */
  onEditLast?: () => void;
  /** Lets the conversation hand over files dropped on it. */
  dropRef?: MutableRefObject<((files: File[]) => void) | null>;
}

export function Composer({ channel, people, meId, parentId, placeholder, label, onSent, onTyping, onEditLast, dropRef }: ComposerProps) {
  const key = draftKey(channel.id, parentId);
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Person[]>([]);
  const [files, setFiles] = useState<Pending[]>([]);
  const [busy, setBusy] = useState(false);
  const [showFormat, setShowFormat] = useState(true);
  const [suggest, setSuggest] = useState<{ query: string; start: number; index: number } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = `compose-${parentId ?? channel.id}`;

  useEffect(() => {
    const d = readDraft(key);
    setText(d.text);
    setPicked(d.picked);
    try {
      setShowFormat(localStorage.getItem(FORMAT_KEY) !== '0');
    } catch {
      // keep the default
    }
  }, [key]);

  useEffect(() => {
    try {
      if (text.trim()) localStorage.setItem(key, JSON.stringify({ text, picked }));
      else localStorage.removeItem(key);
    } catch {
      // private browsing: drafts are not kept
    }
  }, [key, text, picked]);

  // the box grows with what is written, up to a limit
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  }, [text]);

  const latestFiles = useRef(files);
  latestFiles.current = files;
  useEffect(() => () => latestFiles.current.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), []);

  const matches = useMemo(() => {
    if (!suggest) return [];
    const q = suggest.query.toLowerCase();
    return people
      .filter((p) => p.id !== meId && (q === '' || p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || (q.length > 1 && p.name.toLowerCase().includes(q))))
      .slice(0, 8);
  }, [suggest, people, meId]);

  function setAndPlace(next: string, caret: number) {
    setText(next);
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  }

  function findMention(value: string, caret: number) {
    const before = value.slice(0, caret);
    const m = before.match(/(^|\s)@([\p{L}\p{N}.'-]{0,30})$/u);
    if (!m) return setSuggest(null);
    setSuggest((cur) => ({ query: m[2] ?? '', start: caret - (m[2]?.length ?? 0) - 1, index: cur && cur.query === m[2] ? cur.index : 0 }));
  }

  function pickPerson(p: Person) {
    if (!suggest) return;
    const caret = area.current?.selectionStart ?? text.length;
    const next = `${text.slice(0, suggest.start)}@${p.name} ${text.slice(caret)}`;
    setPicked((cur) => (cur.some((x) => x.id === p.id) ? cur : [...cur, p]));
    setSuggest(null);
    setAndPlace(next, suggest.start + p.name.length + 2);
  }

  function insert(s: string) {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + s + text.slice(end);
    setAndPlace(next, start + s.length);
    if (s.endsWith('@')) findMention(next, start + s.length);
  }

  /** Wraps the selection in a mark, or puts the marks around the caret. */
  function wrap(mark: string, closing = mark) {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const sel = text.slice(start, end);
    const next = text.slice(0, start) + mark + sel + closing + text.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(start + mark.length, start + mark.length + sel.length);
    });
  }

  /** Puts a prefix at the start of each selected line (lists, quotes). */
  function prefix(make: (n: number) => string) {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const block = text.slice(lineStart, end);
    const lines = block.split('\n').map((l, i) => make(i) + l);
    const next = text.slice(0, lineStart) + lines.join('\n') + text.slice(end);
    setAndPlace(next, lineStart + lines.join('\n').length);
  }

  function link() {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const sel = text.slice(start, end);
    if (/^https?:\/\//.test(sel)) return wrap('[](', ')');
    const next = `${text.slice(0, start)}[${sel || 'text'}](https://)${text.slice(end)}`;
    setText(next);
    const urlAt = start + (sel || 'text').length + 3;
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(urlAt, urlAt + 8);
    });
  }

  async function addFiles(list: File[]) {
    const room = MAX_FILES - files.length;
    if (list.length > room) toast.error(`Up to ${MAX_FILES} files in one message.`);
    for (const f of list.slice(0, Math.max(0, room))) {
      if (f.size > MAX_FILE) {
        toast.error(`${f.name} is over 10 MB.`);
        continue;
      }
      const pending: Pending = {
        key: `${f.name}-${f.size}-${Math.random().toString(36).slice(2)}`,
        name: f.name,
        type: f.type,
        size: f.size,
        preview: /^image\/(png|jpeg|gif|webp)$/.test(f.type) && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(f) : null,
        uploaded: null,
        failed: false,
      };
      setFiles((cur) => [...cur, pending]);
      try {
        const up = await uploadFile(channel.id, f);
        setFiles((cur) => cur.map((x) => (x.key === pending.key ? { ...x, uploaded: up } : x)));
      } catch (err) {
        toast.error(errorMessage(err));
        setFiles((cur) => cur.map((x) => (x.key === pending.key ? { ...x, failed: true } : x)));
      }
    }
  }

  useEffect(() => {
    if (!dropRef) return;
    dropRef.current = (list) => void addFiles(list);
    return () => {
      dropRef.current = null;
    };
  });

  function removeFile(k: string) {
    setFiles((cur) => {
      const f = cur.find((x) => x.key === k);
      if (f?.preview) URL.revokeObjectURL(f.preview);
      return cur.filter((x) => x.key !== k);
    });
  }

  const uploading = files.some((f) => !f.uploaded && !f.failed);
  const ready = files.filter((f) => f.uploaded);
  const canSend = !busy && !uploading && (text.trim().length > 0 || ready.length > 0);

  async function send() {
    if (!canSend) return;
    setBusy(true);
    try {
      const stored = toStored(text.trim(), picked);
      const mentionIds = picked.filter((p) => stored.includes(`<@${p.id}>`)).map((p) => p.id);
      const m = await postMessage(channel.id, { body: stored, parentId, fileIds: ready.map((f) => f.uploaded!.id), mentionIds });
      files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
      setText('');
      setPicked([]);
      setFiles([]);
      onSent(m);
      requestAnimationFrame(() => area.current?.focus());
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (suggest && matches.length > 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setSuggest({ ...suggest, index: (suggest.index + step + matches.length) % matches.length });
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickPerson(matches[suggest.index] ?? matches[0]!);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSuggest(null);
        return;
      }
    }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); wrap('*'); return; }
    if (mod && e.key.toLowerCase() === 'i') { e.preventDefault(); wrap('_'); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'x') { e.preventDefault(); wrap('~'); return; }
    if (e.key === 'ArrowUp' && !text && onEditLast) { e.preventDefault(); onEditLast(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      const before = text.slice(0, e.currentTarget.selectionStart);
      const insideCode = (before.match(/```/g)?.length ?? 0) % 2 === 1;
      if (insideCode) return;
      e.preventDefault();
      void send();
    }
  }

  const toggleFormat = () => {
    setShowFormat((v) => {
      try { localStorage.setItem(FORMAT_KEY, v ? '0' : '1'); } catch { /* not kept */ }
      return !v;
    });
  };

  const listId = `${id}-people`;
  const active = suggest && matches.length > 0 ? `${listId}-${suggest.index}` : undefined;

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); void send(); }}
      aria-label={label ?? (parentId ? 'Reply' : `Message ${channel.name}`)}
      className="relative mx-4 mb-1 rounded-xl border border-border bg-background shadow-sm focus-within:border-foreground/30 focus-within:ring-1 focus-within:ring-foreground/10"
    >
      {suggest && matches.length > 0 && (
        <ul id={listId} role="listbox" aria-label="People to mention" className="absolute bottom-full left-2 z-20 mb-1 w-72 overflow-hidden rounded-lg border border-border bg-popover py-1 shadow-lg">
          {matches.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === suggest.index}
              onMouseDown={(e) => { e.preventDefault(); pickPerson(p); }}
              onMouseEnter={() => setSuggest({ ...suggest, index: i })}
              className={cn('flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm', i === suggest.index ? 'bg-primary text-primary-foreground' : 'text-foreground')}
            >
              <Avatar size="sm"><AvatarFallback name={p.name} /></Avatar>
              {p.name}
            </li>
          ))}
        </ul>
      )}

      {showFormat && (
        <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b border-border px-2 py-1">
          <ToolbarButton label="Bold" icon="format_bold" shortcut="Ctrl+B" onClick={() => wrap('*')} />
          <ToolbarButton label="Italic" icon="format_italic" shortcut="Ctrl+I" onClick={() => wrap('_')} />
          <ToolbarButton label="Strikethrough" icon="strikethrough_s" shortcut="Ctrl+Shift+X" onClick={() => wrap('~')} />
          <span className="mx-1 h-4 w-px bg-border" />
          <ToolbarButton label="Link" icon="link" onClick={link} />
          <span className="mx-1 h-4 w-px bg-border" />
          <ToolbarButton label="Numbered list" icon="format_list_numbered" onClick={() => prefix((n) => `${n + 1}. `)} />
          <ToolbarButton label="Bulleted list" icon="format_list_bulleted" onClick={() => prefix(() => '- ')} />
          <span className="mx-1 h-4 w-px bg-border" />
          <ToolbarButton label="Quote" icon="format_quote" onClick={() => prefix(() => '> ')} />
          <ToolbarButton label="Code" icon="code" onClick={() => wrap('`')} />
          <ToolbarButton label="Code block" icon="data_object" onClick={() => wrap('```\n', '\n```')} />
        </div>
      )}

      <label htmlFor={id} className="sr-only">{parentId ? 'Reply' : 'Message'}</label>
      <textarea
        ref={area}
        id={id}
        rows={1}
        value={text}
        placeholder={placeholder}
        aria-autocomplete="list"
        aria-controls={suggest && matches.length > 0 ? listId : undefined}
        aria-activedescendant={active}
        onChange={(e) => { setText(e.target.value); onTyping(); findMention(e.target.value, e.target.selectionStart); }}
        onSelect={(e) => findMention(e.currentTarget.value, e.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
        onBlur={() => setTimeout(() => setSuggest(null), 150)}
        onPaste={(e) => {
          const list = Array.from(e.clipboardData?.files ?? []);
          if (list.length > 0) {
            e.preventDefault();
            void addFiles(list);
          }
        }}
        className="block max-h-80 min-h-11 w-full resize-none bg-transparent px-3 py-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground"
      />

      {files.length > 0 && (
        <ul aria-label="Attached files" className="flex flex-wrap gap-2 px-3 pb-2">
          {files.map((f) => (
            <li key={f.key} className={cn('group/file relative flex items-center gap-2 rounded-lg border bg-card text-sm', f.failed ? 'border-destructive' : 'border-border', f.preview ? 'p-0' : 'py-1.5 pl-2 pr-7')}>
              {f.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.preview} alt={f.name} className="size-16 rounded-lg object-cover" />
              ) : (
                <>
                  <Icon name="draft" size={18} className="text-muted-foreground" />
                  <span className="max-w-40 truncate text-foreground">{f.name}</span>
                  <span className="text-xs text-muted-foreground">{kb(f.size)}</span>
                </>
              )}
              {!f.uploaded && !f.failed && (
                <span role="status" className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/70">
                  <Icon name="progress_activity" size={18} className="animate-spin text-muted-foreground" />
                  <span className="sr-only">Uploading {f.name}</span>
                </span>
              )}
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                onClick={() => removeFile(f.key)}
                className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-foreground text-background opacity-90 hover:opacity-100"
              >
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-0.5 px-2 pb-1.5">
        <input ref={input} type="file" multiple aria-label="Attach files" className="sr-only" tabIndex={-1} onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        <ToolbarButton label="Attach files" icon="add_circle" onClick={() => input.current?.click()} />
        <ToolbarButton label={showFormat ? 'Hide formatting' : 'Show formatting'} icon="text_format" onClick={toggleFormat} />
        <EmojiPicker onPick={insert} label="Insert emoji" align="start">
          <button type="button" aria-label="Insert emoji" className="flex size-7 items-center justify-center rounded-md text-body hover:bg-muted hover:text-foreground">
            <Icon name="sentiment_satisfied" size={18} />
          </button>
        </EmojiPicker>
        <ToolbarButton label="Mention someone" icon="alternate_email" onClick={() => insert(text && !/\s$/.test(text.slice(0, area.current?.selectionStart ?? text.length)) ? ' @' : '@')} />
        <span className="ml-auto hidden pr-2 text-[11px] text-muted-foreground md:inline">
          <kbd className="font-sans font-semibold">Shift</kbd> + <kbd className="font-sans font-semibold">Enter</kbd> for a new line
        </span>
        <button
          type="submit"
          aria-label="Send"
          disabled={!canSend}
          className={cn('flex h-8 w-10 items-center justify-center rounded-md transition-colors', canSend ? 'bg-primary text-primary-foreground hover:bg-primary-hover' : 'text-muted-foreground')}
        >
          <Icon name="send" size={18} />
        </button>
      </div>
    </form>
  );
}
