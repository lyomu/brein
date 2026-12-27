import Link from 'next/link';

import { Button, cn, Icon } from '@company-brain/design-system';

import { closing, deployment, faq, modules, plans, problem, proofPoints, security, SIGN_UP_PATH, steps } from '../content';

/** A titled band of the page. `muted` alternates the background so long pages keep their rhythm. */
export function Section({
  id,
  title,
  text,
  muted,
  children,
}: {
  id?: string;
  title: string;
  text?: string;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className={cn('scroll-mt-16 border-b border-border', muted && 'bg-card')}>
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-20">
        <div className="mb-10 max-w-2xl">
          <h2 id={id ? `${id}-title` : undefined} className="site-heading text-foreground">
            {title}
          </h2>
          {text && <p className="mt-3 text-section leading-relaxed text-body">{text}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

export function FeatureCard({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-5">
      <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-md bg-primary-subtle text-primary-subtle-foreground">
        <Icon name={icon} size={20} />
      </span>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="text-sm text-body">{text}</p>
    </div>
  );
}

export function ProofStrip() {
  return (
    <div className="border-b border-border">
      <ul className="mx-auto grid max-w-6xl gap-4 px-4 py-6 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
        {proofPoints.map((p) => (
          <li key={p.text} className="flex items-center gap-2.5 text-sm text-body">
            <Icon name={p.icon} size={18} className="text-primary" />
            {p.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ProblemSection() {
  return (
    <Section id="problem" title={problem.title} text={problem.text}>
      <div className="grid gap-4 md:grid-cols-3">
        {problem.points.map((p) => (
          <FeatureCard key={p.title} {...p} />
        ))}
      </div>
    </Section>
  );
}

export function ProductSection() {
  return (
    <Section id="product" muted title="One product, one model, every team." text="Each part is good on its own. Together they know about each other, which is what no stack of separate tools can do.">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {modules.map((m) => (
          <li key={m.slug}>
            <Link
              href={`/product/${m.slug}`}
              className="group flex h-full flex-col gap-2 rounded-lg border border-border bg-background p-5 outline-none transition-shadow hover:shadow-card-hover focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-md bg-primary-subtle text-primary-subtle-foreground">
                <Icon name={m.icon} size={20} />
              </span>
              <span className="text-sm font-semibold text-foreground">{m.name}</span>
              <span className="text-sm text-body">{m.summary}</span>
              <span className="mt-auto inline-flex items-center gap-1 pt-2 text-sm text-primary">
                Learn more <Icon name="arrow_forward" size={16} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function StepsSection({ muted }: { muted?: boolean }) {
  return (
    <Section id="steps" muted={muted} title="Up and running this afternoon.">
      <ol className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-col gap-2">
            <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-full border border-border bg-card text-sm font-semibold text-primary">
              {i + 1}
            </span>
            <h3 className="text-sm font-semibold text-foreground">{s.title}</h3>
            <p className="text-sm text-body">{s.text}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

export function PricingSection() {
  return (
    <Section id="pricing" muted title="Simple pricing, per person." text="Every plan has the whole product. Start with a free trial and choose when you’re ready.">
      <div className="grid gap-4 lg:grid-cols-3">
        {plans.map((p) => (
          <div
            key={p.key}
            className={cn('flex flex-col gap-4 rounded-lg border bg-background p-6', p.featured ? 'border-primary shadow-card' : 'border-border')}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-section font-semibold text-foreground">{p.name}</h3>
              {p.featured && <span className="rounded-full bg-primary-subtle px-2 py-0.5 text-xs text-primary-subtle-foreground">Recommended</span>}
            </div>
            <p>
              <span className="text-title font-semibold text-foreground">{p.price}</span>{' '}
              <span className="text-sm text-muted-foreground">{p.per}</span>
            </p>
            <p className="text-sm text-body">{p.summary}</p>
            <ul className="flex flex-col gap-2">
              {p.features.map((f) => (
                <li key={f} className="flex items-start gap-2 text-sm text-body">
                  <Icon name="check" size={18} className="text-success" />
                  {f}
                </li>
              ))}
            </ul>
            <Button asChild variant={p.featured ? 'primary' : 'secondary'} className="mt-auto">
              <a href={p.cta.href}>{p.cta.label}</a>
            </Button>
          </div>
        ))}
      </div>
    </Section>
  );
}

export function DeploymentSection() {
  return (
    <Section id="deployment" title={deployment.title} text={deployment.text}>
      <div className="grid gap-4 md:grid-cols-2">
        {deployment.options.map((o) => (
          <div key={o.name} className="flex flex-col gap-4 rounded-lg border border-border bg-card p-6">
            <h3 className="flex items-center gap-2 text-section font-semibold text-foreground">
              <Icon name={o.icon} size={22} className="text-primary" /> {o.name}
            </h3>
            <ul className="flex flex-col gap-2">
              {o.points.map((pt) => (
                <li key={pt} className="flex items-start gap-2 text-sm text-body">
                  <Icon name="check" size={18} className="text-success" />
                  {pt}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}

export function SecuritySection({ limit }: { limit?: number }) {
  const shown = limit ? security.points.slice(0, limit) : security.points;
  return (
    <Section id="security" muted title={security.title} text={security.text}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((p) => (
          <FeatureCard key={p.title} {...p} />
        ))}
      </div>
      {limit && (
        <p className="mt-8">
          <Link href="/security" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
            More on security <Icon name="arrow_forward" size={16} />
          </Link>
        </p>
      )}
    </Section>
  );
}

export function FaqList({ limit }: { limit?: number }) {
  const shown = limit ? faq.slice(0, limit) : faq;
  return (
    <div className="flex max-w-3xl flex-col divide-y divide-border border-y border-border">
      {shown.map((f) => (
        <details key={f.q} className="group py-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-md text-sm font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            {f.q}
            <Icon name="expand_more" size={20} className="text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <p className="mt-3 text-sm text-body">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

export function FaqSection() {
  return (
    <Section id="faq" title="Questions people ask.">
      <FaqList limit={5} />
      <p className="mt-6">
        <Link href="/faq" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
          All questions <Icon name="arrow_forward" size={16} />
        </Link>
      </p>
    </Section>
  );
}

export function ClosingSection({ title = closing.title, text = closing.text }: { title?: string; text?: string }) {
  return (
    <section className="site-closing border-b border-border">
      <div className="mx-auto flex max-w-6xl flex-col items-start gap-5 px-4 py-16 sm:px-6 md:items-center md:py-20 md:text-center">
        <h2 className="site-heading text-foreground">{title}</h2>
        <p className="max-w-xl text-section text-body">{text}</p>
        <Button asChild size="lg">
          <Link href={SIGN_UP_PATH}>Create your workspace</Link>
        </Button>
      </div>
    </section>
  );
}
