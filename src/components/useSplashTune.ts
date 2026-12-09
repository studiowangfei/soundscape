"use client";

import { useEffect, useState } from "react";
import type { TuneSection } from "./backdrops/Backdrop";
import { readSplash, savedSplash, SPLASH_DEFAULTS, SPLASH_PARAMS, SPLASH_STORE, type SplashTune } from "./backdrops/splash";

/**
 * Tune → Splash (dev only), on the landing page and the song pages alike: the splash's triggers, its water and how soon
 * the fog comes back (backdrops/splash.ts), remembered in this browser; each splash reads them as it starts.
 */
export function useSplashTune(): { section: TuneSection } {
  const [values, setValues] = useState<SplashTune>(SPLASH_DEFAULTS);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
  useEffect(() => setValues(savedSplash()), []);
  const save = (next: SplashTune) => {
    setValues(next);
    try {
      localStorage.setItem(SPLASH_STORE, JSON.stringify(next));
    } catch {
      // Not remembered; fine.
    }
  };
  return {
    section: {
      title: "Splash",
      specs: SPLASH_PARAMS,
      values,
      onParam: (key, v) => save(readSplash({ ...values, [key]: v })),
      onReset: () => save(SPLASH_DEFAULTS),
    },
  };
}
