'use client';

import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@company-brain/design-system';

import { client, errorMessage, unwrap } from '@/lib/api';
import { useOptionalSession } from '@/lib/session';

import { FormError } from './auth-card';

/** Asks a workspace owner to accept a new version of the terms. The session reports which version, if any. */
export function TermsPrompt() {
  const session = useOptionalSession();
  const terms = session?.state.status === 'signed-in' ? session.state.me.termsToAccept : undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFull, setShowFull] = useState(false);
  if (!terms || !session) return null;

  async function accept() {
    if (!terms || !session) return;
    setBusy(true);
    setError(null);
    try {
      await unwrap(
        client.POST('/api/v1/auth/terms/accept', {
          body: { version: terms.version },
        }),
      );
      await session.refresh();
    } catch (e) {
      setError(errorMessage(e));
      // A newer version was published meanwhile: show that one.
      await session.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open>
      <DialogContent
        size="lg"
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Our terms have changed</DialogTitle>
          <DialogDescription>
            As the workspace owner, accept version {terms.version} to keep using Company Brain. {terms.summary}
          </DialogDescription>
        </DialogHeader>
        {showFull ? (
          <div
            className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-md border border-border p-3 text-sm"
            tabIndex={0}
            aria-label="Full terms"
          >
            {terms.body}
          </div>
        ) : (
          <Button variant="link" className="justify-self-start px-0" onClick={() => setShowFull(true)}>
            Read the full terms
          </Button>
        )}
        <FormError message={error} />
        <DialogFooter>
          <Button onClick={() => void accept()} disabled={busy}>
            {busy ? 'Accepting…' : 'Accept the terms'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
