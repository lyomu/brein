'use client';

import { useState } from 'react';
import { Button, Dropdown, Field, Input, Textarea } from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';

import { AuthCard, FormError } from './auth-card';

const CATEGORIES = [
  { value: 'spam', label: 'Spam' },
  { value: 'phishing', label: 'Phishing or a fake sign-in page' },
  { value: 'malware', label: 'Malware or a harmful file' },
  { value: 'illegal', label: 'Illegal content' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'other', label: 'Something else' },
] as const;

/** Lets anyone report a workspace that is being used for abuse. Staff see the report in the console. */
export function AbuseReportForm() {
  const [form, setForm] = useState({
    email: '',
    address: '',
    category: 'spam',
    details: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <AuthCard title="Thanks, we have your report" description="Our team reads every report. We reply by email if we need more from you.">
        <a href="/" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          Back to Company Brain
        </a>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Report abuse"
      description="Tell us about a workspace used for spam, phishing, malware or other abuse. Don't include passwords or personal details you don't need to."
    >
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await unwrap(client.POST('/api/v1/public/abuse-reports', { body: form }));
            setSent(true);
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field id="abuse-email" label="Your email" hint="So we can reply.">
          <Input
            id="abuse-email"
            type="email"
            required
            autoComplete="email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            aria-describedby="abuse-email-hint"
          />
        </Field>
        <Field id="abuse-address" label="Workspace address or link" hint="For example acme.companybrain.app, or a link to what you saw.">
          <Input
            id="abuse-address"
            required
            maxLength={300}
            value={form.address}
            onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
            aria-describedby="abuse-address-hint"
          />
        </Field>
        <Field id="abuse-category" label="What kind of abuse?">
          <Dropdown
            id="abuse-category"
            value={form.category}
            options={CATEGORIES}
            onChange={(category) => setForm((f) => ({ ...f, category }))}
          />
        </Field>
        <Field id="abuse-details" label="What happened?">
          <Textarea
            id="abuse-details"
            required
            maxLength={4000}
            rows={5}
            value={form.details}
            onChange={(e) => setForm((f) => ({ ...f, details: e.target.value }))}
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Sending…' : 'Send report'}
        </Button>
      </form>
    </AuthCard>
  );
}
