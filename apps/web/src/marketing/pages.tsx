import Link from 'next/link';

import { Icon } from '@company-brain/design-system';

import { Hero } from './components/hero';
import {
  AbilitiesSection,
  Cells,
  ClosingSection,
  DeploymentSection,
  FaqList,
  FaqSection,
  FeatureCard,
  PricingSection,
  ProductSection,
  Section,
  SecurityGrid,
  SecuritySection,
  StatementSection,
  StepsSection,
  StoriesSection,
  WorkersSection,
} from './components/sections';
import { PageHero } from './components/site-shell';
import { CONTACT_EMAIL, modules, security, type Module } from './content';

/** The landing page, at the bare domain's `/`. Copy lives in ./content.ts. */
export function LandingPage() {
  return (
    <>
      <Hero />
      <AbilitiesSection />
      <StoriesSection />
      <WorkersSection />
      <StatementSection />
      <ProductSection />
      <SecuritySection />
      <DeploymentSection />
      <PricingSection />
      <FaqSection />
      <ClosingSection />
    </>
  );
}

export function ModulePage({ module: m }: { module: Module }) {
  const others = modules.filter((o) => o.slug !== m.slug);
  return (
    <>
      <PageHero eyebrow={m.name} title={m.headline} text={m.intro} />
      <Section title="What it does">
        <Cells className="sm:grid-cols-2">
          {m.features.map((f) => (
            <FeatureCard key={f.title} {...f} />
          ))}
        </Cells>
      </Section>
      <Section title="Better because it’s connected">
        <ul className="grid gap-4 md:grid-cols-3">
          {m.connects.map((c) => (
            <li key={c} className="flex items-start gap-3 rounded-lg border border-border bg-background p-5 text-sm text-body">
              <Icon name="link" size={20} className="text-primary" />
              {c}
            </li>
          ))}
        </ul>
      </Section>
      <Section title="The rest of the product">
        <ul className="flex flex-wrap gap-2">
          {others.map((o) => (
            <li key={o.slug}>
              <Link href={`/product/${o.slug}`} className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-muted">
                <Icon name={o.icon} size={18} className="text-primary" /> {o.name}
              </Link>
            </li>
          ))}
        </ul>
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
      <StepsSection />
      <Section title="Three layers, one product">
        <Cells className="md:grid-cols-3">
          <FeatureCard icon="apps" title="Company operations" text="The tools people use every day: the wiki, projects, chat, mail, calendar, people and operations." />
          <FeatureCard icon="neurology" title="Company intelligence" text="The knowledge and context that tie it together: search, answers with sources, summaries and memory." />
          <FeatureCard icon="smart_toy" title="AI workforce" text="Agents that do authorised work alongside people, with every change approved and recorded." />
        </Cells>
      </Section>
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
      <Section title="How we protect it">
        <SecurityGrid />
      </Section>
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

export function FaqPage() {
  return (
    <>
      <PageHero eyebrow="FAQ" title="Questions people ask." text="If yours isn’t here, write to us and we’ll answer it." cta={false} />
      <Section title="The answers">
        <FaqList />
      </Section>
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
