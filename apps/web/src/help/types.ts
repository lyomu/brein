/**
 * The help centre's content model. Guides are plain data kept with the code, one folder per language (`en/`), so
 * another language is a new folder with the same slugs. Text may carry two inline marks only: **bold** for the exact
 * words on a button or field, and [label](https://address) for a link.
 */

export type CategoryId =
  | 'getting-started'
  | 'work'
  | 'knowledge'
  | 'communication-and-mail'
  | 'calendar'
  | 'company-ai'
  | 'operations'
  | 'fix-a-problem'
  | 'administration';

export type Category = {
  id: CategoryId;
  title: string;
  summary: string;
  /** The Material Symbols name the app's menu uses for this area. */
  icon: string;
};

/** A picture taken by `infra/tools/help-screenshots.mjs`; its id names an entry in `pictures.json`. */
export type Picture = { id: string; alt: string };

export type Step = { text: string; picture?: Picture };

export type Section = { title: string; paragraphs?: string[]; list?: string[] };

export type Problem = { problem: string; fix: string };

export type Guide = {
  slug: string;
  title: string;
  /** One sentence for lists and search results. */
  summary: string;
  category: CategoryId;
  /** Everyday words people might type that aren't in the title, so search finds the guide. */
  searchWords: string[];
  /** Who can do it: role or plan. */
  who: string;
  /** Whether guests can, said plainly. */
  guests: string;
  /** What you'll need before you start. */
  needs: string[];
  steps: Step[];
  /** Longer explanations after the steps, such as app passwords. */
  sections?: Section[];
  notes?: string[];
  problems: Problem[];
  /** Slugs of other guides. */
  related: string[];
  /** Addresses inside a workspace that the guide sends people to, such as `/admin/mail`. Checked against the app. */
  appPaths: string[];
  /** The day someone last followed the guide in the product, YYYY-MM-DD. */
  lastChecked: string;
};

/** One shot in `pictures.json`: the workspace page to open and what to outline. */
export type PictureSpec = {
  /** Address inside the demo workspace, such as `/admin/mail`. */
  path: string;
  /** The step number drawn beside the outlined control. */
  step: number;
  /** CSS selector or Playwright text selector of the control to outline. */
  highlight: string;
  /** Selector of the part of the page to keep; the whole window when left out. */
  area?: string;
  /** Text typed into fields before the shot, keyed by selector. Demo values only. */
  fill?: Record<string, string>;
  /** Selector of a control to press before the shot. */
  press?: string;
};
