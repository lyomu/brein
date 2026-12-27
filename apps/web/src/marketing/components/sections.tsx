import Link from 'next/link';

import { Button, cn, Icon } from '@company-brain/design-system';

import { abilities, closing, deployment, faq, modules, plans, security, SIGN_UP_PATH, statement, steps, stories, workerLog } from '../content';
import { Picture } from './visuals';

type SectionProps = {
  id?: string;
  title: string;
  /** The heading's second line, in a quieter colour. */
  accent?: string;
  text?: string;
  children: React.ReactNode;
};

/** A titled band of the page: a large heading, a line of text beside it, and the content below. */
export function Section({ id, title, accent, text, children }: SectionProps) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className="scroll-mt-14 border-b border-border">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 md:py-28">
        <div className="mb-12 grid items-end gap-6 md:mb-16 lg:grid-cols-[1.6fr_1fr]">
          <h2 id={id ? `${id}-title` : undefined} className="site-heading">
            {title}
            {accent && <span className="block text-muted-foreground">{accent}</span>}
          </h2>
          {text && <p className="max-w-md text-section leading-relaxed text-body">{text}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

/** Cells that share hairlines: the grid's own background shows through the gaps. */
export function Cells({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('grid gap-px overflow-hidden rounded-xl border border-border bg-border', className)}>{children}</div>;
}

export function FeatureCard({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <div className="flex flex-col gap-3 bg-background p-6 md:p-8">
      <Icon name={icon} size={26} className="text-primary" />
      <h3 className="text-section font-semibold text-foreground">{title}</h3>
      <p className="text-sm leading-relaxed text-body">{text}</p>
    </div>
  );
}

export function AbilitiesSection() {
  return (
    <Section id="abilities" title="It knows the work," accent="not just the words" text="The brain reads the same pages, tasks and messages your team does, so it can answer, draft and act in context.">
      <Cells className="md:grid-cols-2 lg:grid-cols-3">
        {abilities.map((a) => (
          <div key={a.label} className="site-cell-light flex flex-col justify-between gap-10 bg-background p-6 md:p-8">
            <div className="flex flex-col gap-2">
              <h3 className="text-section font-semibold text-foreground">{a.label}</h3>
              <p className="text-sm leading-relaxed text-body">{a.text}</p>
            </div>
            <Picture of={a.visual} />
          </div>
        ))}
      </Cells>
    </Section>
  );
}

function Glow({ title, accent, text }: { title: string; accent?: string; text: string }) {
  return (
    <section className="relative overflow-hidden border-b border-border">
      <div aria-hidden="true" className="site-glow absolute inset-0" />
      <div className="relative mx-auto flex max-w-6xl flex-col items-center gap-6 px-4 py-28 text-center sm:px-6 md:py-40">
        <h2 className="site-display">
          {title}
          {accent && <span className="block">{accent}</span>}
        </h2>
        <p className="max-w-xl text-section text-body">{text}</p>
        <Button asChild size="lg">
          <Link href={SIGN_UP_PATH}>Create your workspace</Link>
        </Button>
      </div>
    </section>
  );
}

export function StatementSection() {
  return <Glow {...statement} />;
}

export function ClosingSection() {
  return <Glow {...closing} />;
}

export function StoriesSection() {
  return (
    <section aria-label="What one shared model makes possible" className="border-b border-border">
      <div className="mx-auto flex max-w-6xl flex-col gap-20 px-4 py-20 sm:px-6 md:gap-28 md:py-28">
        {stories.map((s, i) => (
          <div key={s.title} className="grid items-center gap-8 md:grid-cols-2 md:gap-16">
            <div className={cn('flex flex-col gap-4', i % 2 === 1 && 'md:order-2')}>
              <h2 className="site-subheading">{s.title}</h2>
              <p className="max-w-md text-section leading-relaxed text-body">{s.text}</p>
            </div>
            <div className="site-lit flex min-h-80 items-center rounded-xl p-5 sm:p-10">
              <Picture of={s.visual} />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

const states = {
  done: { icon: 'check_circle', tone: 'text-success', label: 'Done' },
  waiting: { icon: 'pending', tone: 'text-warning', label: 'Waiting for approval' },
  declined: { icon: 'cancel', tone: 'text-destructive', label: 'Declined' },
};

export function WorkersSection() {
  return (
    <Section id="workers" title="AI workers," accent="on a short lead" text="They get on with the work and stop to ask when it matters. Every change they propose waits for a person’s yes.">
      <ul className="divide-y divide-border rounded-xl border border-border bg-card">
        {workerLog.map((w) => (
          <li key={w.what} className="flex items-start gap-4 px-5 py-4 md:items-center md:px-8 md:py-5">
            <Icon name={states[w.state].icon} size={22} className={states[w.state].tone} label={states[w.state].label} />
            <div className="flex min-w-0 flex-1 flex-col gap-1 md:flex-row md:items-center md:justify-between md:gap-6">
              <span className="text-foreground">{w.what}</span>
              <span className="site-label shrink-0 text-muted-foreground">
                {w.who}, {w.at}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-muted-foreground">Example runs, not a real workspace.</p>
    </Section>
  );
}

export function ProductSection() {
  return (
    <Section id="product" title="One product," accent="for every team" text="Each part is good on its own. Together they know about each other, which separate tools can’t.">
      <Cells className="sm:grid-cols-2 lg:grid-cols-3">
        {modules.map((m) => (
          <Link
            key={m.slug}
            href={`/product/${m.slug}`}
            className="flex flex-col gap-3 bg-background p-6 outline-none transition-colors hover:bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:p-8"
          >
            <span className="flex items-center justify-between">
              <Icon name={m.icon} size={26} className="text-primary" />
              <Icon name="arrow_forward" size={18} className="text-muted-foreground" />
            </span>
            <span className="text-section font-semibold text-foreground">{m.name}</span>
            <span className="text-sm leading-relaxed text-body">{m.summary}</span>
          </Link>
        ))}
      </Cells>
    </Section>
  );
}

export function StepsSection() {
  return (
    <Section id="steps" title="From sign-up" accent="to first answer">
      <Cells className="md:grid-cols-2 lg:grid-cols-4">
        {steps.map((s, i) => (
          <div key={s.title} className="flex flex-col gap-3 bg-background p-6">
            <span className="site-label text-primary">Step {i + 1}</span>
            <h3 className="text-section font-semibold text-foreground">{s.title}</h3>
            <p className="text-sm leading-relaxed text-body">{s.text}</p>
          </div>
        ))}
      </Cells>
    </Section>
  );
}

function Ticks({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((f) => (
        <li key={f} className="flex items-start gap-2 text-sm text-body">
          <Icon name="check" size={18} className="text-success" />
          {f}
        </li>
      ))}
    </ul>
  );
}

export function PricingSection() {
  return (
    <Section id="pricing" title="Simple pricing," accent="per person" text="Start with a free trial and choose a plan when you’re ready.">
      <Cells className="lg:grid-cols-3">
        {plans.map((p) => (
          <div key={p.key} className={cn('flex flex-col gap-6 bg-background p-6 md:p-8', p.featured && 'site-cell-light')}>
            <div className="flex flex-col gap-2">
              <h3 className="text-section font-semibold text-foreground">{p.name}</h3>
              <p className="text-sm text-body">{p.summary}</p>
            </div>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span className="site-subheading">{p.price}</span>
              <span className="text-sm text-muted-foreground">{p.per}</span>
            </p>
            <Ticks items={p.features} />
            <Button asChild size="lg" variant={p.featured ? 'primary' : 'secondary'} className="mt-auto">
              <a href={p.cta.href}>{p.cta.label}</a>
            </Button>
          </div>
        ))}
      </Cells>
    </Section>
  );
}

export function DeploymentSection() {
  return (
    <Section id="deployment" title={deployment.title} accent={deployment.accent} text={deployment.text}>
      <Cells className="md:grid-cols-2">
        {deployment.options.map((o) => (
          <div key={o.name} className="flex flex-col gap-5 bg-background p-6 md:p-8">
            <Icon name={o.icon} size={26} className="text-primary" />
            <h3 className="text-section font-semibold text-foreground">{o.name}</h3>
            <Ticks items={o.points} />
          </div>
        ))}
      </Cells>
    </Section>
  );
}

export function SecurityGrid({ limit }: { limit?: number }) {
  return (
    <Cells className="sm:grid-cols-2 lg:grid-cols-3">
      {security.points.slice(0, limit).map((p) => (
        <FeatureCard key={p.title} {...p} />
      ))}
    </Cells>
  );
}

function More({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <p className="mt-8">
      <Link href={href} className="inline-flex items-center gap-1.5 text-primary hover:underline">
        {children} <Icon name="arrow_forward" size={18} />
      </Link>
    </p>
  );
}

export function SecuritySection() {
  return (
    <Section id="security" title={security.title} accent={security.accent} text={security.text}>
      <SecurityGrid limit={3} />
      <More href="/security">More on security</More>
    </Section>
  );
}

export function FaqList({ limit }: { limit?: number }) {
  return (
    <div className="divide-y divide-border border-y border-border">
      {faq.slice(0, limit).map((f) => (
        <details key={f.q} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-md py-6 text-section font-medium text-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            {f.q}
            <Icon name="expand_more" size={22} className="text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <p className="max-w-3xl pb-6 leading-relaxed text-body">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

export function FaqSection() {
  return (
    <Section id="faq" title="Good questions," accent="straight answers">
      <FaqList limit={6} />
      <More href="/faq">All questions</More>
    </Section>
  );
}
