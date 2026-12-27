import * as React from 'react';

import { cn } from '../lib/utils';
import { Heading } from '../ui/heading';

export interface PageProps extends Omit<React.ComponentProps<'div'>, 'title'> {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Above the title, e.g. a link back to the list. */
  breadcrumb?: React.ReactNode;
  /** Buttons at the right of the title. */
  actions?: React.ReactNode;
  /** Filters or tabs under the title; stays in place while the body scrolls. */
  toolbar?: React.ReactNode;
  /** `fill` hands the body to the children (split views such as Mail); they pad and scroll themselves. */
  body?: 'scroll' | 'fill';
  /** Extra classes for the body. */
  bodyClassName?: string;
}

/** Every screen's frame: title, actions, and one scrolling body with the standard padding. */
function Page({ title, description, breadcrumb, actions, toolbar, body = 'scroll', bodyClassName, className, children, ...props }: PageProps) {
  return (
    <div data-slot="page" className={cn('flex h-full min-h-0 flex-col', className)} {...props}>
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pb-3 pt-4 sm:pb-4 sm:pt-5 md:px-6">
        <div className="min-w-0">
          {breadcrumb && <div className="mb-1 text-sm text-muted-foreground">{breadcrumb}</div>}
          <Heading size="page">{title}</Heading>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {/* On a phone the actions sit on their own row under the title. */}
        {actions && <div className="flex flex-wrap items-center gap-2 max-sm:w-full">{actions}</div>}
      </header>
      {toolbar && <div className="shrink-0 px-4 pb-4 md:px-6">{toolbar}</div>}
      {body === 'fill' ? (
        <div className={cn('min-h-0 flex-1 border-t border-border', bodyClassName)}>{children}</div>
      ) : (
        /* `relative` keeps absolutely placed text for screen readers inside the scrolling area. */
        <div className={cn('relative min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pb-10 pt-1 md:px-6', bodyClassName)}>{children}</div>
      )}
    </div>
  );
}

export interface SectionProps extends Omit<React.ComponentProps<'section'>, 'title'> {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Heading size; `card` for a part inside another section. */
  size?: 'section' | 'card';
}

/** A titled part of a page. */
function Section({ title, description, actions, size = 'section', className, children, ...props }: SectionProps) {
  return (
    <section data-slot="section" className={cn(size === 'section' ? 'space-y-3' : 'space-y-2', className)} {...props}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            {title && <Heading size={size}>{title}</Heading>}
            {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export { Page, Section };
