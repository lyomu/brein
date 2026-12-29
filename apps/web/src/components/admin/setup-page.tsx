'use client';

import Link from '@/lib/nav';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Badge, Button, Card, cn, Icon, Page, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import { remindSetup, sampleSetup, getSetup, skipStep, type SetupStep } from '@/lib/setup';
import { useData } from '@/lib/use-data';

const STEP_ICON: Record<SetupStep['key'], string> = {
  basics: 'tune',
  currency: 'payments',
  security: 'passkey',
  organisation: 'account_tree',
  people: 'group_add',
  integrations: 'extension',
  numbering: 'tag',
  work: 'folder_open',
  ai: 'auto_awesome',
};

/**
 * Administration → Setup (ADR 0033): the steps a new workspace goes through, each ticked from the real configuration.
 * The next step not yet dealt with is the one to do; any can be skipped and taken up again.
 */
export function SetupPage() {
  const welcome = useSearchParams().get('welcome') === '1';
  const setup = useData('workspace-setup', getSetup, sampleSetup);
  const [busy, setBusy] = useState<string | null>(null);
  const p = setup.data;
  const next = p?.steps.find((s) => !s.done && !s.skipped);

  const skip = async (s: SetupStep, value: boolean) => {
    setBusy(s.key);
    try {
      await skipStep(s.key, value);
      await setup.reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Page
      title={welcome ? 'Welcome. Let’s set up your workspace' : 'Set up your workspace'}
      description="A few steps so the workspace fits how your company works. Each one ticks itself off once it’s done; skip what you don’t need now."
    >
      {p && (
        <div className="max-w-3xl space-y-6">
          <div className="space-y-2">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium text-foreground">{p.dealtWith} of {p.total} done</span>
              <span className="tabular-nums text-muted-foreground">{p.percent}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}>
              <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${p.percent}%` }} />
            </div>
          </div>

          <Card className="p-0">
            <ol className="divide-y divide-border">
              {p.steps.map((s) => {
                const isNext = s === next;
                return (
                  <li key={s.key} className={cn('flex items-start gap-3 px-4 py-3', isNext && 'bg-primary-subtle/60')}>
                    <span
                      className={cn(
                        'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full',
                        s.done ? 'bg-success-subtle text-success-subtle-foreground' : 'bg-muted text-muted-foreground',
                      )}
                    >
                      <Icon name={s.done ? 'check' : STEP_ICON[s.key]} size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                        {s.title}
                        {s.optional && !s.done && <Badge variant="outline">Optional</Badge>}
                        {s.skipped && !s.done && <Badge variant="neutral">Skipped</Badge>}
                      </p>
                      <p className="text-sm text-muted-foreground">{s.description}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {!s.done && (
                        <Button size="sm" variant={isNext ? 'primary' : 'secondary'} asChild>
                          <Link href={s.href}>{isNext ? 'Start' : 'Open'}</Link>
                        </Button>
                      )}
                      {s.done && (
                        <Button size="sm" variant="ghost" asChild>
                          <Link href={s.href}>Review</Link>
                        </Button>
                      )}
                      {!s.done && (
                        <Button size="sm" variant="ghost" loading={busy === s.key} onClick={() => void skip(s, !s.skipped)}>
                          {s.skipped ? 'Undo skip' : 'Skip'}
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>

          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            {p.percent === 100 ? (
              <span className="flex items-center gap-2 text-foreground"><Icon name="celebration" size={18} /> Everything is set up.</span>
            ) : (
              <Link href="/" className="text-primary hover:underline">Do this later</Link>
            )}
            {p.neverRemind && p.percent < 100 && (
              <Button size="sm" variant="ghost" onClick={() => void remindSetup().then(() => setup.reload()).catch((e) => toast.error(errorMessage(e)))}>
                Remind me again
              </Button>
            )}
          </div>
        </div>
      )}
      {setup.error && <p role="alert" className="text-sm text-destructive">{setup.error}</p>}
    </Page>
  );
}
