import Link from 'next/link';

import { Avatar, AvatarFallback, Badge, Button, Icon } from '@company-brain/design-system';

import { hero, SIGN_UP_PATH } from '../content';

/** The top of the landing page: what it is, two ways in, and the product doing what makes it different. */
export function Hero() {
  return (
    <section className="site-hero relative overflow-hidden border-b border-border">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-[1fr_1.05fr]">
        <div className="flex flex-col items-start gap-6">
          <p className="text-sm font-medium text-primary">{hero.eyebrow}</p>
          <h1 className="site-display text-foreground">{hero.title}</h1>
          <p className="max-w-xl text-section leading-relaxed text-body">{hero.text}</p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href={SIGN_UP_PATH}>Create your workspace</Link>
            </Button>
            <Button asChild size="lg" variant="secondary">
              <Link href="/how-it-works">See how it works</Link>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Starts with a free trial. No card needed to look around.</p>
        </div>
        <ProductPanel />
      </div>
    </section>
  );
}

const tasks = [
  { title: 'Write the pricing page', who: 'Amara Okafor', status: 'In progress', tone: 'info' as const },
  { title: 'Brief the support team', who: 'Tomás Rivera', status: 'To do', tone: 'neutral' as const },
  { title: 'Book the launch review', who: 'Mei Lin', status: 'Done', tone: 'success' as const },
];

/**
 * The connected story in three cards, drawn with the app's own components: a page, the tasks made from it, and the
 * brain answering with that page and those tasks as its sources. Real text, so it reads the same to a screen reader.
 */
function ProductPanel() {
  return (
    <figure aria-label="Example: a launch plan in the wiki, the tasks made from it, and the brain answering from both" className="relative flex flex-col gap-3">
      <div className="rounded-lg border border-border bg-card p-4 shadow-card">
        <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
          <Icon name="menu_book" size={16} /> Knowledge · Launch
        </div>
        <p className="text-sm font-semibold text-foreground">Autumn launch plan</p>
        <p className="mt-1 text-sm text-body">
          We launch on 14 October. Before then: <mark className="rounded-sm bg-primary-subtle px-0.5 text-primary-subtle-foreground">write the pricing page</mark>, brief support and hold a launch review.
        </p>
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-primary">
          <Icon name="auto_awesome" size={14} /> 3 tasks made from this page
        </p>
      </div>

      <div className="rounded-lg border border-border bg-card p-2 shadow-card sm:ml-8">
        <ul className="flex flex-col">
          {tasks.map((t) => (
            <li key={t.title} className="flex items-center gap-3 rounded-md px-2 py-2 text-sm">
              <Icon name={t.status === 'Done' ? 'check_circle' : 'radio_button_unchecked'} size={18} className="text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-foreground">{t.title}</span>
              <Badge variant={t.tone}>{t.status}</Badge>
              <Avatar size="sm" aria-hidden="true">
                <AvatarFallback name={t.who} />
              </Avatar>
              <span className="sr-only">, {t.who}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-lg border border-border bg-card p-4 shadow-card sm:ml-16">
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon name="neurology" size={16} /> Ask the brain
        </p>
        <p className="mt-2 text-sm font-medium text-foreground">Are we on track for the launch?</p>
        <p className="mt-2 text-sm text-body">
          Mostly. The launch review is booked, but the pricing page is still in progress and is due in two days. Support hasn’t been briefed yet.
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="sr-only">Sources:</span>
          <Badge variant="outline">
            <Icon name="menu_book" size={12} /> Autumn launch plan
          </Badge>
          <Badge variant="outline">
            <Icon name="task_alt" size={12} /> 3 tasks
          </Badge>
        </div>
      </div>
    </figure>
  );
}
