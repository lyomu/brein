import type { ReactNode } from 'react';
import { cn, Heading } from '@company-brain/design-system';

const INLINE = /(\*\*(?=\S)[\s\S]+?\*\*|`[^`\n]+`|\*(?=\S)[^*\n]+\*|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s<>()]+)/;

/** Only web, mail and in-app addresses become links. */
const safeHref = (href: string) => (/^(https?:\/\/|mailto:|\/(?!\/))/i.test(href) ? href : null);

function inline(text: string, key = ''): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    const k = `${key}${i}`;
    if (i % 2 === 0) return part;
    if (part.startsWith('**')) return <strong key={k} className="font-semibold text-foreground">{inline(part.slice(2, -2), `${k}-`)}</strong>;
    if (part.startsWith('`')) return <code key={k} className="rounded bg-secondary px-1 font-mono text-xs">{part.slice(1, -1)}</code>;
    if (part.startsWith('*')) return <em key={k}>{inline(part.slice(1, -1), `${k}-`)}</em>;
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    const label = link ? link[1]! : part;
    const href = safeHref(link ? link[2]! : part);
    return href ? (
      <a key={k} href={href} rel="noreferrer noopener" className="text-primary underline">{label}</a>
    ) : (
      label
    );
  });
}

type Block = { kind: 'p' | 'h' | 'ul' | 'ol'; lines: string[] };

function blocks(text: string): Block[] {
  const out: Block[] = [];
  let open: Block | null = null;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const number = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const kind: Block['kind'] = bullet ? 'ul' : number ? 'ol' : heading ? 'h' : 'p';
    if (!line.trim()) {
      open = null;
      continue;
    }
    if (!open || open.kind !== kind || kind === 'h') out.push((open = { kind, lines: [] }));
    open.lines.push((bullet ?? number ?? heading)?.[1] ?? line);
  }
  return out;
}

/** Text people typed with simple formatting (bold, lists, links). Built from elements, never from HTML. */
export function FormattedText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn('space-y-3 break-words text-sm text-body', className)}>
      {blocks(text).map((b, i) => {
        if (b.kind === 'h') return <Heading key={i} size="card">{inline(b.lines[0]!)}</Heading>;
        if (b.kind === 'p') return <p key={i} className="whitespace-pre-wrap">{inline(b.lines.join('\n'))}</p>;
        const Tag = b.kind;
        return (
          <Tag key={i} className={cn('space-y-1 pl-5', Tag === 'ul' ? 'list-disc' : 'list-decimal')}>
            {b.lines.map((l, j) => <li key={j}>{inline(l)}</li>)}
          </Tag>
        );
      })}
    </div>
  );
}
