'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, CardDescription, CardHeader, Heading, toast } from '@company-brain/design-system';

import { FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { pagePath } from '@/lib/company';
import { providerLabel, signInMethods, socialMessage, startLink, unlinkLogin, type Provider, type SignInMethods } from '@/lib/social';

/**
 * Google and Microsoft logins linked to this account (ADR 0053). People link and unlink them here, but can't remove their
 * only way in: the server refuses that too.
 */
export function SignInMethodsCard() {
  const [methods, setMethods] = useState<SignInMethods | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Provider | null>(null);

  const load = useCallback(() => {
    signInMethods().then(setMethods).catch(() => setMethods(null));
  }, []);

  useEffect(() => {
    load();
    // Back from the provider: say how it went, once.
    const q = new URLSearchParams(window.location.search);
    const social = q.get('social');
    if (social === 'linked') toast.success(`${providerLabel(q.get('provider') ?? 'google')} is linked.`);
    else if (social) setError(socialMessage(social, q.get('provider')));
  }, [load]);

  if (!methods || (methods.available.length === 0 && methods.linked.length === 0)) return null;
  const linked = new Map(methods.linked.map((l) => [l.provider, l]));
  const ways = (methods.hasPassword ? 1 : 0) + methods.linked.length;
  const providers = [...new Set<Provider>([...methods.available, ...methods.linked.map((l) => l.provider)])];

  return (
    <Card>
      <CardHeader>
        <Heading size="section">Sign-in methods</Heading>
        <CardDescription>
          {methods.hasPassword
            ? 'Your password, and any Google or Microsoft account you link.'
            : 'You have no password. To add one, use “Forgot your password?” on the sign-in page.'}
        </CardDescription>
      </CardHeader>
      <ul className="divide-y divide-border">
        {providers.map((p) => {
          const l = linked.get(p);
          const last = !!l && ways < 2;
          return (
            <li key={p} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{providerLabel(p)}</p>
                <p className="truncate text-xs text-muted-foreground">{l ? l.email : 'Not linked'}</p>
              </div>
              {l ? (
                <div className="flex items-center gap-2">
                  {last && <Badge variant="neutral">Only way in</Badge>}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={last || busy !== null}
                    aria-label={`Unlink ${providerLabel(p)}`}
                    onClick={async () => {
                      setBusy(p);
                      setError(null);
                      try {
                        await unlinkLogin(p);
                        toast.success(`${providerLabel(p)} is unlinked.`);
                        load();
                      } catch (e) {
                        setError(errorMessage(e));
                      } finally {
                        setBusy(null);
                      }
                    }}
                  >
                    Unlink
                  </Button>
                </div>
              ) : methods.available.includes(p) ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={async () => {
                    setBusy(p);
                    setError(null);
                    try {
                      const { url } = await startLink(p, pagePath('/account/security'));
                      window.location.assign(url);
                    } catch (e) {
                      setError(errorMessage(e));
                      setBusy(null);
                    }
                  }}
                >
                  Link {providerLabel(p)}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <FormError message={error} />
    </Card>
  );
}
