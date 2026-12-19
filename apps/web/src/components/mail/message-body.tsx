'use client';

import { useMemo, useState } from 'react';
import { Button } from '@company-brain/design-system';

import { cleanMailHtml, mailFrameDocument } from '@/lib/mail-html';

/** A message's text: the formatted version in a locked-down frame when there is one, else plain text. */
export function MessageBody({ text, html, from }: { text: string; html: string | null; from: string }) {
  const [plain, setPlain] = useState(false);
  const [images, setImages] = useState(false);
  const cleaned = useMemo(() => (html ? cleanMailHtml(html, images) : null), [html, images]);
  const showFormatted = !!html && !!cleaned?.html && !plain;
  return (
    <div className="mt-2">
      {showFormatted ? (
        <iframe
          title={`Message from ${from}`}
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          srcDoc={mailFrameDocument(cleaned.html, images)}
          className="h-96 w-full rounded border border-border bg-white"
        />
      ) : (
        <pre className="whitespace-pre-wrap break-words font-sans text-xs text-body">{text}</pre>
      )}
      {html && (
        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          {showFormatted && cleaned.blockedImages > 0 && (
            <>
              <span>{cleaned.blockedImages} picture{cleaned.blockedImages === 1 ? '' : 's'} not loaded.</span>
              <Button size="sm" variant="ghost" onClick={() => setImages(true)}>Show pictures</Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => setPlain((p) => !p)}>{plain ? 'Show formatted' : 'Show plain text'}</Button>
        </div>
      )}
    </div>
  );
}
