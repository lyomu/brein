import { Suspense } from 'react';

import { BillingPage } from '@/components/admin/billing-page';

export const metadata = { title: 'Billing' };

export default function Page() {
  return (
    <Suspense>
      <BillingPage />
    </Suspense>
  );
}
