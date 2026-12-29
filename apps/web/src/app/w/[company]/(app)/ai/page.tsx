import { Suspense } from 'react';

import { AssistantPage } from '@/components/ai/assistant-page';

export const metadata = { title: 'Company AI' };

export default function Page() {
  return (
    <Suspense>
      <AssistantPage />
    </Suspense>
  );
}
