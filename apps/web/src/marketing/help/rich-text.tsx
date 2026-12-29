import { Fragment } from 'react';

const MARK = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g;

/**
 * A guide's line of text with its two marks: **bold** for the words on a button, and [label](https://…) for a link to
 * a provider's own help page. Anything else stays plain text, so guide files can't inject markup.
 */
export function RichText({ text }: { text: string }) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MARK)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={m.index} className="font-semibold text-foreground">{m[1]}</strong>);
    else
      out.push(
        <a key={m.index} href={m[3]} rel="noopener noreferrer" className="text-primary underline underline-offset-2 hover:no-underline">
          {m[2]}
        </a>,
      );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <Fragment>{out}</Fragment>;
}

/** The links a line of text carries, for the content check. */
export function linksIn(text: string): string[] {
  return [...text.matchAll(MARK)].filter((m) => m[3]).map((m) => m[3]!);
}
