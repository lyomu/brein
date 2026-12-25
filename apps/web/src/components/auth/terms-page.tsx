'use client';

import { useEffect, useState } from 'react';
import type { Schema } from '@company-brain/api-client';

import { client, errorMessage, unwrap } from '@/lib/api';

import { AuthCard, FormError } from './auth-card';

/** The terms a new workspace accepts when it signs up. */
export function TermsPage() {
  const [terms, setTerms] = useState<Schema<'PublicTerms'> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    unwrap(client.GET('/api/v1/public/terms'))
      .then(setTerms)
      .catch((e) => setError(errorMessage(e)));
  }, []);

  return (
    <AuthCard title="Terms of service" description={terms ? `Version ${terms.version}. ${terms.summary}` : undefined} className="max-w-2xl">
      <FormError message={error} />
      {!terms && !error && <p className="text-sm text-muted-foreground">Loading…</p>}
      {terms && <div className="whitespace-pre-wrap text-sm text-body">{terms.body}</div>}
    </AuthCard>
  );
}
