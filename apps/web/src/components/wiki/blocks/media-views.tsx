'use client';

import { useEffect, useRef, useState } from 'react';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Button, Icon, Input, cn, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { csrfToken } from '@/lib/assistant';
import { addFile, MAX_FILE_BYTES } from '@/lib/files';
import { toEmbed } from '@/lib/wiki/embeds';
import { mediaUrl, safeHttp, type BookmarkAttrs, type EmbedAttrs, type MediaAttrs } from '@/lib/wiki/nodes';

import { formatBytes, pageOf } from './context';
import { apiUrl } from '@/lib/company';

const ACCEPT: Record<MediaAttrs['kind'], string> = { image: 'image/png,image/jpeg,image/gif,image/webp', video: 'video/*', audio: 'audio/*', file: '' };
const NOUN: Record<MediaAttrs['kind'], string> = { image: 'an image', video: 'a video', audio: 'an audio clip', file: 'a file' };

/** Uploads a file to the page and fills the block in. */
export async function uploadInto(props: Pick<ReactNodeViewProps, 'editor' | 'updateAttributes'>, file: File, kind: MediaAttrs['kind']) {
  const { pageId } = pageOf(props.editor);
  if (!pageId) throw new Error('Save the page first.');
  if (kind === 'image' && !/^image\/(png|jpe?g|gif|webp)$/.test(file.type)) throw new Error('Pictures can be PNG, JPEG, GIF or WebP.');
  const saved = await addFile('wiki_page', pageId, file);
  props.updateAttributes({ fileId: saved.id, name: file.name, size: file.size, mime: file.type, src: '' });
}

