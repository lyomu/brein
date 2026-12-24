'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button } from '@company-brain/design-system';

import { attachmentUrl, type MailAttachment } from '@/lib/mail';
import { cleanMailHtml, mailFrameDocument, pictureRefs, type PictureSources } from '@/lib/mail-html';

const MAX_INLINE_BYTES = 2 * 1024 * 1024;
const MAX_LINKED = 40;
const PICTURE_TYPE = /^image\/(png|jpe?g|gif|webp)$/i;

/** Fetches a picture with the reader's sign-in and returns it as a data address, which is the only kind the message frame may show. */
async function asDataAddress(url: string, type?: string): Promise<string> {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Could not fetch the picture (${res.status}).`);
  const blob = await res.blob();
  const typed = type ? new Blob([blob], { type }) : blob;
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the picture.'));
    reader.readAsDataURL(typed);
  });
}

/** A message's text: the formatted version in a locked-down frame when there is one, else plain text. */
export function MessageBody({
  messageId,
  text,
  html,
  from,
  attachments = [],
}: {
  messageId?: string;
  text: string;
  html: string | null;
  from: string;
  attachments?: MailAttachment[];
}) {
  const [plain, setPlain] = useState(false);
  const [images, setImages] = useState(false);
  const [pictures, setPictures] = useState<PictureSources>({ cid: {}, remote: {} });
  const refs = useMemo(() => (html ? pictureRefs(html) : { cids: [], urls: [] }), [html]);
  const inlineKey = attachments.map((a) => `${a.id}:${a.scanStatus}`).join(',');

  // inline pictures come with the message itself, so they are always shown (once the virus scan has passed them)
  useEffect(() => {
    let live = true;
    for (const a of attachments) {
      const id = a.contentId;
      if (!id || !refs.cids.includes(id) || a.scanStatus !== 'clean') continue;
      if (!PICTURE_TYPE.test(a.contentType) || a.sizeBytes > MAX_INLINE_BYTES) continue;
      asDataAddress(attachmentUrl(a.id), a.contentType)
        .then((data) => live && setPictures((p) => ({ ...p, cid: { ...p.cid, [id]: data } })))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inlineKey, refs]);

  // linked pictures go through the server only after the reader asks for them
  useEffect(() => {
    if (!images || !messageId) return;
    let live = true;
    for (const url of refs.urls.slice(0, MAX_LINKED)) {
      asDataAddress(`/api/v1/mail/messages/${messageId}/image?url=${encodeURIComponent(url)}`)
        .then((data) => live && setPictures((p) => ({ ...p, remote: { ...p.remote, [url]: data } })))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [images, messageId, refs]);

  const cleaned = useMemo(() => (html ? cleanMailHtml(html, images, pictures) : null), [html, images, pictures]);
  const showFormatted = !!html && !!cleaned?.html && !plain;
  return (
    <div className="mt-2">
      {showFormatted ? (
        <iframe
          title={`Message from ${from}`}
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          srcDoc={mailFrameDocument(cleaned.html)}
          className="h-96 w-full rounded border border-border bg-white"
        />
      ) : (
        <pre className="whitespace-pre-wrap break-words font-sans text-sm text-body">{text}</pre>
      )}
      {html && (
        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          {showFormatted && cleaned.blockedImages > 0 && (
            <>
              <span>{cleaned.blockedImages} picture{cleaned.blockedImages === 1 ? '' : 's'} not loaded.</span>
              <Button size="sm" variant="ghost" onClick={() => setImages(true)}>Show pictures</Button>
            </>
          )}
          {showFormatted && images && cleaned.loadingImages > 0 && (
            <span>{cleaned.loadingImages} picture{cleaned.loadingImages === 1 ? '' : 's'} loading or unavailable.</span>
          )}
          <Button size="sm" variant="ghost" onClick={() => setPlain((p) => !p)}>{plain ? 'Show formatted' : 'Show plain text'}</Button>
        </div>
      )}
    </div>
  );
}
