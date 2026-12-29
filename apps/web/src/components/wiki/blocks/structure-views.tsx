'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from '@/lib/nav';
import { generateHTML, type JSONContent } from '@tiptap/core';
import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Button, Checkbox, Icon, Input, Label, Popover, PopoverContent, PopoverTrigger, Textarea, cn, toast } from '@company-brain/design-system';

import { pageTitle } from '@/lib/wiki/api';
import { markdownToContent, runWikiAi } from '@/lib/wiki/ai';
import { wikiExtensions } from '@/lib/wiki/extensions';
import { dateLabel, remindAtFor, type ButtonAttrs, type DateChipAttrs, type SyncedRefAttrs } from '@/lib/wiki/nodes';

import { getJson, pageOf } from './context';
import { scopedKey } from '@/lib/company';

/** Re-renders the view whenever the page changes (for blocks drawn from the rest of the page). */
function useDocVersion(editor: ReactNodeViewProps['editor']) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const bump = () => setV((n) => n + 1);
    editor.on('update', bump);
    return () => {
      editor.off('update', bump);
    };
  }, [editor]);
  return v;
}

/** The page's headings as links, indented by level. */
export function TableOfContentsView(props: ReactNodeViewProps) {
  useDocVersion(props.editor);
  const headings: { id: string; level: number; text: string }[] = [];
  props.editor.state.doc.descendants((node) => {
    if (node.type.name === 'heading' && node.textContent.trim()) {
      headings.push({ id: String(node.attrs.blockId ?? ''), level: Number(node.attrs.level ?? 1), text: node.textContent });
    }
    return node.type.name !== 'heading';
  });
  return (
    <NodeViewWrapper data-type="toc" contentEditable={false} className={cn('rounded-md py-1', props.selected && 'ring-2 ring-primary/40')}>
      <nav aria-label="Table of contents">
        {headings.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add headings to this page and they will be listed here.</p>
        ) : (
          <ul className="space-y-0.5 text-sm">
            {headings.map((h, i) => (
              <li key={`${h.id}-${i}`} style={{ paddingLeft: `${(h.level - 1) * 16}px` }}>
                <a
                  href={h.id ? `#block-${h.id}` : undefined}
                  onClick={(e) => {
                    if (!h.id) return;
                    e.preventDefault();
                    document.getElementById(`block-${h.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    history.replaceState(null, '', `#block-${h.id}`);
                  }}
                  className="text-body underline decoration-border underline-offset-4 hover:text-foreground"
                >
                  {h.text}
                </a>
              </li>
            ))}
          </ul>
        )}
      </nav>
    </NodeViewWrapper>
  );
}

/** Where this page sits: the wiki, its parent pages, then itself. */
export function BreadcrumbView(props: ReactNodeViewProps) {
  const { path, pageTitle: title } = pageOf(props.editor);
  return (
    <NodeViewWrapper data-type="breadcrumb" contentEditable={false} className={cn(props.selected && 'rounded-md ring-2 ring-primary/40')}>
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        <Link href="/knowledge/wiki" className="hover:text-foreground">Wiki</Link>
        {path.map((c) => (
          <span key={c.id} className="flex items-center gap-1">
            <span aria-hidden>/</span>
            <Link href={`/knowledge/wiki/${c.id}`} className="hover:text-foreground">{pageTitle(c.title)}</Link>
          </span>
        ))}
        <span aria-hidden>/</span>
        <span className="text-foreground">{pageTitle(title)}</span>
      </nav>
    </NodeViewWrapper>
  );
}

export const SYNCED_CLIP_KEY = 'wiki-synced-clip';

