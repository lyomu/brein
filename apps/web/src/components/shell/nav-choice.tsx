'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { toast } from '@company-brain/design-system';

import { showsArea, useMyAi } from '@/lib/ai-controls';
import { errorMessage } from '@/lib/api';
import { scopedKey } from '@/lib/company';
import { PREVIEW } from '@/lib/host';
import { arrange, DEFAULT_CHOICE, loadNavChoice, resetNavChoice, sameChoice, saveNavChoice, type NavChoice } from '@/lib/nav-choice';
import { can, useMe } from '@/lib/session';

import { CustomiseNavDialog } from './customise-nav-dialog';
import { navGroups, type NavGroup, type NavItem } from './nav';

const CACHE_KEY = 'cb.nav.choice';

interface NavChoiceState {
  choice: NavChoice;
  /** False until the saved layout is known, so the menu can wait instead of jumping. */
  ready: boolean;
  save: (c: NavChoice) => Promise<void>;
  reset: () => Promise<void>;
  openCustomise: () => void;
}

const NavChoiceContext = createContext<NavChoiceState>({
  choice: DEFAULT_CHOICE,
  ready: true,
  save: async () => {},
  reset: async () => {},
  openCustomise: () => {},
});

export const useNavChoice = () => useContext(NavChoiceContext);

function readCache(): NavChoice | null {
  try {
    const raw = localStorage.getItem(scopedKey(CACHE_KEY));
    const v = raw ? (JSON.parse(raw) as NavChoice) : null;
    return v && Array.isArray(v.order) && Array.isArray(v.hidden) ? v : null;
  } catch {
    return null;
  }
}

function writeCache(c: NavChoice) {
  try {
    localStorage.setItem(scopedKey(CACHE_KEY), JSON.stringify(c));
  } catch {
    /* private mode: the account copy is enough */
  }
}

/**
 * Keeps the person's menu layout for this company. The copy in this browser shows at once; the
 * account copy then replaces it if another device changed it.
 */
export function NavChoiceProvider({ children }: { children: React.ReactNode }) {
  const [choice, setChoice] = useState<NavChoice>(DEFAULT_CHOICE);
  const [ready, setReady] = useState(PREVIEW);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (PREVIEW) return;
    let live = true;
    const cached = readCache();
    if (cached) {
      setChoice(cached);
      setReady(true);
    }
    loadNavChoice()
      .then((saved) => {
        if (!live) return;
        setChoice((now) => (sameChoice(now, saved) ? now : saved));
        writeCache(saved);
      })
      .catch(() => undefined)
      .finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);

  const save = useCallback(async (c: NavChoice) => {
    const saved = await saveNavChoice(c);
    setChoice(saved);
    writeCache(saved);
  }, []);

  const reset = useCallback(async () => {
    const saved = await resetNavChoice();
    setChoice(saved);
    writeCache(saved);
  }, []);

  const value = useMemo(() => ({ choice, ready, save, reset, openCustomise: () => setOpen(true) }), [choice, ready, save, reset]);

  return (
    <NavChoiceContext.Provider value={value}>
      {children}
      {open && (
        <CustomiseNavDialog
          onClose={() => setOpen(false)}
          onSave={(c) => save(c).then(() => setOpen(false), (e) => void toast.error(errorMessage(e)))}
          onReset={() => reset().then(() => setOpen(false), (e) => void toast.error(errorMessage(e)))}
        />
      )}
    </NavChoiceContext.Provider>
  );
}

/** Overview always stays, and so does Administration for anyone who runs the workspace. */
export function useFixedAreas(): ReadonlySet<string> {
  const me = useMe();
  return useMemo(() => new Set(can(me, 'roles.manage') ? ['overview', 'admin'] : ['overview']), [me]);
}

/**
 * The areas this person sees, in their order and grouped as by default, and the ones they moved to
 * More. Areas their role or the AI switches leave out are never listed, in either.
 */
export function useArrangedNav(): { groups: NavGroup[]; more: NavItem[]; ready: boolean } {
  const { choice, ready } = useNavChoice();
  const fixed = useFixedAreas();
  const ai = useMyAi();
  return useMemo(() => {
    const more: NavItem[] = [];
    const groups = navGroups
      .map((g) => {
        const r = arrange(g.items.filter((i) => showsArea(ai, i.id)), choice, fixed);
        more.push(...r.more);
        return { ...g, items: r.shown };
      })
      .filter((g) => g.items.length > 0);
    return { groups, more, ready };
  }, [ai, choice, fixed, ready]);
}
