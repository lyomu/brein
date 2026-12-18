import type { Editor } from '@tiptap/core';

import { pageTitle } from './api';

/** The light-theme wiki colours, written out so an exported file looks right on its own. */
export const WIKI_LIGHT: Record<string, string> = {
  '--wiki-grey': '#525252',
  '--wiki-red': '#b91c1c',
  '--wiki-orange': '#b45309',
  '--wiki-yellow': '#854d0e',
  '--wiki-green': '#15803d',
  '--wiki-blue': '#1d4ed8',
  '--wiki-purple': '#7e22ce',
  '--wiki-pink': '#be185d',
  '--wiki-grey-bg': '#ececec',
  '--wiki-red-bg': '#fee2e2',
  '--wiki-orange-bg': '#ffedd5',
  '--wiki-yellow-bg': '#fef9c3',
  '--wiki-green-bg': '#dcfce7',
  '--wiki-blue-bg': '#dbeafe',
  '--wiki-purple-bg': '#f3e8ff',
  '--wiki-pink-bg': '#fce7f3',
};

export type ExportFormat = 'markdown' | 'html' | 'pdf';

/** A safe file name from a page title. */
export function fileName(title: string, extension: string): string {
  const base = pageTitle(title)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return `${base || 'Untitled'}.${extension}`;
}

export function pageMarkdown(editor: Editor, title: string): string {
  const heading = title.trim() ? `# ${title.trim()}\n\n` : '';
  return `${heading}${editor.getMarkdown().trim()}\n`;
}

const STYLE = `
:root{${Object.entries(WIKI_LIGHT).map(([k, v]) => `${k}:${v}`).join(';')}}
body{font:14px/1.6 system-ui,-apple-system,'Segoe UI',sans-serif;color:#111;max-width:720px;margin:40px auto;padding:0 20px}
h1.page-title{font-size:40px;line-height:1.2;margin:0 0 24px}
h1{font-size:24px;margin:28px 0 8px}h2{font-size:20px;margin:22px 0 6px}h3{font-size:16px;margin:18px 0 4px}h4{font-size:14px;margin:14px 0 4px}
p{margin:8px 0}blockquote{border-left:3px solid #111;margin:8px 0;padding-left:12px;color:#444}
code{background:#f0f0f0;border-radius:3px;padding:1px 4px;font-family:ui-monospace,Menlo,monospace;font-size:.9em}
pre{background:#f0f0f0;border-radius:8px;padding:12px;overflow-x:auto}pre code{background:none;padding:0}
hr{border:0;border-top:1px solid #ddd;margin:16px 0}a{color:#1d4ed8}
ul[data-type=taskList]{list-style:none;padding-left:0}ul[data-type=taskList] li{display:flex;gap:8px}ul[data-type=taskList] li>div{flex:1}
[data-type=callout]{display:flex;gap:8px;background:var(--wiki-grey-bg);border-radius:8px;padding:10px 12px;margin:8px 0}
[data-type=callout][data-color=red]{background:var(--wiki-red-bg)}[data-type=callout][data-color=orange]{background:var(--wiki-orange-bg)}
[data-type=callout][data-color=yellow]{background:var(--wiki-yellow-bg)}[data-type=callout][data-color=green]{background:var(--wiki-green-bg)}
[data-type=callout][data-color=blue]{background:var(--wiki-blue-bg)}[data-type=callout][data-color=purple]{background:var(--wiki-purple-bg)}
[data-type=callout][data-color=pink]{background:var(--wiki-pink-bg)}
.callout-body{flex:1}[data-type=columns]{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:16px}
details{margin:8px 0}summary{cursor:pointer;font-weight:600}summary[data-level="1"]{font-size:24px}summary[data-level="2"]{font-size:20px}summary[data-level="3"]{font-size:16px}summary[data-level="4"]{font-size:14px}
@media print{body{margin:0;max-width:none}}
`;

/** Turns the editor's HTML into a page that stands on its own (no scripts, no app styles). */
export function standaloneHtml(title: string, bodyHtml: string): string {
  const doc = new DOMParser().parseFromString(`<body>${bodyHtml}</body>`, 'text/html');
  // Equations show as their LaTeX source: a file can't carry the app's maths renderer.
  doc.querySelectorAll('[data-type="inline-math"], [data-type="block-math"]').forEach((el) => {
    const code = doc.createElement('code');
    code.textContent = el.getAttribute('data-latex') ?? el.textContent ?? '';
    el.replaceWith(code);
  });
  // A link to another page has nowhere to go outside the app, so keep just its name.
  doc.querySelectorAll('[data-type="page-link"]').forEach((el) => {
    const p = doc.createElement('p');
    p.textContent = `📄 ${el.getAttribute('data-title') || 'Untitled'}`;
    el.replaceWith(p);
  });
  // Toggles start open, so the whole page reads on paper.
  doc.querySelectorAll('details').forEach((el) => el.setAttribute('open', ''));
  doc.querySelectorAll('script, iframe, object, embed').forEach((el) => el.remove());
  const heading = title.trim() ? `<h1 class="page-title"></h1>` : '';
  const out = new DOMParser().parseFromString(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title></title><style>${STYLE}</style></head><body>${heading}${doc.body.innerHTML}</body></html>`,
    'text/html',
  );
  out.title = pageTitle(title);
  const h1 = out.querySelector('h1.page-title');
  if (h1) h1.textContent = title.trim();
  return `<!doctype html>\n${out.documentElement.outerHTML}`;
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Opens the browser's print dialog on a clean copy of the page: choose "Save as PDF". */
export function printPage(html: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.srcdoc = html;
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return frame.remove();
    win.onafterprint = () => frame.remove();
    win.focus();
    win.print();
    // Some browsers never report the print finishing.
    setTimeout(() => frame.remove(), 120_000);
  };
  document.body.appendChild(frame);
}

export function exportPage(editor: Editor, title: string, format: ExportFormat) {
  if (format === 'markdown') {
    download(fileName(title, 'md'), pageMarkdown(editor, title), 'text/markdown;charset=utf-8');
    return;
  }
  const html = standaloneHtml(title, editor.getHTML());
  if (format === 'html') download(fileName(title, 'html'), html, 'text/html;charset=utf-8');
  else printPage(html);
}
