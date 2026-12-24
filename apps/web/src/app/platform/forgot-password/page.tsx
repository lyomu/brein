import { Suspense } from 'react';

import { StaffForgotPassword } from '@/components/platform/public-pages';

export const metadata = { title: 'Reset your password', referrer: 'no-referrer' };

export default function Page() {
  return (
    <Suspense>
      <StaffForgotPassword />
    </Suspense>
  );
}
