import { Card, CardDescription, CardHeader, cn, Heading } from '@company-brain/design-system';

/** Centred card for sign-in, sign-up and invitation pages. */
export function AuthCard({
  title,
  description,
  children,
  footer,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <span aria-hidden className="flex size-6 items-center justify-center rounded-md bg-primary text-xs text-primary-foreground">
          CB
        </span>
        Company Brain
      </p>
      <Card className={cn('w-full max-w-sm', className)}>
        <CardHeader>
          <Heading size="page">{title}</Heading>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        {children}
      </Card>
      {footer && <div className="text-sm text-muted-foreground">{footer}</div>}
    </main>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-destructive-subtle px-3 py-2 text-sm text-destructive-subtle-foreground">
      {message}
    </p>
  );
}
