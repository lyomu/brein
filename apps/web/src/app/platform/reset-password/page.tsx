import { Suspense } from 'react';

import { StaffResetPassword } from '@/components/platform/public-pages';

export const metadata = { title: 'Choose a new password', referrer: 'no-referrer' };

export default function Page() {
  return (
    <Suspense>
      <StaffResetPassword />
    </Suspense>
  );
}
