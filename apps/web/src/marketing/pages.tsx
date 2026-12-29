import Link from '@/lib/nav';

import { cn, Icon } from '@company-brain/design-system';

import { Hero } from './components/hero';
import {
  AbilitiesSection,
  AsksSection,
  Cells,
  ClosingSection,
  DeploymentSection,
  FactsSection,
  FaqList,
  FaqSection,
  FeatureCard,
  PricingSection,
  ProductSection,
  ReachSection,
  RolesSection,
  Section,
  SecuritySection,
  StatementSection,
  StepsSection,
  StoriesSection,
  TrustSection,
  WorkersSection,
} from './components/sections';
import { PageHero, PageHeroBody } from './components/site-shell';
import { MockPanel } from './components/visuals';
import { CONTACT_EMAIL, faq, type FaqGroup, type Mock, modules, security, type Module } from './content';
import { approvalFlow, askFlow, linkedTask, moduleDetail, securityTopics, type Story } from './pages-content';

/** The landing page, at the bare domain's `/`. Copy lives in ./content.ts. */
export function LandingPage() {
  return (
    <>
      <Hero />
      <AbilitiesSection />
      <AsksSection />
      <StoriesSection />
      <RolesSection />
      <ReachSection />
      <WorkersSection />
      <StatementSection />
      <ProductSection />
      <TrustSection />
      <FactsSection />
      <SecuritySection />
      <DeploymentSection />
      <PricingSection />
      <FaqSection />
      <ClosingSection />
    </>
  );
}

/** Text on one side, a lit picture on the other, swapping sides down the page. */
function Walkthrough({ label, stories }: { label: string; stories: Story[] }) {
  return (
    <section aria-label={label} className="border-b border-border">
      <div className="mx-auto flex max-w-6xl flex-col gap-20 px-4 py-20 sm:px-6 md:gap-28 md:py-28">
        {stories.map((s, i) => (
          <div key={s.title} className="site-reveal grid items-center gap-8 md:grid-cols-2 md:gap-16">
            <div className={cn('flex flex-col gap-4', i % 2 === 1 && 'md:order-2')}>
              <p className="site-label text-primary">{String(i + 1).padStart(2, '0')}</p>
              <h2 className="site-subheading">{s.title}</h2>
              <p className="max-w-md text-section leading-relaxed text-body">{s.text}</p>
            </div>
            <Lit mock={s.mock} />
          </div>
        ))}
      </div>
    </section>
  );
}

function Lit({ mock, className }: { mock: Mock; className?: string }) {
  return (
    <div className={cn('site-lit flex min-h-80 items-center rounded-xl p-5 sm:p-10', className)}>
      <MockPanel mock={mock} />
    </div>
  );
}

/** Numbered steps joined by a line: what happens, in order. */
function Flow({ steps }: { steps: { icon: string; title: string; text: string }[] }) {
  return (
    <ol className={cn('site-stagger grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2', steps.length > 4 ? 'lg:grid-cols-3' : 'lg:grid-cols-4')}>
      {steps.map((s, i) => (
        <li key={s.title} className="flex flex-col gap-3 bg-background p-6">
          <span className="flex items-center justify-between">
            <Icon name={s.icon} size={24} className="text-primary" />
            <span className="site-label text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
          </span>
          <h3 className="text-section font-semibold text-foreground">{s.title}</h3>
          <p className="text-sm leading-relaxed text-body">{s.text}</p>
        </li>
      ))}
    </ol>
  );
}

export function ModulePage({ module: m }: { module: Module }) {
  const detail = moduleDetail[m.slug];
  const others = modules.filter((o) => o.slug !== m.slug);
  return (
    <>
      <section className="relative overflow-hidden border-b border-border">
        <div aria-hidden="true" className="site-glow absolute inset-0 opacity-60" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-20 sm:px-6 md:py-28 lg:grid-cols-[1.1fr_1fr]">
          <PageHeroBody eyebrow={m.name} title={m.headline} text={m.intro} />
          {detail && <Lit mock={detail.stories[0].mock} className="site-answer min-h-0" />}
        </div>
      </section>
      <Section title="What it does" accent="out of the box">
        <Cells className="sm:grid-cols-2 lg:grid-cols-3">
          {[...m.features, ...(detail?.more ?? [])].map((f) => (
            <FeatureCard key={f.title} {...f} />
          ))}
        </Cells>
      </Section>
      {detail && <Walkthrough label={`${m.name}, step by step`} stories={detail.stories} />}
      <Section title="Better because" accent="it’s connected" text="The part a set of separate tools can’t do.">
        <ul className="site-stagger grid gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3">
          {m.connects.map((c) => (
            <li key={c} className="site-cell-light flex flex-col gap-4 bg-background p-6 md:p-8">
              <Icon name="link" size={24} className="text-primary" />
              <span className="text-section leading-snug text-foreground">{c}</span>
            </li>
          ))}
        </ul>
      </Section>
      {detail && (
        <Section title="Questions," accent="answered">
          <FaqList items={detail.faq} />
        </Section>
      )}
      <Section title="The rest" accent="of the product">
        <Cells className="sm:grid-cols-2 lg:grid-cols-5">
          {others.map((o) => (
            <Link
              key={o.slug}
              href={`/product/${o.slug}`}
              className="flex flex-col gap-3 bg-background p-6 outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <Icon name={o.icon} size={24} className="text-primary" />
              <span className="font-semibold text-foreground">{o.name}</span>
              <span className="text-sm text-body">{o.summary}</span>
            </Link>
          ))}
        </Cells>
      </Section>
      <ClosingSection />
    </>
  );
}

