import { Suspense } from 'react';

import { SigninForm } from '@/components/auth/signin-form';

export const metadata = { title: 'Sign in' };

export default function SigninPage() {
  return (
    <Suspense>
      <SigninForm />
    </Suspense>
  );
}
