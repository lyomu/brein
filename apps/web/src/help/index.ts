import { categories as enCategories } from './en/categories';
import { connectAMailbox } from './en/connect-a-mailbox';
import pictureSpecs from './pictures.json';
import type { SearchEntry } from './search';
import type { Category, Guide, PictureSpec } from './types';

/** Languages with guides. Another language is a folder beside `en/` with the same slugs, added here. */
export const LANGUAGES = ['en'] as const;
export type Language = (typeof LANGUAGES)[number];

const LIBRARY: Record<Language, { categories: Category[]; guides: Guide[]; popular: string[] }> = {
  en: {
    categories: enCategories,
    guides: [connectAMailbox],
    // Chosen by hand. Grows to six as the first guides are written.
    popular: ['connect-a-mailbox'],
  },
};

export const pictures = pictureSpecs as Record<string, PictureSpec>;

export function helpLibrary(lang: Language = 'en') {
  return LIBRARY[lang];
}

export function findGuide(slug: string, lang: Language = 'en'): Guide | undefined {
  return LIBRARY[lang].guides.find((g) => g.slug === slug);
}

export function findCategory(slug: string, lang: Language = 'en'): Category | undefined {
  return LIBRARY[lang].categories.find((c) => c.id === slug);
}

export function guidesIn(category: string, lang: Language = 'en'): Guide[] {
  return LIBRARY[lang].guides.filter((g) => g.category === category);
}

/** What the search box needs, small enough to send to the browser. */
export function searchEntries(lang: Language = 'en'): SearchEntry[] {
  const { guides, categories } = LIBRARY[lang];
  return guides.map((g) => ({
    slug: g.slug,
    title: g.title,
    summary: g.summary,
    category: categories.find((c) => c.id === g.category)?.title ?? '',
    searchWords: g.searchWords,
  }));
}

/** The served address of a guide's picture. */
export function pictureUrl(id: string, lang: Language = 'en'): string {
  return `/help/${lang}/${id}.png`;
}

/** Every slug under /help, categories and guides together. They share one address space, so they must not clash. */
export function helpSlugs(lang: Language = 'en'): string[] {
  return [...LIBRARY[lang].categories.map((c) => c.id), ...LIBRARY[lang].guides.map((g) => g.slug)];
}
