/*
 * Chat messages are stored as text with light Markdown: *bold* (or **bold**), _italic_, ~strike~,
 * `code`, ``` code blocks ```, > quotes, - and 1. lists, [links](https://…), bare links, and
 * mentions written as <@membership id>. This turns them into React elements: no HTML is ever
 * parsed or injected, so a message can't carry markup or scripts.
 */
import { Fragment, type ReactNode } from 'react';

import { cn } from '@company-brain/design-system';

import type { Person } from '@/lib/chat';

const INLINE =
  /`([^`\n]+)`|<@([0-9a-fA-F-]{36})>|\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)|(https?:\/\/[^\s<>()[\]{}"'`]+)|(?<![\w*])\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*(?![\w*])|(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])|(?<![\w_])_(?=\S)([^_\n]+?)(?<=\S)_(?![\w_])|(?<![\w~])~~?(?=\S)([^~\n]+?)(?<=\S)~~?(?![\w~])/g;

const MENTION = /<@([0-9a-fA-F-]{36})>/g;
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\s)+$/u;

type Ctx = { names: Map<string, string>; meId?: string };

function safeHref(url: string) {
  return /^(https?:|mailto:)/i.test(url) ? url : undefined;
}

function inline(text: string, ctx: Ctx, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const k = `${key}-${i++}`;
    if (m[1] !== undefined) {
      out.push(<code key={k} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em] text-destructive">{m[1]}</code>);
    } else if (m[2] !== undefined) {
      const id = m[2].toLowerCase();
      const name = ctx.names.get(id);
      out.push(
        <span key={k} className={cn('rounded px-0.5 font-medium', id === ctx.meId?.toLowerCase() ? 'bg-warning-subtle text-warning-subtle-foreground' : 'bg-primary-subtle text-primary-subtle-foreground')}>
          @{name ?? 'someone'}
        </span>,
      );
    } else if (m[3] !== undefined && m[4] !== undefined) {
      out.push(<a key={k} href={safeHref(m[4])} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline-offset-2 hover:underline">{m[3]}</a>);
    } else if (m[5] !== undefined) {
      const url = m[5].replace(/[.,;:!?*_~]+$/, '');
      out.push(<a key={k} href={safeHref(url)} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-primary underline-offset-2 hover:underline">{url}</a>);
      if (url.length < m[5].length) out.push(m[5].slice(url.length));
    } else if (m[6] !== undefined || m[7] !== undefined) {
      out.push(<strong key={k} className="font-semibold">{inline(m[6] ?? m[7]!, ctx, k)}</strong>);
    } else if (m[8] !== undefined) {
      out.push(<em key={k}>{inline(m[8], ctx, k)}</em>);
    } else if (m[9] !== undefined) {
      out.push(<s key={k}>{inline(m[9], ctx, k)}</s>);
    }
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function lines(group: string[], ctx: Ctx, key: string) {
  return group.map((l, i) => (
    <Fragment key={`${key}-${i}`}>
      {i > 0 && <br />}
      {inline(l, ctx, `${key}-${i}`)}
    </Fragment>
  ));
}

function blocks(text: string, ctx: Ctx, key = 'b'): ReactNode[] {
  const src = text.replace(/\r\n?/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(<p key={`${key}-p${out.length}`} className="whitespace-pre-wrap break-words">{lines(para, ctx, `${key}-p${out.length}`)}</p>);
    para = [];
  };
  for (let i = 0; i < src.length; i++) {
    const line = src[i]!;
    const fence = line.match(/^\s*```(.*)$/);
    if (fence) {
      flush();
      const rest = fence[1] ?? '';
      const code: string[] = [];
      if (rest.endsWith('```') && rest.length >= 3) {
        code.push(rest.slice(0, -3));
      } else {
        if (rest.trim()) code.push(rest);
        while (++i < src.length && !/^\s*```\s*$/.test(src[i]!)) {
          const l = src[i]!;
          if (l.endsWith('```')) { code.push(l.slice(0, -3)); break; }
          code.push(l);
        }
      }
      out.push(<pre key={`${key}-c${out.length}`} className="my-1 overflow-x-auto rounded-md border border-border bg-muted px-3 py-2 font-mono text-xs leading-relaxed text-foreground">{code.join('\n')}</pre>);
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const quote: string[] = [];
      while (i < src.length && /^\s*>/.test(src[i]!)) quote.push(src[i++]!.replace(/^\s*>\s?/, ''));
      i--;
      out.push(<blockquote key={`${key}-q${out.length}`} className="my-1 border-l-4 border-border pl-3 text-body">{blocks(quote.join('\n'), ctx, `${key}-q${out.length}`)}</blockquote>);
      continue;
    }
    const bullet = /^\s*[-*•]\s+/;
    const number = /^\s*\d+[.)]\s+/;
    if (bullet.test(line) || number.test(line)) {
      flush();
      const ordered = number.test(line);
      const re = ordered ? number : bullet;
      const items: string[] = [];
      while (i < src.length && re.test(src[i]!)) items.push(src[i++]!.replace(re, ''));
      i--;
      const k = `${key}-l${out.length}`;
      const li = items.map((it, n) => <li key={`${k}-${n}`}>{inline(it, ctx, `${k}-${n}`)}</li>);
      out.push(ordered ? <ol key={k} className="my-1 list-decimal pl-6">{li}</ol> : <ul key={k} className="my-1 list-disc pl-6">{li}</ul>);
      continue;
    }
    if (line.trim() === '') {
      flush();
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

/** A message's text, formatted. */
export function ChatText({ body, mentions, meId, className }: { body: string; mentions?: Person[]; meId?: string; className?: string }) {
  const names = new Map((mentions ?? []).map((p) => [p.id.toLowerCase(), p.name]));
  const big = body.length <= 24 && EMOJI_ONLY.test(body) && /\p{Extended_Pictographic}/u.test(body);
  return <div className={cn('space-y-1 text-sm leading-relaxed text-foreground', big && 'text-4xl leading-tight', className)}>{blocks(body, { names, meId })}</div>;
}

/** A message as plain words (for previews in lists): mentions become names and the marks go. */
export function plainText(body: string, mentions?: Person[]) {
  const names = new Map((mentions ?? []).map((p) => [p.id.toLowerCase(), p.name]));
  return body
    .replace(MENTION, (_, id: string) => `@${names.get(id.toLowerCase()) ?? 'someone'}`)
    .replace(/```/g, '')
    .replace(/\[([^\]\n]+)\]\((?:https?:\/\/|mailto:)[^\s)]+\)/g, '$1')
    .replace(/(?<![\w])[*_~`]+|[*_~`]+(?![\w])/g, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The composer shows mentions as @Name; the stored text uses <@id>. */
export function toEditable(body: string, mentions?: Person[]) {
  const names = new Map((mentions ?? []).map((p) => [p.id.toLowerCase(), p.name]));
  return body.replace(MENTION, (whole, id: string) => (names.has(id.toLowerCase()) ? `@${names.get(id.toLowerCase())}` : whole));
}

/** Turns the composer's @Name back into <@id> for the people picked from the suggestions. */
export function toStored(text: string, picked: Person[]) {
  let out = text;
  const byLength = [...picked].sort((a, b) => b.name.length - a.name.length);
  for (const p of byLength) {
    const escaped = p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(^|[^\\w@])@${escaped}(?![\\w])`, 'g'), (_, pre: string) => `${pre}<@${p.id}>`);
  }
  return out;
}
