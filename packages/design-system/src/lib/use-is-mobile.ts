'use client';

import * as React from 'react';

/** Phone widths: below Tailwind's `sm` breakpoint. */
export const PHONE_QUERY = '(max-width: 639px)';

/**
 * True on a phone-sized screen. False on the server, in tests without matchMedia, and on first render,
 * so server and client markup match; it updates after mount and when the window is resized.
 */
export function useIsMobile(query: string = PHONE_QUERY): boolean {
  const [mobile, setMobile] = React.useState(false);
  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const update = () => setMobile(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, [query]);
  return mobile;
}
