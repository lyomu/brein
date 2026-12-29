import { Suspense } from 'react';

import { SetupPage } from '@/components/admin/setup-page';

export const metadata = { title: 'Set up your workspace' };

export default function Page() {
  return (
    <Suspense>
      <SetupPage />
    </Suspense>
  );
}
