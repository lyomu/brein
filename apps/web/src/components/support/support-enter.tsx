'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import { AuthCard, FormError } from '@/components/auth/auth-card';
import { errorMessage } from '@/lib/api';
import { supportAccess } from '@/lib/support-access';
import { pagePath } from '@/lib/company';

/** Where a support session lands: the first area the workspace opened. */
export function supportHome(areas: string[]) {
  return areas.includes('work') ? '/work/projects' : '/admin/roles';
}

/**
 * Opens a support session from the console's one-time link (ADR 0041 decision 31), or says that one has ended. The token leaves
 * the address bar straight away.
 */
export function SupportEnter() {
  const params = useSearchParams();
  const token = params.get('token');
  const [error, setError] = useState<string | null>(null);
  const used = useRef(false);

  useEffect(() => {
    if (!token || used.current) return;
    used.current = true;
    window.history.replaceState(null, '', window.location.pathname); // keeps the company
    supportAccess
      .enter(token)
      .then((s) => window.location.assign(pagePath(supportHome(s.areas))))
      .catch((e) => setError(errorMessage(e)));
  }, [token]);

  if (token && !error) {
    return (
      <AuthCard title="Opening the support session…">
        <p role="status" className="text-sm text-muted-foreground">
          One moment.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={error ? 'The support session didn’t open' : 'The support session has ended'}>
      <FormError message={error} />
      <p className="text-sm text-muted-foreground">
        {error ? 'Start a new session from the workspace’s page in the console.' : 'You can close this tab. The workspace’s admins have been told.'}
      </p>
    </AuthCard>
  );
}
