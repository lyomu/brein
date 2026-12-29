import Link from '@/lib/nav';

import { Badge, Button, Icon } from '@company-brain/design-system';

import { hero, modules, SIGN_UP_PATH } from '../content';

/** The top of the landing page: the promise, the way in, and every part of the product feeding one answer. */
export function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-border">
      <div aria-hidden="true" className="site-glow absolute inset-0" />
      <div className="site-intro relative mx-auto flex max-w-6xl flex-col items-center px-4 pt-20 pb-16 text-center sm:px-6 md:pt-28 md:pb-24">
        <h1 className="site-display">
          {hero.title} <span className="block">{hero.titleAccent}</span>
        </h1>
        <p className="mt-6 max-w-2xl text-section leading-relaxed text-body">{hero.text}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg">
            <Link href={SIGN_UP_PATH}>Create your workspace</Link>
          </Button>
          <Button asChild size="lg" variant="secondary">
            <Link href="/how-it-works">See how it works</Link>
          </Button>
        </div>
        <Converge />
      </div>
    </section>
  );
}

/** Six parts of the product, wired into one answer. */
function Converge() {
  const at = (i: number) => ((i + 0.5) / modules.length) * 1000;
  return (
    <figure aria-label="Example: the brain answers a question from your workspace, with its sources" className="mt-14 w-full md:mt-20">
      <ul className="flex flex-wrap justify-center gap-2 md:grid md:grid-cols-6 md:gap-0">
        {modules.map((m) => (
          <li key={m.slug} className="flex justify-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-body">
              <Icon name={m.icon} size={16} className="text-primary" />
              {m.short}
            </span>
          </li>
        ))}
      </ul>
      <svg aria-hidden="true" viewBox="0 0 1000 100" preserveAspectRatio="none" className="hidden h-24 w-full md:block">
        {modules.map((m, i) => {
          const d = `M ${at(i)} 0 C ${at(i)} 60, 500 40, 500 100`;
          return (
            <g key={m.slug}>
              <path d={d} className="site-wire" />
              <path d={d} pathLength={100} className="site-pulse" style={{ animationDelay: `${-i * 0.75}s` }} />
            </g>
          );
        })}
      </svg>
      <div className="site-answer mx-auto mt-6 max-w-2xl rounded-xl border border-primary/50 bg-card p-5 text-left shadow-overlay sm:p-6 md:mt-0">
        <p className="flex items-center gap-2 text-section font-medium text-foreground">
          <Icon name="neurology" size={22} className="text-primary" /> Are we on track for the launch?
        </p>
        <p className="mt-3 text-sm leading-relaxed text-body">
          Mostly. The review is booked, but the pricing page is due in two days and still in progress, and Amara has four other tasks due this week. At the kickoff you agreed support would be briefed first; that task hasn’t started.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-muted-foreground">Sources</span>
          <Badge variant="outline"><Icon name="menu_book" size={12} /> Autumn launch plan</Badge>
          <Badge variant="outline"><Icon name="task_alt" size={12} /> 3 tasks</Badge>
          <Badge variant="outline"><Icon name="badge" size={12} /> Amara Okafor</Badge>
          <Badge variant="outline"><Icon name="mic" size={12} /> Launch kickoff notes</Badge>
        </div>
      </div>
    </figure>
  );
}
