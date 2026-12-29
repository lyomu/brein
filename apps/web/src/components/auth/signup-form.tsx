'use client';

import { useEffect, useState } from 'react';
import { Button, Field, Input, PasswordInput } from '@company-brain/design-system';
import type { Schema } from '@company-brain/api-client';

import { ApiError, client, errorMessage, unwrap, type Availability } from '@/lib/api';
import { APP_SUBDOMAIN, BASE_DOMAIN } from '@/lib/host';
import { socialMessage, startUrl } from '@/lib/social';

import { AuthCard, FormError } from './auth-card';
import { SocialButtons } from './social-buttons';

type SignupStatus = Schema<'SignupStatus'>;

function slugify(name: string) {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Creates a workspace (tenant) with the person as its owner, then signs them in on the shared address (ADR 0052). */
export function SignupForm() {
  const [form, setForm] = useState({ organisationName: '', subdomain: '', name: '', email: '', password: '' });
  const [slugEdited, setSlugEdited] = useState(false);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signup, setSignup] = useState<SignupStatus | null>(null);

  // Back from Google or Microsoft without a workspace (ADR 0053): say why.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('social')) setError(socialMessage(q.get('social'), q.get('provider')));
  }, []);

  useEffect(() => {
    unwrap(client.GET('/api/v1/public/signup'))
      .then(setSignup)
      .catch(() => setSignup(null)); // the API still refuses a closed sign-up, so the form can stay
  }, []);

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setForm((f) => ({
      ...f,
      [key]: value,
      ...(key === 'organisationName' && !slugEdited ? { subdomain: slugify(value) } : {}),
    }));
    if (key === 'subdomain') setSlugEdited(true);
  };

  useEffect(() => {
    if (form.subdomain.length < 2) return setAvailability(null);
    const t = setTimeout(() => {
      unwrap(client.GET('/api/v1/auth/subdomains/{slug}', { params: { path: { slug: form.subdomain } } }))
        .then(setAvailability)
        .catch(() => setAvailability(null));
    }, 300);
    return () => clearTimeout(t);
  }, [form.subdomain]);

  const slugMessage =
    availability && !availability.available
      ? availability.reason === 'taken'
        ? 'That address is taken.'
        : availability.reason
      : null;

  if (signup && !signup.open) {
    return (
      <AuthCard
        title="Sign-up is closed for now"
        description="Our team is setting up new workspaces by hand while we open up."
        footer={<>Already have a workspace? Sign in at {APP_SUBDOMAIN}.{BASE_DOMAIN}</>}
      >
        <p className="text-sm text-body">If our team is setting up a workspace for you, the invitation comes by email.</p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create your workspace"
      description="Your company gets its own page on Company Brain. You’ll be its owner and can invite your team next."
      footer={<>Already have a workspace? Sign in at {APP_SUBDOMAIN}.{BASE_DOMAIN}</>}
    >
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const { url } = await unwrap(client.POST('/api/v1/auth/signup', { body: form }));
            window.location.assign(url);
          } catch (err) {
            if (err instanceof ApiError && err.code === 'signup_closed') setSignup({ open: false, trialDays: signup?.trialDays ?? 0 });
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        <Field id="org" label="Company name">
          <Input id="org" required autoFocus value={form.organisationName} onChange={set('organisationName')} />
        </Field>
        <Field
          id="subdomain"
          label="Workspace address"
          hint={form.subdomain ? `${APP_SUBDOMAIN}.${BASE_DOMAIN}/w/${form.subdomain}` : 'Lowercase letters, numbers and hyphens.'}
          error={slugMessage}
        >
          <Input
            id="subdomain"
            required
            minLength={2}
            maxLength={40}
            value={form.subdomain}
            onChange={set('subdomain')}
            aria-describedby={slugMessage ? 'subdomain-error' : 'subdomain-hint'}
            aria-invalid={!!slugMessage}
          />
        </Field>
        <Field id="name" label="Your name">
          <Input id="name" required autoComplete="name" value={form.name} onChange={set('name')} />
        </Field>
        <Field id="email" label="Work email">
          <Input id="email" type="email" required autoComplete="email" value={form.email} onChange={set('email')} />
        </Field>
        <Field id="password" label="Password" hint="At least 12 characters.">
          <PasswordInput
            id="password"
            required
            minLength={12}
            autoComplete="new-password"
            value={form.password}
            onChange={set('password')}
            aria-describedby="password-hint"
          />
        </Field>
        <p className="text-sm text-muted-foreground">
          {signup?.trialDays ? `Your first ${signup.trialDays} days are free. ` : ''}By creating a workspace you accept our{' '}
          <a href="/terms" target="_blank" className="font-medium text-primary underline-offset-4 hover:underline">
            terms of service
          </a>
          .
        </p>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy || !!slugMessage}>
          {busy ? 'Creating…' : 'Create workspace'}
        </Button>
        {/* No password needed: the company's name and address come from this form, the rest from the provider. */}
        <SocialButtons
          disabled={busy || !!slugMessage || !form.organisationName.trim() || form.subdomain.length < 2}
          hrefFor={(p) => startUrl(p, 'signup', { organisationName: form.organisationName.trim(), subdomain: form.subdomain, name: form.name.trim() })}
        />
      </form>
    </AuthCard>
  );
}
