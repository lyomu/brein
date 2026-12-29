'use client';

import { useEffect, useState } from 'react';
import { Button } from '@company-brain/design-system';

import { providerLabel, socialProviders, type Provider } from '@/lib/social';

/**
 * "Continue with Google" and "Continue with Microsoft" (ADR 0053). Only providers this install has set up are shown,
 * and {@code allowed}, when given, narrows them to what one company allows.
 */
export function SocialButtons({ hrefFor, allowed, disabled }: { hrefFor: (p: Provider) => string; allowed?: Provider[]; disabled?: boolean }) {
  const [providers, setProviders] = useState<Provider[]>([]);
  useEffect(() => {
    void socialProviders().then(setProviders);
  }, []);
  const shown = providers.filter((p) => !allowed || allowed.includes(p));
  if (shown.length === 0) return null;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
      {shown.map((p) => (
        <Button key={p} type="button" variant="outline" className="w-full" disabled={disabled} onClick={() => window.location.assign(hrefFor(p))}>
          Continue with {providerLabel(p)}
        </Button>
      ))}
    </div>
  );
}
