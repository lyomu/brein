import { Card, CardDescription, CardHeader, cn } from '@company-brain/design-system';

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
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <span aria-hidden className="flex size-6 items-center justify-center rounded-md bg-primary text-xs text-primary-foreground">
          CB
        </span>
        Company Brain
      </p>
      <Card className={cn('w-full max-w-sm', className)}>
        <CardHeader>
          <h1 className="font-display text-sm font-semibold text-foreground">{title}</h1>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        {children}
      </Card>
      {footer && <div className="text-xs text-muted-foreground">{footer}</div>}
    </main>
  );
}

/** A labelled input row. */
export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-destructive-subtle px-3 py-2 text-xs text-destructive-subtle-foreground">
      {message}
    </p>
  );
}
