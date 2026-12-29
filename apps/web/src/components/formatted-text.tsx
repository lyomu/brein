import type { ReactNode } from 'react';
import { cn, Heading } from '@company-brain/design-system';
import { apiUrl, pagePath } from '@/lib/company';

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const INLINE = new RegExp(
  [
    `!\\[[^\\]\\n]*\\]\\(/api/v1/files/${UUID}/picture\\)`, // a task picture
    `<@${UUID}>`, // a mention
    '\\*\\*(?=\\S)[\\s\\S]+?\\*\\*',
    '~~(?=\\S)[^~\\n]+~~',
    '`[^`\\n]+`',
    '\\*(?=\\S)[^*\\n]+\\*',
    '\\[[^\\]\\n]+\\]\\([^)\\s]+\\)',
    'https?://[^\\s<>()]+',
  ].join('|'),
);
const SPLIT = new RegExp(`(${INLINE.source})`);

/** Only web, mail and in-app addresses become links. */
const safeHref = (href: string) => (/^(https?:\/\/|mailto:|\/(?!\/))/i.test(href) ? href : null);
/** Markdown escapes (\* and the like) read as the character itself. */
const unescape = (text: string) => text.replace(/\\([\\`*_{}[\]()#+\-.!>~|<])/g, '$1');

type Names = Record<string, string>;

function inline(text: string, names: Names, key = ''): ReactNode[] {
  return text.split(SPLIT).map((part, i) => {
    const k = `${key}${i}`;
    if (i % 2 === 0) return unescape(part);
    if (part.startsWith('![')) {
      const m = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(part)!;
      // eslint-disable-next-line @next/next/no-img-element
      return <img key={k} src={apiUrl(m[2]!)} alt={m[1] || 'Picture'} loading="lazy" className="my-2 block max-h-96 max-w-full rounded-md border border-border" />;
    }
    if (part.startsWith('<@')) {
      const name = names[part.slice(2, -1)];
      return <span key={k} className="rounded bg-primary-subtle px-1 font-medium text-primary">@{name ?? 'someone'}</span>;
    }
    if (part.startsWith('**')) return <strong key={k} className="font-semibold text-foreground">{inline(part.slice(2, -2), names, `${k}-`)}</strong>;
    if (part.startsWith('~~')) return <s key={k}>{inline(part.slice(2, -2), names, `${k}-`)}</s>;
    if (part.startsWith('`')) return <code key={k} className="rounded bg-secondary px-1 font-mono text-xs">{part.slice(1, -1)}</code>;
    if (part.startsWith('*')) return <em key={k}>{inline(part.slice(1, -1), names, `${k}-`)}</em>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    const label = link ? unescape(link[1]!) : part;
    const href = safeHref(link ? link[2]! : part);
    return href ? (
      <a key={k} href={pagePath(href)} rel="noreferrer noopener" className="text-primary underline">{label}</a>
    ) : (
      label
    );
  });
}

type Block = { kind: 'p' | 'h' | 'ul' | 'ol' | 'quote' | 'code' | 'hr'; lines: string[] };

function blocks(text: string): Block[] {
  const out: Block[] = [];
  let open: Block | null = null;
  let fence = false;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (fence) {
      if (/^\s*```/.test(line)) {
        fence = false;
        open = null;
      } else open!.lines.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) {
      out.push((open = { kind: 'code', lines: [] }));
      fence = true;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push({ kind: 'hr', lines: [] });
      open = null;
      continue;
    }
    const quote = /^\s*>\s?(.*)$/.exec(line);
    const bullet = /^\s*[-*•]\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(line);
    const number = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const kind: Block['kind'] = quote ? 'quote' : bullet ? 'ul' : number ? 'ol' : heading ? 'h' : 'p';
    if (!line.trim()) {
      open = null;
      continue;
    }
    if (!open || open.kind !== kind || kind === 'h') out.push((open = { kind, lines: [] }));
    open.lines.push((quote ?? bullet ?? number ?? heading)?.[1] ?? line);
  }
  return out;
}

/**
 * Text people typed with formatting (Markdown: bold, lists, quotes, code, links), with mentions
 * shown by name and pictures that are task files. Built from elements, never from HTML.
 */
export function FormattedText({ text, className, names = {} }: { text: string; className?: string; names?: Names }) {
  return (
    <div className={cn('space-y-3 break-words text-sm text-body', className)}>
      {blocks(text).map((b, i) => {
        if (b.kind === 'h') return <Heading key={i} size="card">{inline(b.lines[0]!, names)}</Heading>;
        if (b.kind === 'p') return <p key={i} className="whitespace-pre-wrap">{inline(b.lines.join('\n'), names)}</p>;
        if (b.kind === 'hr') return <hr key={i} className="border-border" />;
        if (b.kind === 'code') return <pre key={i} className="overflow-x-auto rounded-md bg-secondary p-3 font-mono text-xs text-foreground"><code>{b.lines.join('\n')}</code></pre>;
        if (b.kind === 'quote') return <blockquote key={i} className="whitespace-pre-wrap border-l-2 border-border pl-3 text-muted-foreground">{inline(b.lines.join('\n'), names)}</blockquote>;
        const Tag = b.kind;
        return (
          <Tag key={i} className={cn('space-y-1 pl-5', Tag === 'ul' ? 'list-disc' : 'list-decimal')}>
            {b.lines.map((l, j) => <li key={j}>{inline(l, names)}</li>)}
          </Tag>
        );
      })}
    </div>
  );
}
