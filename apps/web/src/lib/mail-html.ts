import DOMPurify from 'dompurify';

/** The pictures a message needs, already fetched by the page and turned into data addresses (ADR 0037). */
export interface PictureSources {
  /** Inline pictures that arrived with the message, by content id. */
  cid: Record<string, string>;
  /** Pictures the message links to, by their link, fetched through the server's picture proxy. */
  remote: Record<string, string>;
}

export const NO_PICTURES: PictureSources = { cid: {}, remote: {} };

/** The content id a `cid:` link points at. */
export function cidKey(src: string): string {
  let id = src.replace(/^cid:/i, '').trim();
  try {
    id = decodeURIComponent(id);
  } catch {
    // keep it as written
  }
  return id.replace(/^<|>$/g, '');
}

/** The inline and linked pictures in a message, so the page knows what to fetch. */
export function pictureRefs(html: string): { cids: string[]; urls: string[] } {
  const cids = new Set<string>();
  const urls = new Set<string>();
  if (typeof DOMParser === 'undefined') return { cids: [], urls: [] };
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') ?? '';
    if (/^cid:/i.test(src)) cids.add(cidKey(src));
    else if (/^https?:/i.test(src)) urls.add(src);
  });
  return { cids: [...cids], urls: [...urls] };
}

/**
 * Cleans the HTML of a received message before it is shown (ADR 0037). The result is meant for a
 * sandboxed frame that also has its own content rules, so this is the second of three layers.
 * Scripts, forms, embedded frames and event handlers are removed. The frame itself may only show
 * pictures given as data, so every picture is swapped for data the page fetched itself: inline
 * ones from the message's own attachments, linked ones (only when the reader chose to show
 * pictures) through the server's proxy. Anything else has its source removed.
 */
export function cleanMailHtml(
  html: string,
  allowImages: boolean,
  pictures: PictureSources = NO_PICTURES,
): { html: string; blockedImages: number; loadingImages: number } {
  if (!DOMPurify.isSupported) return { html: '', blockedImages: 0, loadingImages: 0 };
  let blocked = 0;
  let loading = 0;
  const purifier = DOMPurify(window);
  purifier.addHook('beforeSanitizeAttributes', (node) => {
    if (node.tagName !== 'IMG') return;
    const src = node.getAttribute('src') ?? '';
    node.removeAttribute('srcset');
    let next: string | null = null;
    if (/^cid:/i.test(src)) {
      next = pictures.cid[cidKey(src)] ?? null;
    } else if (/^https?:/i.test(src)) {
      if (!allowImages) blocked += 1;
      else {
        next = pictures.remote[src] ?? null;
        if (!next) loading += 1;
      }
    } else if (/^data:image\/(png|jpe?g|gif|webp);/i.test(src)) {
      next = src;
    }
    if (next) node.setAttribute('src', next);
    else {
      node.removeAttribute('src');
      node.setAttribute('alt', node.getAttribute('alt') || 'Picture not loaded');
    }
  });
  purifier.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') ?? '';
      if (!/^(https?:|mailto:|tel:|#)/i.test(href)) node.removeAttribute('href');
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer nofollow');
    }
  });
  const out = purifier.sanitize(html, {
    FORBID_TAGS: ['form', 'input', 'button', 'select', 'textarea', 'iframe', 'frame', 'object', 'embed', 'meta', 'link', 'base', 'svg', 'math'],
    FORBID_ATTR: ['srcset', 'formaction', 'ping'],
  });
  return { html: out, blockedImages: blocked, loadingImages: loading };
}

/** The page the sandboxed frame shows: cleaned HTML under a rule that allows no scripts, frames or outside requests; pictures only as data. */
export function mailFrameDocument(cleaned: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><base target="_blank"><style>body{font:13px/1.5 system-ui,sans-serif;margin:8px;color:#222;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${cleaned}</body></html>`;
}
