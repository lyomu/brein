import { Suspense } from 'react';

import { SupportEnter } from '@/components/support/support-enter';

export const metadata = { title: 'Support session' };

export default function Page() {
  return (
    <Suspense>
      <SupportEnter />
    </Suspense>
  );
}