/** A video or audio file played from the browser's own copy (the download route is never shown inline). */
function useBlobUrl(fileId: string, mime: string, enabled: boolean) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !fileId) return;
    let made: string | null = null;
    let live = true;
    void fetch(apiUrl(`/api/v1/files/${fileId}`), { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => {
        if (!buf || !live) return;
        made = URL.createObjectURL(new Blob([buf], { type: mime || 'application/octet-stream' }));
        setUrl(made);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [fileId, mime, enabled]);
  return url;
}

/** An image, video, audio clip or file. Empty, it offers an upload (drop a file or choose one). */
export function MediaView(props: ReactNodeViewProps) {
  const a = props.node.attrs as MediaAttrs;
  const editable = props.editor.isEditable;
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const blob = useBlobUrl(a.fileId, a.mime, a.kind === 'video' || a.kind === 'audio');

  async function take(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return toast.error(`${file.name} is larger than ${formatBytes(MAX_FILE_BYTES)}.`);
    setBusy(true);
    try {
      await uploadInto(props, file, a.kind);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const empty = !a.fileId && !a.src;
  if (empty) {
    return (
      <NodeViewWrapper data-type="media" data-kind={a.kind} contentEditable={false}>
        <div
          onDragOver={(e) => {
            if (!editable) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            if (!editable || !e.dataTransfer.files.length) return;
            e.preventDefault();
            e.stopPropagation();
            setDragging(false);
            void take(e.dataTransfer.files[0]);
          }}
          className={cn('flex items-center gap-3 rounded-md border border-dashed border-border bg-secondary/40 px-3 py-3 text-sm text-muted-foreground', dragging && 'border-primary bg-primary-subtle')}
        >
          <Icon name={a.kind === 'image' ? 'image' : a.kind === 'video' ? 'smart_display' : a.kind === 'audio' ? 'volume_up' : 'attach_file'} size={20} />
          {editable ? (
            <>
              <span className="flex-1">{busy ? 'Uploading…' : `Add ${NOUN[a.kind]}: drop it here or choose one (up to ${formatBytes(MAX_FILE_BYTES)}).`}</span>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
                Upload
              </Button>
              <input ref={input} type="file" hidden accept={ACCEPT[a.kind]} onChange={(e) => void take(e.target.files?.[0])} />
              {(a.kind === 'video' || a.kind === 'audio') && <span className="text-xs">For YouTube or Vimeo, use an Embed block.</span>}
            </>
          ) : (
            <span>Nothing uploaded yet.</span>
          )}
        </div>
      </NodeViewWrapper>
    );
  }

  const url = mediaUrl(a);
  const external = !a.fileId;
  let body: React.ReactNode;
  if (external) {
    // Outside pictures aren't loaded into the page (the security policy keeps content to our own files).
    body = (
      <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm">
        <Icon name="open_in_new" size={16} /> {a.kind === 'image' ? 'Picture' : 'Link'} at {url ? new URL(url).hostname : 'an unknown address'}
      </a>
    );
  } else if (a.kind === 'image') {
    body = <ResizableImage src={url} alt={a.caption || a.name} width={a.width} editable={editable} onWidth={(width) => props.updateAttributes({ width })} />;
  } else if (a.kind === 'video') {
    body = blob ? <video src={blob} controls className="w-full rounded-md" /> : <p className="text-sm text-muted-foreground">Loading video…</p>;
  } else if (a.kind === 'audio') {
    body = blob ? <audio src={blob} controls className="w-full" /> : <p className="text-sm text-muted-foreground">Loading audio…</p>;
  } else {
    body = (
      <a href={url} download={a.name} className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm text-foreground no-underline hover:bg-secondary">
        <Icon name="attach_file" size={18} className="text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate">{a.name || 'File'}</span>
        {a.size > 0 && <span className="text-xs text-muted-foreground">{formatBytes(a.size)}</span>}
        <Icon name="download" size={18} className="text-muted-foreground" />
      </a>
    );
  }

  return (
    <NodeViewWrapper data-type="media" data-kind={a.kind} contentEditable={false} className={cn(props.selected && 'rounded-md ring-2 ring-primary/40')}>
      {body}
      {a.kind !== 'file' && (editable || a.caption) && (
        <input
          aria-label="Caption"
          value={a.caption}
          readOnly={!editable}
          placeholder="Add a caption"
          maxLength={300}
          onChange={(e) => props.updateAttributes({ caption: e.target.value })}
          className="mt-1 w-full bg-transparent text-center text-xs text-muted-foreground outline-none placeholder:text-muted-foreground/60"
        />
      )}
    </NodeViewWrapper>
  );
}

/** A picture whose right edge can be dragged to make it narrower or wider (20–100% of the page). */
function ResizableImage({ src, alt, width, editable, onWidth }: { src: string; alt: string; width: number; editable: boolean; onWidth: (w: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<number | null>(null);
  const shown = live ?? width;
  function start(e: React.PointerEvent) {
    e.preventDefault();
    const parent = box.current?.parentElement?.getBoundingClientRect();
    if (!parent) return;
    const move = (ev: PointerEvent) => setLive(Math.round(Math.min(100, Math.max(20, ((ev.clientX - parent.left) / parent.width) * 100))));
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const w = Math.round(Math.min(100, Math.max(20, ((ev.clientX - parent.left) / parent.width) * 100)));
      setLive(null);
      onWidth(w);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  return (
    <div ref={box} className="group relative" style={{ width: `${shown}%` }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a file on the page, served by the API */}
      <img src={src} alt={alt} className="block w-full rounded-md" draggable={false} />
      {editable && (
        <span
          role="separator"
          aria-label="Resize picture"
          aria-orientation="vertical"
          aria-valuenow={shown}
          tabIndex={0}
          onPointerDown={start}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') onWidth(Math.max(20, width - 5));
            if (e.key === 'ArrowRight') onWidth(Math.min(100, width + 5));
          }}
          className="absolute top-1/2 right-1 h-10 w-1.5 -translate-y-1/2 cursor-ew-resize rounded-full bg-foreground/50 opacity-0 touch:opacity-100 group-hover:opacity-100 focus:opacity-100"
        />
      )}
    </div>
  );
}

/** Asks the API for a link's title and description (it fetches the page through a guarded fetch). */
export async function lookupLink(url: string): Promise<BookmarkAttrs> {
  const token = await csrfToken();
  const r = await fetch(apiUrl('/api/v1/wiki/link-preview'), {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-xsrf-token': token } : {}) },
    body: JSON.stringify({ url }),
  });
  if (!r.ok) {
    const host = (() => {
      try {
        return new URL(url).hostname;
      } catch {
        return url;
      }
    })();
    return { url, title: host, description: '', siteName: host };
  }
  const p = (await r.json()) as BookmarkAttrs;
  return { url: p.url, title: p.title, description: p.description, siteName: p.siteName };
}

function LinkInput({ placeholder, onSubmit, busy }: { placeholder: string; onSubmit: (url: string) => void; busy?: boolean }) {
  const [value, setValue] = useState('');
  return (
    <form
      className="flex items-center gap-2 rounded-md border border-dashed border-border bg-secondary/40 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        const url = value.trim();
        if (!safeHttp(url)) return toast.error('Paste a web address that starts with https://');
        onSubmit(url);
      }}
    >
      <Input aria-label="Link" value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder} className="h-8 flex-1" autoFocus />
      <Button type="submit" size="sm" disabled={busy || !value.trim()}>
        {busy ? 'Adding…' : 'Add'}
      </Button>
    </form>
  );
}

/** A link as a card. Empty, it asks for the link and looks the page up. */
export function BookmarkView(props: ReactNodeViewProps) {
  const a = props.node.attrs as BookmarkAttrs;
  const [busy, setBusy] = useState(false);
  const fetched = useRef(false);

  // A bookmark made from an embed that wasn't allowed arrives with only its link.
  useEffect(() => {
    if (!a.url || a.title || fetched.current || !props.editor.isEditable) return;
    fetched.current = true;
    void lookupLink(a.url).then((found) => props.updateAttributes(found));
  }, [a.url, a.title, props]);

  if (!a.url) {
    return (
      <NodeViewWrapper data-type="bookmark" contentEditable={false}>
        {props.editor.isEditable ? (
          <LinkInput
            placeholder="Paste a link to bookmark"
            busy={busy}
            onSubmit={async (url) => {
              setBusy(true);
              props.updateAttributes(await lookupLink(url));
              setBusy(false);
            }}
          />
        ) : (
          <p className="text-sm text-muted-foreground">An empty bookmark.</p>
        )}
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper data-type="bookmark" contentEditable={false}>
      <a
        href={safeHttp(a.url)}
        target="_blank"
        rel="noopener noreferrer"
        className={cn('block rounded-md border border-border px-3 py-2 text-foreground no-underline hover:bg-secondary', props.selected && 'ring-2 ring-primary/40')}
      >
        <span className="block truncate text-sm font-medium">{a.title || a.url}</span>
        {a.description && <span className="mt-0.5 line-clamp-2 block text-xs text-body">{a.description}</span>}
        <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
          <Icon name="language" size={14} /> {a.siteName || a.url}
        </span>
      </a>
    </NodeViewWrapper>
  );
}

/** A frame from an allowed site. Empty, it asks for the link; a link from elsewhere becomes a bookmark. */
export function EmbedView(props: ReactNodeViewProps) {
  const a = props.node.attrs as EmbedAttrs;
  const editable = props.editor.isEditable;

  function place(url: string) {
    const target = toEmbed(url);
    if (target) {
      props.updateAttributes({ url, provider: target.provider, src: target.src, height: target.height });
      return;
    }
    const pos = props.getPos();
    if (typeof pos !== 'number') return;
    toast.message(`${a.provider ? `That isn't a ${a.provider} link we can show` : 'That site can’t be shown in a page'}, so it was added as a bookmark.`);
    props.editor
      .chain()
      .focus()
      .insertContentAt({ from: pos, to: pos + props.node.nodeSize }, { type: 'bookmark', attrs: { url } })
      .run();
  }

  if (!a.src) {
    return (
      <NodeViewWrapper data-type="embed" contentEditable={false}>
        {editable ? (
          <LinkInput placeholder={a.provider ? `Paste a ${a.provider} link` : 'Paste a link from YouTube, Figma, Google Docs, Miro…'} onSubmit={place} />
        ) : (
          <p className="text-sm text-muted-foreground">An empty embed.</p>
        )}
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper data-type="embed" contentEditable={false} className={cn('overflow-hidden rounded-md border border-border', props.selected && 'ring-2 ring-primary/40')}>
      <iframe
        src={a.src}
        title={`${a.provider} embed`}
        height={a.height}
        className="block w-full border-0 bg-secondary"
        sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
        referrerPolicy="no-referrer"
        allow="fullscreen; clipboard-write; encrypted-media; picture-in-picture"
        loading="lazy"
      />
      <div className="flex items-center gap-2 border-t border-border px-2 py-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{a.provider}</span>
        <a href={safeHttp(a.url)} target="_blank" rel="noopener noreferrer" className="ml-auto flex items-center gap-1">
          Open <Icon name="open_in_new" size={14} />
        </a>
      </div>
    </NodeViewWrapper>
  );
}
