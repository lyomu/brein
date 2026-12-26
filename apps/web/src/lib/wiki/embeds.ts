/**
 * Embeds (ADR 0046). Only links from these sites are shown in a frame, each rewritten to the site's
 * own embed address; anything else becomes a bookmark. The frame hosts are also the page's CSP
 * frame-src (proxy.ts), so a frame can't load from anywhere else.
 */

export type EmbedProvider = { id: string; name: string; icon: string; hint: string };

/** The sites offered in the insert menu, in menu order. */
export const EMBED_PROVIDERS: EmbedProvider[] = [
  { id: 'youtube', name: 'YouTube', icon: 'smart_display', hint: 'Paste a YouTube video link' },
  { id: 'vimeo', name: 'Vimeo', icon: 'movie', hint: 'Paste a Vimeo video link' },
  { id: 'loom', name: 'Loom', icon: 'videocam', hint: 'Paste a Loom share link' },
  { id: 'figma', name: 'Figma', icon: 'design_services', hint: 'Paste a Figma file or prototype link' },
  { id: 'maps', name: 'Google Maps', icon: 'map', hint: 'Paste a Google Maps link' },
  { id: 'drive', name: 'Google Drive', icon: 'add_to_drive', hint: 'Paste a Google Drive, Docs, Sheets or Slides link' },
  { id: 'miro', name: 'Miro', icon: 'dashboard', hint: 'Paste a Miro board link' },
  { id: 'whimsical', name: 'Whimsical', icon: 'gesture', hint: 'Paste a Whimsical link' },
  { id: 'excalidraw', name: 'Excalidraw', icon: 'draw', hint: 'Paste an Excalidraw link' },
  { id: 'codepen', name: 'CodePen', icon: 'code', hint: 'Paste a CodePen pen link' },
  { id: 'replit', name: 'Replit', icon: 'terminal', hint: 'Paste a Replit link' },
  { id: 'typeform', name: 'Typeform', icon: 'quiz', hint: 'Paste a Typeform link' },
  { id: 'pitch', name: 'Pitch', icon: 'slideshow', hint: 'Paste a public Pitch presentation link' },
  { id: 'onedrive', name: 'OneDrive', icon: 'cloud', hint: 'Paste a OneDrive embed link' },
  { id: 'lucid', name: 'Lucid', icon: 'schema', hint: 'Paste a Lucidchart or Lucidspark link' },
];

/** Every host a frame may load from. Kept in step with toEmbed below. */
export const FRAME_HOSTS = [
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
  'https://www.loom.com',
  'https://embed.figma.com',
  'https://www.google.com',
  'https://drive.google.com',
  'https://docs.google.com',
  'https://miro.com',
  'https://whimsical.com',
  'https://excalidraw.com',
  'https://codepen.io',
  'https://replit.com',
  'https://form.typeform.com',
  'https://pitch.com',
  'https://onedrive.live.com',
  'https://lucid.app',
];

export type EmbedTarget = { provider: string; src: string; height: number };

const seg = (path: string, i: number) => path.split('/').filter(Boolean)[i] ?? '';
const ID = /^[A-Za-z0-9_-]{4,128}$/;