/** The original of a synced block: an outlined area, with "Copy and sync" to show it on another page. */
export function SyncedBlockView(props: ReactNodeViewProps) {
  const id = String(props.node.attrs.blockId ?? '');
  return (
    <NodeViewWrapper data-type="synced-block" className="group/synced relative rounded-md outline-1 outline-offset-4 outline-[var(--wiki-orange)] hover:outline focus-within:outline">
      <div contentEditable={false} className="absolute -top-6 right-0 hidden items-center gap-2 rounded bg-popover px-1.5 py-0.5 text-2xs text-muted-foreground shadow-sm group-focus-within/synced:flex group-hover/synced:flex">
        <Icon name="sync" size={12} /> Synced block
        <button
          type="button"
          className="font-medium text-foreground hover:underline"
          onClick={() => {
            const ctx = pageOf(props.editor);
            if (!id) return toast.error('Type something in the block first.');
            localStorage.setItem(scopedKey(SYNCED_CLIP_KEY), JSON.stringify({ pageId: ctx.pageId, sourceBlockId: id, pageTitle: ctx.pageTitle }));
            toast.success('Copied. On another page, choose “Paste synced copy” from the insert menu.');
          }}
        >
          Copy and sync
        </button>
      </div>
      <NodeViewContent />
    </NodeViewWrapper>
  );
}

/** A synced copy: the original's content, read-only, with a link to edit it where it lives. */
export function SyncedRefView(props: ReactNodeViewProps) {
  const a = props.node.attrs as SyncedRefAttrs;
  const [state, setState] = useState<{ html: string; title: string; canEdit: boolean } | 'missing' | null>(null);
  useEffect(() => {
    let live = true;
    void getJson<{ content: string; pageTitle: string; canEdit: boolean }>(`/api/v1/wiki/pages/${encodeURIComponent(a.pageId)}/blocks/${encodeURIComponent(a.sourceBlockId)}`).then((b) => {
      if (!live) return;
      if (!b) return setState('missing');
      try {
        const node = JSON.parse(b.content) as JSONContent;
        const inner = node.type === 'syncedBlock' ? (node.content ?? []) : [node];
        setState({ html: generateHTML({ type: 'doc', content: inner }, wikiExtensions({ editable: false })), title: b.pageTitle, canEdit: b.canEdit });
      } catch {
        setState('missing');
      }
    });
    return () => {
      live = false;
    };
  }, [a.pageId, a.sourceBlockId]);
  return (
    <NodeViewWrapper data-type="synced-ref" contentEditable={false} className={cn('rounded-md outline-1 outline-offset-4 outline-[var(--wiki-orange)] hover:outline', props.selected && 'outline')}>
      {state === null && <p className="text-sm text-muted-foreground">Loading synced block…</p>}
      {state === 'missing' && <p className="text-sm text-muted-foreground">This synced block was removed, or you don’t have access to its page.</p>}
      {state && state !== 'missing' && (
        <>
          {/* The original's content as its page saved it, drawn from the page schema (no raw HTML from people). */}
          <div className="wiki-content" dangerouslySetInnerHTML={{ __html: state.html }} />
          <p className="mt-1 flex items-center gap-1 text-2xs text-muted-foreground">
            <Icon name="sync" size={12} /> Synced from
            <Link href={`/knowledge/wiki/${a.pageId}#block-${a.sourceBlockId}`} className="text-foreground hover:underline">{pageTitle(state.title)}</Link>
            {state.canEdit && <span>· edit it there</span>}
          </p>
        </>
      )}
    </NodeViewWrapper>
  );
}

