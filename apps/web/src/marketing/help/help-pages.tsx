import { Icon } from '@company-brain/design-system';

import { findGuide, helpLibrary, pictureUrl, searchEntries } from '@/help';
import type { Category, Guide, Picture } from '@/help/types';
import Link from '@/lib/nav';

import { CONTACT_EMAIL } from '../content';
import { HelpSearch } from './help-search';
import { RichText } from './rich-text';

const LINK = 'text-primary underline underline-offset-2 hover:no-underline';

function readableDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The help centre's front page: search, the nine areas, guides chosen by hand, and how to reach us. */
export function HelpHome() {
  const { categories, guides, popular } = helpLibrary();
  const counts = new Map(categories.map((c) => [c.id, guides.filter((g) => g.category === c.id).length]));
  const chosen = popular.map((slug) => findGuide(slug)).filter((g): g is Guide => !!g);

  return (
    <>
      <section className="relative overflow-hidden border-b border-border">
        <div aria-hidden="true" className="site-glow absolute inset-0 opacity-50" />
        <div className="relative mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 md:py-24">
          <p className="site-label text-primary">Help centre</p>
          <h1 className="site-heading max-w-3xl">How can we help?</h1>
          <p className="max-w-2xl text-section leading-relaxed text-body">Step-by-step guides to every part of Company Brain, written for people using it for the first time.</p>
          <HelpSearch entries={searchEntries()} />
        </div>
      </section>

      <section aria-labelledby="help-areas" className="border-b border-border">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-20">
          <h2 id="help-areas" className="site-subheading mb-8">Browse by area</h2>
          <ul className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((c) => (
              <li key={c.id} className="bg-background">
                <Link href={`/help/${c.id}`} className="flex h-full gap-4 p-6 hover:bg-card focus-visible:bg-card focus-visible:outline-none">
                  <Icon name={c.icon} size={24} className="mt-0.5 text-primary" />
                  <span className="flex flex-col gap-1">
                    <span className="font-medium text-foreground">{c.title}</span>
                    <span className="text-sm leading-relaxed text-body">{c.summary}</span>
                    <span className="site-label mt-1 text-muted-foreground">{guideCount(counts.get(c.id) ?? 0)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section aria-labelledby="help-popular" className="border-b border-border">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 md:py-20 lg:grid-cols-[1fr_22rem]">
          <div>
            <h2 id="help-popular" className="site-subheading mb-6">Popular guides</h2>
            <GuideList guides={chosen} />
          </div>
          <ContactCard />
        </div>
      </section>
    </>
  );
}

function guideCount(n: number): string {
  return n === 0 ? 'Guides coming soon' : n === 1 ? '1 guide' : `${n} guides`;
}

function GuideList({ guides }: { guides: Guide[] }) {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {guides.map((g) => (
        <li key={g.slug}>
          <Link href={`/help/${g.slug}`} className="flex items-start justify-between gap-4 p-5 hover:bg-card focus-visible:bg-card focus-visible:outline-none">
            <span className="flex flex-col gap-1">
              <span className="font-medium text-foreground">{g.title}</span>
              <span className="text-sm leading-relaxed text-body">{g.summary}</span>
            </span>
            <Icon name="arrow_forward" size={20} className="mt-0.5 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** How to reach a person. One card on the front page; one line at the foot of each guide. */
function ContactCard() {
  return (
    <aside aria-labelledby="help-contact" className="h-fit rounded-lg border border-border bg-card p-6">
      <Icon name="mail" size={24} className="text-primary" />
      <h2 id="help-contact" className="mt-3 text-lg font-medium text-foreground">Still stuck?</h2>
      <p className="mt-2 text-sm leading-relaxed text-body">
        Write to us at{' '}
        <a href={`mailto:${CONTACT_EMAIL}`} className={LINK}>
          {CONTACT_EMAIL}
        </a>
        . Tell us what you were trying to do and what you saw. To suggest a feature, write to the same address.
      </p>
    </aside>
  );
}

function Breadcrumbs({ category }: { category?: Category }) {
  return (
    <nav aria-label="Breadcrumb" className="site-label text-muted-foreground">
      <ol className="flex flex-wrap items-center gap-2">
        <li>
          <Link href="/help" className="hover:text-foreground">
            Help centre
          </Link>
        </li>
        {category && (
          <>
            <li aria-hidden="true">/</li>
            <li>
              <Link href={`/help/${category.id}`} className="hover:text-foreground">
                {category.title}
              </Link>
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}

/** One area of the help centre and its guides. */
export function HelpCategoryPage({ category, guides }: { category: Category; guides: Guide[] }) {
  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 md:py-20">
      <Breadcrumbs />
      <div className="mt-6 flex items-center gap-4">
        <Icon name={category.icon} size={32} className="text-primary" />
        <h1 className="site-subheading">{category.title}</h1>
      </div>
      <p className="mt-4 max-w-2xl text-body">{category.summary}</p>
      <div className="mt-10">
        {guides.length > 0 ? (
          <GuideList guides={guides} />
        ) : (
          <p className="rounded-lg border border-border bg-card p-6 text-sm text-body">
            Guides for this area are on the way. Until then, write to{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className={LINK}>
              {CONTACT_EMAIL}
            </a>{' '}
            and we’ll help.
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * A guide. Steps make sense without their pictures, which only show where to look. A picture opens larger as the
 * image itself, so it needs no script. `available` lists the pictures that exist on disk; a missing one is left out
 * here and fails the content check instead.
 */
export function GuidePage({ guide, category, available }: { guide: Guide; category: Category; available: string[] }) {
  const related = guide.related.map((s) => findGuide(s)).filter((g): g is Guide => !!g);
  return (
    <article className="mx-auto max-w-[44rem] px-4 py-14 sm:px-6 md:py-20">
      <Breadcrumbs category={category} />
      <h1 className="site-subheading mt-6">{guide.title}</h1>
      <p className="mt-4 text-lg leading-relaxed text-body">{guide.summary}</p>

      <section aria-labelledby="g-before" className="mt-10 rounded-lg border border-border bg-card p-6">
        <h2 id="g-before" className="text-lg font-medium text-foreground">Before you start</h2>
        <dl className="mt-4 grid gap-3 text-[0.9375rem] leading-7 text-body sm:grid-cols-[9rem_1fr]">
          <dt className="font-medium text-foreground">Who can do this</dt>
          <dd>
            <RichText text={guide.who} />
          </dd>
          <dt className="font-medium text-foreground">Guests</dt>
          <dd>
            <RichText text={guide.guests} />
          </dd>
          <dt className="font-medium text-foreground">You’ll need</dt>
          <dd>
            <ul className="list-disc space-y-1 pl-5">
              {guide.needs.map((n) => (
                <li key={n}>
                  <RichText text={n} />
                </li>
              ))}
            </ul>
          </dd>
        </dl>
      </section>

      <section aria-labelledby="g-steps" className="mt-12">
        <h2 id="g-steps" className="text-2xl font-semibold tracking-tight text-foreground">Steps</h2>
        <ol className="mt-6 space-y-8">
          {guide.steps.map((s, i) => (
            <li key={s.text} className="grid grid-cols-[2rem_1fr] gap-4">
              <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full border border-primary text-sm font-semibold text-primary">
                {i + 1}
              </span>
              <div className="min-w-0 space-y-4">
                <p className="text-[1.0625rem] leading-8 text-body">
                  <span className="sr-only">Step {i + 1}: </span>
                  <RichText text={s.text} />
                </p>
                {s.picture && available.includes(s.picture.id) && <StepPicture picture={s.picture} />}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {guide.sections?.map((sec, i) => (
        <section key={sec.title} aria-labelledby={`g-sec-${i}`} className="mt-14">
          <h2 id={`g-sec-${i}`} className="text-2xl font-semibold tracking-tight text-foreground">{sec.title}</h2>
          {sec.paragraphs?.map((p) => (
            <p key={p} className="mt-4 text-[1.0625rem] leading-8 text-body">
              <RichText text={p} />
            </p>
          ))}
          {sec.list && (
            <ul className="mt-4 list-disc space-y-3 pl-5 text-[1.0625rem] leading-8 text-body">
              {sec.list.map((l) => (
                <li key={l}>
                  <RichText text={l} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      {guide.notes && guide.notes.length > 0 && (
        <section aria-labelledby="g-notes" className="mt-14 rounded-lg border-l-2 border-primary bg-card px-6 py-5">
          <h2 id="g-notes" className="text-lg font-medium text-foreground">Good to know</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-[0.9375rem] leading-7 text-body">
            {guide.notes.map((n) => (
              <li key={n}>
                <RichText text={n} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="g-problems" className="mt-14">
        <h2 id="g-problems" className="text-2xl font-semibold tracking-tight text-foreground">If something goes wrong</h2>
        <dl className="mt-6 divide-y divide-border rounded-lg border border-border">
          {guide.problems.map((p) => (
            <div key={p.problem} className="p-5">
              <dt className="font-medium text-foreground">
                <RichText text={p.problem} />
              </dt>
              <dd className="mt-2 text-[0.9375rem] leading-7 text-body">
                <RichText text={p.fix} />
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {related.length > 0 && (
        <section aria-labelledby="g-related" className="mt-14">
          <h2 id="g-related" className="text-lg font-medium text-foreground">Related guides</h2>
          <div className="mt-4">
            <GuideList guides={related} />
          </div>
        </section>
      )}

      <footer className="mt-14 flex flex-col gap-2 border-t border-border pt-6 text-sm text-muted-foreground">
        <p>
          Last checked in the product on <time dateTime={guide.lastChecked}>{readableDate(guide.lastChecked)}</time>.
        </p>
        <p>
          Something here doesn’t match what you see? Write to{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className={LINK}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </footer>
    </article>
  );
}

function StepPicture({ picture }: { picture: Picture }) {
  const src = pictureUrl(picture.id);
  return (
    <figure className="overflow-hidden rounded-lg border border-border bg-card">
      <a href={src} className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        {/* eslint-disable-next-line @next/next/no-img-element -- fixed screenshots from the repo; no image service is wanted */}
        <img src={src} alt={picture.alt} loading="lazy" className="h-auto w-full" />
        <span className="sr-only"> (opens the picture larger)</span>
      </a>
      <figcaption className="flex items-center gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground">
        <Icon name="open_in_full" size={14} />
        Select the picture to see it larger.
      </figcaption>
    </figure>
  );
}
