'use client';

import { createContext, useContext } from 'react';

/**
 * Two navigation designs, kept side by side until user testing picks one:
 * - `rail`: icon rail plus a contextual module panel (Asana / Linear style)
 * - `classic`: one labelled sidebar with the organisation switcher in the top bar
 */
export type NavLayout = 'rail' | 'classic';

export const NAV_LAYOUT_KEY = 'cb.nav.layout';

export const navLayouts: { value: NavLayout; label: string }[] = [
  { value: 'rail', label: 'Rail and panel' },
  { value: 'classic', label: 'Classic sidebar' },
];

export const NavLayoutContext = createContext<{ layout: NavLayout; setLayout: (l: NavLayout) => void }>({
  layout: 'rail',
  setLayout: () => {},
});

export const useNavLayout = () => useContext(NavLayoutContext);