/** A button that adds its preset blocks under itself each time it is clicked. */
export function ButtonView(props: ReactNodeViewProps) {
  const a = props.node.attrs as ButtonAttrs;
  const editable = props.editor.isEditable;
  const [editing, setEditing] = useState(false);
  function run() {
    const pos = props.getPos();
    if (typeof pos !== 'number') return;
    let blocks: JSONContent[];
    try {
      blocks = JSON.parse(a.template) as JSONContent[];
      if (!Array.isArray(blocks) || blocks.length === 0) throw new Error();
    } catch {
      blocks = [{ type: 'paragraph' }];
    }
    props.editor.chain().focus().insertContentAt(pos + props.node.nodeSize, blocks).run();
  }
  return (
    <NodeViewWrapper data-type="button" contentEditable={false} className="flex items-center gap-2">
      <Button size="sm" variant="secondary" onClick={run} disabled={!editable}>
        <Icon name="add" size={16} /> {a.label}
      </Button>
      {editable &&
        (editing ? (
          <Input
            aria-label="Button label"
            defaultValue={a.label}
            maxLength={60}
            className="h-7 w-48"
            autoFocus
            onBlur={(e) => {
              props.updateAttributes({ label: e.target.value.trim() || 'New item' });
              setEditing(false);
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        ) : (
          <button type="button" onClick={() => setEditing(true)} className="text-xs text-muted-foreground hover:text-foreground">
            Rename
          </button>
        ))}
    </NodeViewWrapper>
  );
}

let mermaidReady: Promise<typeof import('mermaid').default> | null = null;
function loadMermaid() {
  mermaidReady ??= import('mermaid').then((m) => {
    m.default.initialize({ startOnLoad: false, securityLevel: 'strict', theme: document.documentElement.classList.contains('dark') ? 'dark' : 'default' });
    return m.default;
  });
  return mermaidReady;
}

/** A Mermaid diagram: the source beside the picture while editing, the picture alone otherwise. */
export function MermaidView(props: ReactNodeViewProps) {
  const code = String(props.node.attrs.code ?? '');
  const editable = props.editor.isEditable;
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      void loadMermaid()
        .then((m) => m.render(`mermaid-${id}`, code))
        .then((r) => {
          if (!live) return;
          setSvg(r.svg);
          setError(null);
        })
        .catch((e: unknown) => live && setError(e instanceof Error ? e.message.split('\n')[0] ?? 'This diagram has a mistake.' : 'This diagram has a mistake.'));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [code, id]);
  return (
    <NodeViewWrapper data-type="mermaid" contentEditable={false} className={cn('rounded-md border border-border', props.selected && 'ring-2 ring-primary/40')}>
      <div className={cn('grid gap-2 p-2', editing && 'md:grid-cols-2')}>
        {editing && (
          <Textarea
            aria-label="Mermaid source"
            value={code}
            onChange={(e) => props.updateAttributes({ code: e.target.value })}
            className="min-h-40 font-mono text-xs"
            spellCheck={false}
          />
        )}
        <div className="min-w-0 overflow-x-auto">
          {error ? (
            <p className="text-xs text-destructive">{error}</p>
          ) : svg ? (
            // Drawn by Mermaid with strict security (its output is sanitised); source text only.
            <div role="img" aria-label="Diagram" dangerouslySetInnerHTML={{ __html: svg }} />
          ) : (
            <p className="text-xs text-muted-foreground">Drawing diagram…</p>
          )}
        </div>
      </div>
      {editable && (
        <div className="flex justify-end border-t border-border px-2 py-1">
          <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setEditing((v) => !v)}>
            {editing ? 'Done' : 'Edit diagram'}
          </button>
        </div>
      )}
    </NodeViewWrapper>
  );
}

