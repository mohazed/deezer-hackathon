import { useCallback, useEffect, useState } from 'react';
import type { StoryPage } from './pages';

/** How long a manually browsed page stays before the view snaps back to the session. */
export const MANUAL_HOLD_MS = 6000;

/**
 * Story navigation: the shown page follows `auto`; taps browse manually for a while.
 * Manual browsing ends after MANUAL_HOLD_MS without touch, when `resetKey` changes (any state change)
 * and when the phone comes back (visibilitychange -> visible).
 */
export function useStoryNav(auto: StoryPage, resetKey: string) {
  const [manual, setManual] = useState<{ page: StoryPage; at: number } | null>(null);

  useEffect(() => {
    setManual(null);
  }, [resetKey]);

  useEffect(() => {
    if (!manual) return;
    const id = window.setTimeout(() => setManual(null), MANUAL_HOLD_MS);
    return () => window.clearTimeout(id);
  }, [manual]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') setManual(null);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const page = manual?.page ?? auto;
  const goTo = useCallback((p: StoryPage) => setManual({ page: p, at: Date.now() }), []);
  return { page, manual: manual != null, goTo };
}
