'use client';

import { Button, toast } from '@company-brain/design-system';

/** Shows freshly generated recovery codes once, with copy and download. */
export function RecoveryCodesPanel({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = `Company Brain recovery codes\nEach works once, instead of your authenticator app.\n\n${codes.join('\n')}\n`;
  return (
    <div className="space-y-4">
      <div role="status" className="rounded-md bg-warning-subtle px-3 py-2 text-sm text-warning-subtle-foreground">
        Save these now. They won’t be shown again. Each one works once if you lose your authenticator app.
      </div>
      <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md border border-border bg-muted p-4 font-mono text-sm text-foreground">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void navigator.clipboard.writeText(text).then(() => toast('Codes copied.'))}>
          Copy
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
            const a = Object.assign(document.createElement('a'), { href: url, download: 'company-brain-recovery-codes.txt' });
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          Download
        </Button>
        <Button onClick={onDone}>I’ve saved them</Button>
      </div>
    </div>
  );
}
