import DOMPurify from 'dompurify';

/**
 * Cleans the HTML of a received message before it is shown (ADR 0037). The result is meant for a
 * sandboxed frame that also has its own content rules, so this is the second of three layers.
 * Scripts, forms, embedded frames and event handlers are removed. Pictures that would be fetched
 * from another server are removed too, unless the reader chose to show them, because fetching
 * them tells the sender the mail was opened.
 */
export function cleanMailHtml(html: string, allowImages: boolean): { html: string; blockedImages: number } {
  if (!DOMPurify.isSupported) return { html: '', blockedImages: 0 };
  let blocked = 0;
  const purifier = DOMPurify(window);
  purifier.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') ?? '';
      if (!/^(https?:|mailto:|tel:|#)/i.test(href)) node.removeAttribute('href');
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer nofollow');
    }
    if (node.tagName === 'IMG') {
      const src = node.getAttribute('src') ?? '';
      if (/^https?:/i.test(src) && !allowImages) {
        blocked += 1;
        node.removeAttribute('src');
        node.setAttribute('alt', node.getAttribute('alt') || 'Picture not loaded');
      } else if (!/^(https?:|data:image\/)/i.test(src)) {
        node.removeAttribute('src');
      }
      node.removeAttribute('srcset');
    }
  });
  const out = purifier.sanitize(html, {
    FORBID_TAGS: ['form', 'input', 'button', 'select', 'textarea', 'iframe', 'frame', 'object', 'embed', 'meta', 'link', 'base', 'svg', 'math'],
    FORBID_ATTR: ['srcset', 'formaction', 'ping'],
  });
  return { html: out, blockedImages: blocked };
}

/** The page the sandboxed frame shows: cleaned HTML under a rule that allows no scripts, frames or outside requests (pictures only when allowed). */
export function mailFrameDocument(cleaned: string, allowImages: boolean): string {
  const img = allowImages ? 'img-src data: https: http:' : 'img-src data:';
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; ${img}"><base target="_blank"><style>body{font:13px/1.5 system-ui,sans-serif;margin:8px;color:#222;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}</style></head><body>${cleaned}</body></html>`;
}
