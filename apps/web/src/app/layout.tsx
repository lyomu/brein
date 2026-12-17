import type { Metadata } from 'next';
import { ThemeProvider, Toaster, TooltipProvider } from '@company-brain/design-system';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Company Brain', template: '%s · Company Brain' },
  description: 'The AI-native operating system for modern organisations.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // next-themes sets the `dark` class before hydration.
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <TooltipProvider>
            {children}
            <Toaster position="bottom-right" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
