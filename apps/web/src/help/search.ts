/**
 * Help search, run in the browser with no outside service. A guide matches when every word typed matches its title,
 * summary, category or own search words, directly or through an everyday synonym. The last word may be half typed.
 */

export type SearchEntry = { slug: string; title: string; summary: string; category: string; searchWords: string[] };

/** Everyday words and the words the guides use for the same thing. */
const SYNONYMS: Record<string, string[]> = {
  email: ['mail', 'mailbox', 'inbox'],
  emails: ['mail', 'mailbox', 'inbox'],
  'e-mail': ['mail', 'mailbox'],
  inbox: ['mail', 'mailbox'],
  login: ['sign', 'signin'],
  logon: ['sign', 'signin'],
  log: ['sign'],
  password: ['sign', 'signin'],
  colleague: ['invite', 'people', 'team'],
  colleagues: ['invite', 'people', 'team'],
  staff: ['people', 'team', 'invite'],
  permission: ['roles', 'access'],
  permissions: ['roles', 'access'],
  access: ['roles', 'permissions'],
  pay: ['billing'],
  payment: ['billing'],
  subscription: ['billing', 'plan'],
  ai: ['company ai', 'assistant', 'agent'],
  chatbot: ['assistant', 'company ai'],
  chat: ['channels', 'messages'],
  meeting: ['calendar', 'event'],
  todo: ['task'],
  ticket: ['request', 'task'],
  doc: ['wiki', 'page'],
  document: ['wiki', 'page'],
  holiday: ['leave'],
  vacation: ['leave'],
};

function words(text: string): string[] {
  return text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9@.-]+/).filter(Boolean);
}

/** How well one typed word matches a guide: 0 for no match. */
function wordScore(word: string, partial: boolean, e: SearchEntry, fields: { title: string[]; extra: string[]; body: string[] }): number {
  const hit = (list: string[], w: string) => list.some((x) => x === w || (partial && x.startsWith(w)));
  const terms = [word, ...(SYNONYMS[word] ?? []).flatMap(words)];
  let best = 0;
  for (const t of terms) {
    const direct = t === word ? 1 : 0.8;
    if (hit(fields.title, t)) best = Math.max(best, 5 * direct);
    else if (hit(fields.extra, t)) best = Math.max(best, 3 * direct);
    else if (hit(fields.body, t)) best = Math.max(best, 1 * direct);
  }
  // A whole phrase from the guide's own search words, such as "app password".
  if (best === 0 && e.searchWords.some((s) => s.toLowerCase().startsWith(word))) best = 2;
  return best;
}

export function searchGuides(query: string, entries: SearchEntry[], limit = 8): SearchEntry[] {
  const typed = words(query);
  if (typed.length === 0) return [];
  const partialLast = !/\s$/.test(query);
  const scored = entries.map((e) => {
    const fields = { title: words(e.title), extra: e.searchWords.flatMap(words), body: [...words(e.summary), ...words(e.category)] };
    let total = 0;
    for (const [i, w] of typed.entries()) {
      const s = wordScore(w, partialLast && i === typed.length - 1, e, fields);
      if (s === 0) return { e, total: 0 };
      total += s;
    }
    return { e, total };
  });
  return scored.filter((s) => s.total > 0).sort((a, b) => b.total - a.total || a.e.title.localeCompare(b.e.title)).slice(0, limit).map((s) => s.e);
}
