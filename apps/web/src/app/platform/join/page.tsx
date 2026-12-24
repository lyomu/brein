import { Suspense } from 'react';

import { StaffJoin } from '@/components/platform/public-pages';

export const metadata = { title: 'Join the platform team', referrer: 'no-referrer' };

export default function Page() {
  return (
    <Suspense>
      <StaffJoin />
    </Suspense>
  );
}
