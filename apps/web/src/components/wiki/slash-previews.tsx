import { Icon } from '@company-brain/design-system';

import type { SlashItem } from './slash-menu';

const Line = ({ w = '100%' }: { w?: string }) => <span className="block h-1.5 rounded-full bg-border" style={{ width: w }} />;

/** A small static picture of what a block looks like, for the insert menu's preview card. Plain markup, no images. */
export function SlashPreview({ item }: { item: SlashItem }) {
  const id = item.id;
  let body: React.ReactNode;

  if (/^h[1-4]$/.test(id) || id.startsWith('toggle-h')) {
    const size = { h1: 'text-h1', h2: 'text-h2', h3: 'text-h3', h4: 'text-h4' }[id.replace('toggle-', '')] ?? 'text-h3';
    body = (
      <div className="space-y-2">
        <p className={`${size} font-bold text-foreground`}>{id.startsWith('toggle') ? '▸ ' : ''}Heading</p>
        <Line w="80%" />
        <Line w="60%" />
      </div>
    );
  } else if (['bullet', 'numbered', 'todo', 'toggle'].includes(id)) {
    const mark = (n: number) => (id === 'bullet' ? '•' : id === 'numbered' ? `${n}.` : id === 'todo' ? '☐' : '▸');
    body = (
      <ul className="space-y-2 text-xs text-foreground">
        {[1, 2, 3].map((n) => (
          <li key={n} className="flex items-center gap-2">
            <span className="w-3 text-muted-foreground">{mark(n)}</span>
            <Line w={`${90 - n * 15}%`} />
          </li>
        ))}
      </ul>
    );
  } else if (id === 'table' || id === 'import-csv' || id === 'view-projects' || id === 'view-goals') {
    body = (
      <div className="grid grid-cols-3 overflow-hidden rounded border border-border text-2xs">
        {['Name', 'Owner', 'Status', 'Gold', 'Amara', 'Done', 'Silver', 'Kofi', 'Doing'].map((c, i) => (
          <span key={i} className={`border-border px-1.5 py-1 ${i < 3 ? 'bg-secondary font-medium text-foreground' : 'text-body'} ${i % 3 ? 'border-l' : ''} ${i > 2 ? 'border-t' : ''}`}>
            {c}
          </span>
        ))}
      </div>
    );
  } else if (id.startsWith('columns-')) {
    const n = Number(id.slice(-1));
    body = (
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
        {Array.from({ length: n }, (_, i) => (
          <div key={i} className="space-y-1.5 rounded border border-dashed border-border p-1.5">
            <Line />
            <Line w="70%" />
          </div>
        ))}
      </div>
    );
  } else if (id === 'quote' || id === 'callout') {
    body = (
      <div className={id === 'quote' ? 'border-l-2 border-foreground pl-2' : 'flex gap-2 rounded bg-secondary p-2'}>
        {id === 'callout' && <span>💡</span>}
        <div className="flex-1 space-y-1.5">
          <Line />
          <Line w="70%" />
        </div>
      </div>
    );
  } else if (id.startsWith('chart-')) {
    body = (
      <svg viewBox="0 0 120 60" className="h-16 w-full text-primary" role="presentation">
        {id === 'chart-line' ? (
          <polyline points="4,50 30,34 56,40 82,18 116,10" fill="none" stroke="currentColor" strokeWidth="2" />
        ) : id === 'chart-donut' ? (
          <circle cx="60" cy="30" r="20" fill="none" stroke="currentColor" strokeWidth="10" strokeDasharray="80 46" />
        ) : id === 'chart-number' ? (
          <text x="60" y="40" textAnchor="middle" fontSize="26" fontWeight="700" fill="currentColor">1,284</text>
        ) : id === 'chart-hbar' ? (
          [40, 90, 64].map((w, i) => <rect key={i} x="4" y={6 + i * 18} width={w} height="12" rx="2" fill="currentColor" />)
        ) : (
          [30, 46, 20, 52].map((h, i) => <rect key={i} x={10 + i * 28} y={56 - h} width="18" height={h} rx="2" fill="currentColor" />)
        )}
      </svg>
    );
  } else if (id === 'mention-person') {
    body = (
      <p className="text-sm text-foreground">
        Hey, <span className="rounded bg-secondary px-1 text-primary">@Amara Obi</span> could you check this?
      </p>
    );
  } else if (id === 'date') {
    body = (
      <p className="text-sm text-foreground">
        Will do this <span className="rounded bg-secondary px-1 text-primary">⏰ Tomorrow 9:00</span>
      </p>
    );
  } else if (id === 'toc') {
    body = (
      <ul className="space-y-1 text-xs text-primary underline underline-offset-2">
        <li>What&apos;s new</li>
        <li className="pl-3">Team mission</li>
        <li className="pl-3">Objectives</li>
      </ul>
    );
  } else if (id === 'code' || id === 'mermaid') {
    body = (
      <pre className="rounded bg-secondary p-2 font-mono text-2xs text-foreground">{id === 'mermaid' ? 'graph TD\n  A --> B' : 'const x = 42;'}</pre>
    );
  } else {
    body = (
      <div className="flex h-16 items-center justify-center rounded bg-secondary">
        <Icon name={item.icon} size={28} className="text-muted-foreground" />
      </div>
    );
  }
  return <div className="bg-background p-3">{body}</div>;
}
