import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/*
 * Teach tailwind-merge about the custom shadow tokens, so `shadow-card` and
 * `shadow-card-hover` override each other instead of both surviving, and about our own text sizes,
 * which it would otherwise take for colours.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['3xs', '2xs', 'section', 'title', 'h1', 'h2', 'h3', 'h4', 'page-title'] }],
      shadow: [{ shadow: ['card', 'card-hover', 'overlay'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
