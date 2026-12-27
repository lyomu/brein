import Link from 'next/link';

import { Icon } from '@company-brain/design-system';

/** The name and a small mark, until there is a real logo. Links home. */
export function Wordmark() {
  return (
    <Link href="/" className="flex items-center gap-2 rounded-md font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Icon name="neurology" size={18} />
      </span>
      <span className="text-section">Company Brain</span>
    </Link>
  );
}
