import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { ThemeProvider, Toaster, TooltipProvider } from '@company-brain/design-system';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Company Brain', template: '%s · Company Brain' },
  description: 'The AI-native operating system for modern organisations.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the request's nonce makes every page render per request, so Next can put it on its scripts.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    // next-themes sets the `dark` class before hydration.
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider nonce={nonce}>
          <TooltipProvider>
            {children}
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
