'use client';

import { useState } from 'react';

import { Button, Input, Label } from '@company-brain/design-system';
import { BASE_DOMAIN } from '@/lib/host';

const ADDRESS = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The sign-in page of the workspace a person typed, or null if it isn't a workspace label. Never another site. */
export function signInUrl(typed: string, at: { protocol: string; port: string }): string | null {
  const label = typed.trim().toLowerCase();
  if (!ADDRESS.test(label)) return null;
  return `${at.protocol}//${label}.${BASE_DOMAIN}${at.port ? `:${at.port}` : ''}/signin`;
}

/**
 * Sign-in lives on each workspace's own address, so the site asks which one and goes there. Only a valid workspace
 * label is accepted, so this can't send anyone to another site.
 */
export function WorkspaceSignIn({ id }: { id: string }) {
  const [slug, setSlug] = useState('');
  const [error, setError] = useState<string | null>(null);

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const url = signInUrl(slug, window.location);
    if (!url) {
      setError('Use the first part of your workspace’s address: letters, numbers and dashes.');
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
        <span className="shrink-0 text-sm text-muted-foreground">.{BASE_DOMAIN}</span>
      </div>
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
      <Button type="submit">Continue to sign in</Button>
    </form>
  );
}
