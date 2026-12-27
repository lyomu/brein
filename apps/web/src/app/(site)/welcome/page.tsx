import type { Metadata } from 'next';

import { hero } from '@/marketing/content';
import { LandingPage } from '@/marketing/pages';

/** The bare domain's `/` shows this page; the proxy rewrites to it (ADR 0051). */
export const metadata: Metadata = { title: { absolute: 'Company Brain: your docs, work and people in one brain' }, description: hero.text };

export default function Page() {
  return <LandingPage />;
}
