import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { ThemeProvider, Toaster, TooltipProvider } from '@company-brain/design-system';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Company Brain', template: '%s · Company Brain' },
  description: 'The AI-native operating system for modern organisations.',
  applicationName: 'Company Brain',
  // Added to the home screen it opens full screen, like an app (app/manifest.ts).
  appleWebApp: { capable: true, title: 'Brain', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/icons/192', sizes: '192x192', type: 'image/png' }], apple: [{ url: '/icons/apple', sizes: '180x180' }] },
  formatDetection: { telephone: false },
};

/** Phone screens: the page fills the screen edge to edge (pages pad for the notch and home bar), and the bar matches the theme. */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#faf9f7' },
    { media: '(prefers-color-scheme: dark)', color: '#171717' },
  ],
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
            <Toaster position="bottom-right" mobileOffset={{ bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }} />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
