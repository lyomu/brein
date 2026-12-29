import { Suspense } from 'react';

import { SsoPage } from '@/components/admin/sso-page';

export const metadata = { title: 'Single sign-on' };

export default function Page() {
  return (
    <Suspense>
      <SsoPage />
    </Suspense>
  );
}