export function HowItWorksPage() {
  return (
    <>
      <PageHero
        eyebrow="How it works"
        title="One shared model under everything."
        text="Most companies run on a dozen tools that each keep their own copy of the truth. Company Brain keeps one: your pages, tasks, people, messages and records are all part of the same model, so each part can see the others and so can the brain."
      />
      <Section title="One task," accent="everything it touches" text="In separate tools, these links live in people’s heads. Here they are part of the record, so anyone, and the brain, can follow them.">
        <div className="site-reveal grid items-center gap-8 md:grid-cols-2 md:gap-16">
          <Lit mock={linkedTask} />
          <ul className="flex flex-col gap-5">
            {[
              ['menu_book', 'The page it came from', 'Why the work exists, one click away.'],
              ['badge', 'The person who owns it', 'With their team, their week and their leave.'],
              ['flag', 'The goal it serves', 'So progress rolls up without a spreadsheet.'],
              ['mic', 'The meeting where it was decided', 'With the transcript, if everyone agreed.'],
              ['handshake', 'The customer it’s for', 'With the mail and deals on their record.'],
            ].map(([icon, title, text]) => (
              <li key={title} className="flex gap-4">
                <Icon name={icon} size={22} className="text-primary" />
                <span>
                  <span className="block font-semibold text-foreground">{title}</span>
                  <span className="text-sm text-body">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Section>
      <Section title="What happens" accent="when you ask" text="Six steps, every time. The permission check comes before the model, not after.">
        <Flow steps={askFlow} />
      </Section>
      <Section title="What happens" accent="when an agent works" text="Agents read and draft. Changing anything needs a person.">
        <Flow steps={approvalFlow} />
      </Section>
      <Section title="Three layers," accent="one product">
        <Cells className="md:grid-cols-3">
          <FeatureCard icon="apps" title="Company operations" text="The tools people use every day: the wiki, projects, chat, mail, calendar, people and operations." />
          <FeatureCard icon="neurology" title="Company intelligence" text="The knowledge and context that tie it together: search, answers with sources, memory and briefings." />
          <FeatureCard icon="smart_toy" title="AI workforce" text="Agents and skills that do authorised work alongside people, with every change approved and recorded." />
        </Cells>
      </Section>
      <StepsSection />
      <ProductSection />
      <DeploymentSection />
      <ClosingSection />
    </>
  );
}

export function SecurityPage() {
  return (
    <>
      <PageHero eyebrow="Security" title={`${security.title} ${security.accent}`} text={security.text} cta={false} />
      <nav aria-label="On this page" className="border-b border-border">
        <ul className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 py-4 sm:px-6">
          {securityTopics.map((t, i) => (
            <li key={t.title} className="shrink-0">
              <a href={`#topic-${i}`} className="site-label inline-flex rounded-full border border-border px-3 py-1.5 text-body hover:text-foreground">
                {t.title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {securityTopics.map((t, i) => (
        <Section key={t.title} id={`topic-${i}`} title={t.title} text={t.text}>
          <Cells className={cn('sm:grid-cols-2', t.points.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4')}>
            {t.points.map((p) => (
              <FeatureCard key={p.title} {...p} />
            ))}
          </Cells>
        </Section>
      ))}
      <DeploymentSection />
      <Section title="Questions about security?">
        <p className="max-w-2xl text-sm text-body">
          Write to{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary hover:underline">
            {CONTACT_EMAIL}
          </a>
          . To report a workspace being used for spam, fraud or abuse, use the{' '}
          <Link href="/report-abuse" className="text-primary hover:underline">
            abuse report form
          </Link>
          .
        </p>
      </Section>
    </>
  );
}

const faqGroups: FaqGroup[] = ['The product', 'The AI', 'Security and data', 'Plans'];

export function FaqPage() {
  return (
    <>
      <PageHero eyebrow="FAQ" title="Questions people ask." text="If yours isn’t here, write to us and we’ll answer it." cta={false} />
      <section aria-label="The answers" className="border-b border-border">
        <div className="mx-auto grid max-w-6xl gap-12 px-4 py-20 sm:px-6 md:py-28 lg:grid-cols-[14rem_1fr]">
          <nav aria-label="Topics" className="lg:sticky lg:top-24 lg:self-start">
            <ul className="flex flex-wrap gap-2 lg:flex-col">
              {faqGroups.map((g, i) => (
                <li key={g}>
                  <a href={`#faq-${i}`} className="site-label inline-flex rounded-full border border-border px-3 py-1.5 text-body hover:text-foreground lg:border-0 lg:px-0">
                    {g}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex flex-col gap-16">
            {faqGroups.map((g, i) => (
              <div key={g} id={`faq-${i}`} className="scroll-mt-20">
                <h2 className="site-subheading mb-6">{g}</h2>
                <FaqList items={faq.filter((f) => f.group === g)} />
              </div>
            ))}
          </div>
        </div>
      </section>
      <ClosingSection />
    </>
  );
}

/**
 * The privacy policy's frame. The policy itself is a legal text the operator writes and approves; until then the page
 * says so plainly rather than inventing one.
 */
export function PrivacyPage() {
  return (
    <>
      <PageHero eyebrow="Privacy" title="Privacy policy" text="How Company Brain handles personal data: what we collect, why, how long we keep it, and your rights." cta={false} />
      <Section title="The policy">
        <div className="max-w-2xl rounded-lg border border-border bg-card p-6 text-sm text-body">
          <p>
            The full privacy policy is being finalised and will be published here. Until then, write to{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary hover:underline">
              {CONTACT_EMAIL}
            </a>{' '}
            with any question about your data, and see the{' '}
            <Link href="/terms" className="text-primary hover:underline">
              terms of service
            </Link>
            .
          </p>
        </div>
      </Section>
    </>
  );
}
