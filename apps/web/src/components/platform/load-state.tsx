import { Button } from '@company-brain/design-system';

/** What to show before a list has arrived, or when it couldn't. */
export function LoadState({ error, retry }: { error: string | null; retry: () => void }) {
  if (!error) return <p role="status" className="text-sm text-muted-foreground">Loading…</p>;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
      {error}
      <Button size="sm" variant="secondary" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
