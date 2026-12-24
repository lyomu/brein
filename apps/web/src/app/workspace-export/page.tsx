import { Suspense } from 'react';

import { ExportLinkForm } from '@/components/auth/export-link-form';

export const metadata = { title: 'Download your data', referrer: 'no-referrer' };

export default function Page() {
  return (
    <Suspense>
      <ExportLinkForm />
    </Suspense>
  );
}
