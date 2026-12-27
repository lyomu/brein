import '@/marketing/site.css';

import { SiteShell } from '@/marketing/components/site-shell';

/** The public site on the bare domain (ADR 0051). The proxy keeps these pages off workspace and console hosts. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
