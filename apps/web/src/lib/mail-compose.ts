/* Pure helpers for writing mail: who a reply goes to, subjects, quoting and forwarding. No network. */
import type { MailMessage, ThreadDetail } from './mail';

export type ComposeMode = 'new' | 'reply' | 'replyAll' | 'forward';

const ADDRESS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const isAddress = (a: string) => ADDRESS.test(a.trim());

/** "Ana <ana@x.test>, bo@y.test; c@z.test" → ["ana@x.test", "bo@y.test", "c@z.test"]. */
export function parseAddresses(text: string): string[] {
  return text
    .split(/[,;\s]+/)
    .map((p) => p.trim().replace(/^.*<([^>]+)>.*$/, '$1').replace(/^<|>$/g, '').toLowerCase())
    .filter(Boolean);
}

const lower = (a: string) => a.trim().toLowerCase();
const unique = (list: string[]) => [...new Set(list.map(lower))];

/** The message a reply answers: the newest one received, else the newest one. */
export function replyTarget(d: ThreadDetail): MailMessage | null {
  return [...d.messages].reverse().find((m) => m.direction === 'in') ?? d.messages[d.messages.length - 1] ?? null;
}

/** To and Cc for a reply. Reply all adds everyone else on the message, never the mailbox itself. */
export function replyRecipients(m: MailMessage, mailbox: string, all: boolean): { to: string[]; cc: string[] } {
  const me = lower(mailbox);
  const to = m.direction === 'in' ? [m.fromAddr] : m.to;
  if (!all) return { to: unique(to).filter((a) => a !== me), cc: [] };
  const toList = unique(m.direction === 'in' ? [m.fromAddr, ...m.to] : m.to).filter((a) => a !== me);
  const cc = unique(m.cc).filter((a) => a !== me && !toList.includes(a));
  return { to: toList.length > 0 ? toList : unique(to), cc };
}

export function replySubject(subject: string): string {
  const s = subject.trim() || '(no subject)';
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

export function forwardSubject(subject: string): string {
  const s = subject.trim() || '(no subject)';
  return /^(fwd?|fw):/i.test(s) ? s : `Fwd: ${s}`;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Plain text as safe HTML paragraphs. The original message's own HTML is never copied into what we send. */
export function textToHtml(text: string): string {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

const longDate = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const sender = (m: MailMessage) => (m.fromName ? `${m.fromName} <${m.fromAddr}>` : m.fromAddr);

/** The earlier message under a reply, as text ("> " lines) and as HTML (a blockquote of its text). */
export function quoted(m: MailMessage): { text: string; html: string } {
  const intro = `On ${longDate(m.sentAt)}, ${sender(m)} wrote:`;
  const body = m.body.trim();
  return {
    text: `${intro}\n${body.split('\n').map((l) => `> ${l}`).join('\n')}`,
    html: `<p>${escapeHtml(intro)}</p><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${textToHtml(body)}</blockquote>`,
  };
}

/** The header and text of a forwarded message, to start the composer with. */
export function forwardIntro(m: MailMessage): string {
  const head = [
    '---------- Forwarded message ---------',
    `From: ${sender(m)}`,
    `Date: ${longDate(m.sentAt)}`,
    `Subject: ${m.subject}`,
    `To: ${m.to.join(', ')}`,
    ...(m.cc.length ? [`Cc: ${m.cc.join(', ')}`] : []),
  ];
  return `<p></p><p>${head.map(escapeHtml).join('<br>')}</p>${textToHtml(m.body)}`;
}

/** "1.2 MB", "340 KB", "12 bytes". */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** Time in a list: the time today, the day this year, the full date before. */
export function listTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fullTime(iso: string): string {
  return new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** A Material Symbols name for a file, by its type. */
export function fileIcon(contentType: string, name: string): string {
  const t = contentType.toLowerCase();
  if (t.startsWith('image/')) return 'image';
  if (t === 'application/pdf' || name.toLowerCase().endsWith('.pdf')) return 'picture_as_pdf';
  if (t.includes('sheet') || t.includes('excel') || /\.(xlsx?|csv)$/i.test(name)) return 'table_chart';
  if (t.includes('presentation') || /\.pptx?$/i.test(name)) return 'slideshow';
  if (t.includes('zip') || t.includes('compressed')) return 'folder_zip';
  if (t.startsWith('audio/')) return 'audio_file';
  if (t.startsWith('video/')) return 'video_file';
  return 'description';
}
