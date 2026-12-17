'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Button } from '@company-brain/design-system';

import { CodeForm } from './code-form';

/** Shows a QR code (and the key, for typing in) then confirms enrolment with a first code. */
export function MfaEnrol({
  start,
  confirm,
}: {
  start: () => Promise<{ secret: string; otpauthUri: string }>;
  confirm: (code: string) => Promise<void>;
}) {
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function begin() {
    setError(null);
    try {
      const s = await start();
      setSetup({ secret: s.secret, qr: await QRCode.toDataURL(s.otpauthUri, { margin: 1, width: 176 }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start setup.');
    }
  }

  useEffect(() => {
    void begin();
    // Start once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
        <Button variant="secondary" onClick={() => void begin()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!setup) return <p role="status" className="text-sm text-muted-foreground">Preparing…</p>;

  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-4 text-sm text-body">
        <li>Open an authenticator app (1Password, Google Authenticator, Authy…).</li>
        <li>Scan this code, or type the key below.</li>
        <li>Enter the 6-digit code it shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={setup.qr} alt="QR code for your authenticator app" width={176} height={176} className="rounded-md border border-border bg-white" />
      <p className="text-xs text-muted-foreground">
        Key: <code className="break-all font-mono text-foreground">{setup.secret}</code>
      </p>
      <CodeForm onSubmit={confirm} submitLabel="Turn on" />
    </div>
  );
}
