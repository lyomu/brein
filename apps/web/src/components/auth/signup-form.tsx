'use client';

import { useEffect, useState } from 'react';
import { Button, Input } from '@company-brain/design-system';

import { api, errorMessage } from '@/lib/api';
import { BASE_DOMAIN } from '@/lib/host';

import { AuthCard, Field, FormError } from './auth-card';

function slugify(name: string) {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

type Availability = { subdomain: string; available: boolean; reason: string | null };

/** Creates a workspace (tenant) with the person as its owner, then moves them to its subdomain. */
export function SignupForm() {
  const [form, setForm] = useState({ organisationName: '', subdomain: '', name: '', email: '', password: '' });
  const [slugEdited, setSlugEdited] = useState(false);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      api<Availability>(`/auth/subdomains/${encodeURIComponent(form.subdomain)}`)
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

  return (
    <AuthCard
      title="Create your workspace"
      description="Your company gets its own address. You’ll be its owner and can invite your team next."
      footer={<>Already have a workspace? Go to its address, for example acme.{BASE_DOMAIN}</>}
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const { url } = await api<{ url: string }>('/auth/signup', { body: form });
            window.location.assign(url);
          } catch (err) {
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
          hint={form.subdomain ? `${form.subdomain}.${BASE_DOMAIN}` : 'Lowercase letters, numbers and hyphens.'}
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
          <Input
            id="password"
            type="password"
            required
            minLength={12}
            autoComplete="new-password"
            value={form.password}
            onChange={set('password')}
            aria-describedby="password-hint"
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy || !!slugMessage}>
          {busy ? 'Creating…' : 'Create workspace'}
        </Button>
      </form>
    </AuthCard>
  );
}
