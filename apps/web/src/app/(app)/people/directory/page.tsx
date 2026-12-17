import { Suspense } from 'react';

import { Directory } from '@/components/people/directory';

export const metadata = { title: 'Directory' };

export default function DirectoryPage() {
  return (
    <Suspense>
      <Directory />
    </Suspense>
  );
}