/** A prompt for the page AI: the answer streams in below, then Keep puts it in the page in place of this block. */
export function AiBlockView(props: ReactNodeViewProps) {
  const editable = props.editor.isEditable;
  const [prompt, setPrompt] = useState(String(props.node.attrs.prompt ?? ''));
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);

  async function run() {
    const { pageId } = pageOf(props.editor);
    if (!prompt.trim() || !pageId) return;
    props.updateAttributes({ prompt: prompt.trim() });
    stop.current?.abort();
    const ctrl = new AbortController();
    stop.current = ctrl;
    setBusy(true);
    setAnswer('');
    try {
      let text = '';
      for await (const e of runWikiAi(pageId, { skill: 'write', scope: 'page', instruction: prompt.trim() }, ctrl.signal)) {
        if (e.type === 'delta') setAnswer((text += e.text));
        else if (e.type === 'done') setAnswer(e.text);
        else if (e.type === 'error') toast.error(e.message);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'AI could not do this. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function keep() {
    const pos = props.getPos();
    if (typeof pos !== 'number' || !answer.trim()) return;
    const content = markdownToContent(answer).content ?? [];
    props.editor.chain().focus().insertContentAt({ from: pos, to: pos + props.node.nodeSize }, content).run();
  }

  function discard() {
    const pos = props.getPos();
    if (typeof pos === 'number') props.editor.chain().focus().deleteRange({ from: pos, to: pos + props.node.nodeSize }).run();
  }

  return (
    <NodeViewWrapper data-type="ai-block" contentEditable={false} className="rounded-md border border-primary/40 bg-primary-subtle/40 p-2">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <Icon name="auto_awesome" size={18} className="text-primary" />
        <Input
          aria-label="Ask AI to write"
          value={prompt}
          readOnly={!editable}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask AI to write… e.g. “a short intro for new joiners”"
          maxLength={1000}
          className="h-8 flex-1 bg-background"
          autoFocus
        />
        <Button type="submit" size="sm" disabled={!editable || busy || !prompt.trim()}>
          {busy ? 'Writing…' : answer ? 'Try again' : 'Write'}
        </Button>
      </form>
      {answer && <div className="mt-2 rounded bg-background p-2 text-sm whitespace-pre-wrap text-foreground">{answer}</div>}
      {answer && !busy && editable && (
        <div className="mt-2 flex gap-2">
          <Button size="sm" onClick={keep}>Keep</Button>
          <Button size="sm" variant="ghost" onClick={discard}>Discard</Button>
        </div>
      )}
      <p className="mt-1 text-2xs text-muted-foreground">AI can make mistakes. Check what it writes before keeping it.</p>
    </NodeViewWrapper>
  );
}

/** A date in the text. Clicking it changes the date or time and sets a reminder for yourself. */
export function DateChipView(props: ReactNodeViewProps) {
  const a = props.node.attrs as DateChipAttrs;
  const editable = props.editor.isEditable;
  const me = pageOf(props.editor).me.membershipId;
  const update = (next: Partial<DateChipAttrs>) => {
    const merged = { ...a, ...next };
    props.updateAttributes({
      ...next,
      remindAt: merged.reminder && merged.date ? remindAtFor(merged.date, merged.time) : '',
      remindWho: merged.reminder ? (a.remindWho || me) : '',
    });
  };
  const chip = (
    <span className={cn('rounded bg-secondary px-1 text-primary', editable && 'cursor-pointer hover:bg-primary-subtle')}>
      {a.reminder ? '⏰ ' : ''}
      {dateLabel(a)}
    </span>
  );
  return (
    <NodeViewWrapper as="span" data-type="date" contentEditable={false}>
      {editable ? (
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" aria-label={`Date: ${dateLabel(a)}${a.reminder ? ', reminder on' : ''}`} className="inline">
              {chip}
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-64 space-y-3" align="start">
            <div className="space-y-1">
              <Label htmlFor={`date-${a.nodeId}`}>Date</Label>
              <Input id={`date-${a.nodeId}`} type="date" value={a.date} onChange={(e) => update({ date: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`time-${a.nodeId}`}>Time (optional)</Label>
              <Input id={`time-${a.nodeId}`} type="time" value={a.time} onChange={(e) => update({ time: e.target.value })} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={a.reminder}
                disabled={!!a.remindWho && a.remindWho !== me}
                onCheckedChange={(v) => update({ reminder: v === true })}
              />
              Remind me {a.time ? 'at that time' : 'at 9:00 that day'}
            </label>
            {!!a.remindWho && a.remindWho !== me && <p className="text-xs text-muted-foreground">Someone else set this reminder.</p>}
          </PopoverContent>
        </Popover>
      ) : (
        chip
      )}
    </NodeViewWrapper>
  );
}
