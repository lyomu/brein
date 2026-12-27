'use client';

import { createContext, useContext, useEffect } from 'react';

/**
 * Phone chrome shared by the shell: the navigation sheet (opened from More or the top bar) and whether the
 * bottom tab bar shows. Split views hide the tab bar while an item fills the screen, for more room.
 */
export const MobileChromeContext = createContext<{
  openNav: () => void;
  setTabBarHidden: (hidden: boolean) => void;
}>({ openNav: () => {}, setTabBarHidden: () => {} });

export const useMobileChrome = () => useContext(MobileChromeContext);

/** Hides the phone tab bar while `hidden` is true (and shows it again when the caller unmounts). */
export function useHideTabBar(hidden: boolean) {
  const { setTabBarHidden } = useMobileChrome();
  useEffect(() => {
    setTabBarHidden(hidden);
    return () => setTabBarHidden(false);
  }, [hidden, setTabBarHidden]);
}
