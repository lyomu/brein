'use client';

import * as React from 'react';
import { useTheme } from 'next-themes';
import { Toaster as Sonner, toast, type ToasterProps } from 'sonner';

import { Icon } from './icon';

/** Mount once in the app root. Call `toast(...)` anywhere. */
function Toaster(props: ToasterProps) {
  const { theme = 'system' } = useTheme();
  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      className="toaster group"
      icons={{
        success: <Icon name="check_circle" size={18} className="text-success" />,
        info: <Icon name="info" size={18} className="text-info" />,
        warning: <Icon name="warning" size={18} className="text-warning" />,
        error: <Icon name="error" size={18} className="text-destructive" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': '7px',
          fontFamily: 'var(--font-sans)',
        } as React.CSSProperties
      }
      {...props}
    />
  );
}

export { toast, Toaster };