/** The frame for a link, or null when the site isn't allowed (it becomes a bookmark instead). */
export function toEmbed(raw: string): EmbedTarget | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  const path = u.pathname;
  const frame = (provider: string, src: string, height = 400): EmbedTarget => ({ provider, src, height });

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    const id = host === 'youtu.be' ? seg(path, 0) : path.startsWith('/shorts/') || path.startsWith('/embed/') ? seg(path, 1) : u.searchParams.get('v') ?? '';
    return ID.test(id) ? frame('YouTube', `https://www.youtube-nocookie.com/embed/${id}`, 360) : null;
  }
  if (host === 'vimeo.com') {
    const id = path.split('/').filter(Boolean).find((p) => /^\d+$/.test(p)) ?? '';
    return id ? frame('Vimeo', `https://player.vimeo.com/video/${id}`, 360) : null;
  }
  if (host === 'loom.com' && (path.startsWith('/share/') || path.startsWith('/embed/'))) {
    const id = seg(path, 1);
    return ID.test(id) ? frame('Loom', `https://www.loom.com/embed/${id}`, 360) : null;
  }
  if (host === 'figma.com' && /^\/(file|design|proto|board|slides)\//.test(path)) {
    return frame('Figma', `https://embed.figma.com${path}?embed-host=company-brain`, 450);
  }
  if ((host === 'google.com' || host === 'maps.google.com') && (path.startsWith('/maps') || host === 'maps.google.com')) {
    const place = path.match(/\/maps\/place\/([^/]+)/)?.[1];
    const at = path.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const q = u.searchParams.get('q') ?? (place ? decodeURIComponent(place.replace(/\+/g, ' ')) : at ? `${at[1]},${at[2]}` : '');
    return q ? frame('Google Maps', `https://www.google.com/maps?q=${encodeURIComponent(q)}&output=embed`, 360) : null;
  }
  if (host === 'drive.google.com' && path.startsWith('/file/d/')) {
    const id = seg(path, 2);
    return ID.test(id) ? frame('Google Drive', `https://drive.google.com/file/d/${id}/preview`, 480) : null;
  }
  if (host === 'docs.google.com') {
    const kind = seg(path, 0);
    const id = seg(path, 2);
    if (['document', 'spreadsheets', 'presentation'].includes(kind) && seg(path, 1) === 'd' && ID.test(id)) {
      const name = kind === 'document' ? 'Google Docs' : kind === 'spreadsheets' ? 'Google Sheets' : 'Google Slides';
      return frame(name, `https://docs.google.com/${kind}/d/${id}/preview`, 480);
    }
    return null;
  }
  if (host === 'miro.com' && path.startsWith('/app/board/')) {
    const id = seg(path, 2);
    return id ? frame('Miro', `https://miro.com/app/live-embed/${encodeURIComponent(id)}/`, 450) : null;
  }
  if (host === 'whimsical.com') {
    const last = path.split('/').filter(Boolean).pop() ?? '';
    const id = last.split('-').pop() ?? '';
    return ID.test(id) ? frame('Whimsical', `https://whimsical.com/embed/${id}`, 450) : null;
  }
  if (host === 'excalidraw.com') return frame('Excalidraw', `https://excalidraw.com/${u.hash}`, 450);
  if (host === 'codepen.io' && seg(path, 1) === 'pen') {
    const user = seg(path, 0);
    const id = seg(path, 2);
    return ID.test(id) ? frame('CodePen', `https://codepen.io/${encodeURIComponent(user)}/embed/${id}?default-tab=result`, 400) : null;
  }
  if (host === 'replit.com' && path.startsWith('/@')) return frame('Replit', `https://replit.com${path}?embed=true`, 450);
  if ((host === 'form.typeform.com' || host.endsWith('.typeform.com')) && path.startsWith('/to/')) {
    const id = seg(path, 1);
    return ID.test(id) ? frame('Typeform', `https://form.typeform.com/to/${id}`, 500) : null;
  }
  if (host === 'pitch.com' && (path.startsWith('/public/') || path.startsWith('/embed/'))) {
    const id = seg(path, 1);
    return ID.test(id) ? frame('Pitch', `https://pitch.com/embed/${id}`, 450) : null;
  }
  if (host === 'onedrive.live.com' && path.startsWith('/embed')) return frame('OneDrive', `https://onedrive.live.com${path}${u.search}`, 450);
  if (host === 'lucid.app') {
    const m = path.match(/\/(?:lucidchart|lucidspark|documents\/view|documents\/embedded)\/([A-Za-z0-9-]{8,})/);
    return m ? frame('Lucid', `https://lucid.app/documents/embedded/${m[1]}`, 450) : null;
  }
  return null;
}
