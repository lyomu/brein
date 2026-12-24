import { cn, Heading } from '@company-brain/design-system';

/** Title block for document-like pages, which scroll as a whole. Screens with a fixed header use Page. */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-x-6 gap-y-3', className)}>
      <div className="min-w-0">
        <Heading size="page">{title}</Heading>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Page padding, matching Page, for document-like pages. */
export function PageContainer({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('w-full max-w-7xl space-y-6 px-4 pb-10 pt-5 md:px-6', className)} {...props} />;
}
