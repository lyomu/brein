'use client';

import { useState } from 'react';

import { Button, Input, Label } from '@company-brain/design-system';
import { APP_SUBDOMAIN, BASE_DOMAIN } from '@/lib/host';

const ADDRESS = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** The shared address every company uses (ADR 0052). */
const APP_HOST = `${APP_SUBDOMAIN}.${BASE_DOMAIN}`;

/** Sign-in on the shared address, going on to the workspace a person typed; null if it isn't a workspace name. Never another site. */
export function signInUrl(typed: string, at: { protocol: string; port: string }): string | null {
  const label = typed.trim().toLowerCase();
  if (!ADDRESS.test(label)) return null;
  return `${at.protocol}//${APP_HOST}${at.port ? `:${at.port}` : ''}/signin?next=${encodeURIComponent(`/w/${label}`)}`;
}

/**
 * Every workspace lives at app.<domain>/w/<name>, so the site asks which one and goes to sign in there. Only a valid
 * workspace name is accepted, so this can't send anyone to another site.
 */
export function WorkspaceSignIn({ id }: { id: string }) {
  const [slug, setSlug] = useState('');
  const [error, setError] = useState<string | null>(null);

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const url = signInUrl(slug, window.location);
    if (!url) {
      setError('Use your workspace’s name from its address: letters, numbers and dashes.');
      return;
    }
    window.location.assign(url);
  };

  return (
    <form onSubmit={go} className="flex flex-col gap-2" noValidate>
      <Label htmlFor={id}>Your workspace’s address</Label>
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          value={slug}
          onChange={(e) => {
            setSlug(e.target.value);
            setError(null);
          }}
          placeholder="acme"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="min-w-0 flex-1"
        />
      </div>
      <p className="text-xs text-muted-foreground">{APP_HOST}/w/<span className="text-foreground">{slug.trim().toLowerCase() || 'acme'}</span></p>
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
      <Button type="submit">Continue to sign in</Button>
    </form>
  );
}
