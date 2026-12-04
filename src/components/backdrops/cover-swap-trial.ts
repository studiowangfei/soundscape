import { useSyncExternalStore } from "react";
import type { Layout } from "./art";
import type { TuneSection } from "./Backdrop";
import type { Param } from "./params";

/**
 * TRIAL (2026-12-03), likely to be reverted: the landing page and the song pages swap their covers' placement (Tune →
 * Covers, on both pages; on by default). The landing page's cover sits as a song page's did (wide windows: centred, as
 * tall as the window, its edge bleed and side tint on both sides; upright screens: across the window's top, fading on
 * down), and a song page's fills the window as the landing page's did. The moves between them, the fog's settings and
 * everything else stay as they were. Remembered in this browser. To drop it: delete this file and the lines marked
 * "cover swap trial" (song-top.ts sceneLayout, landing/settings.ts landingScene, backdrops/Backdrop.tsx songScene and
 * savedSongScene, backdrops/Stage.tsx startMove and calm, backdrops/variants.tsx thaw, the build's edges and the hold's
 * pace, landing/Landing.tsx, SongView.tsx).
 */
export const COVER_SWAP_STORE = "soundscape.coverSwap";
const DEFAULT_SWAP = true;

/** Swapped, as saved in this browser (on, if nothing's saved or it can't be read). */
export function readCoverSwap(): boolean {
  try {
    const v = localStorage.getItem(COVER_SWAP_STORE);
    return v === null ? DEFAULT_SWAP : v === "1";
  } catch {
    return DEFAULT_SWAP;
  }
}

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function setCoverSwap(on: boolean) {
  try {
    localStorage.setItem(COVER_SWAP_STORE, on ? "1" : "0");
  } catch {
    // Blocked storage: for this page only.
  }
  for (const l of listeners) l();
}

/** The landing page's cover layout, swapped or as it was. */
export const landingLayout = (swap: boolean): Layout => (swap ? "centred" : "fill");

const COVER_SWAP_PARAM: Param = { key: "coverSwap", label: "Landing centred, song pages full (off: as before)", min: 0, max: 1, step: 1, value: DEFAULT_SWAP ? 1 : 0 };

/** Whether the covers are swapped (the pages re-lay their backdrops as it's switched), and Tune's section for it. */
export function useCoverSwap(): { swap: boolean; section: TuneSection } {
  const swap = useSyncExternalStore(subscribe, readCoverSwap, () => DEFAULT_SWAP);
  return {
    swap,
    section: { title: "Covers", specs: [COVER_SWAP_PARAM], values: { coverSwap: swap ? 1 : 0 }, onParam: (_, v) => setCoverSwap(v === 1), onReset: () => setCoverSwap(DEFAULT_SWAP) },
  };
}

/** Which of a cover's sides melt into the blurred margin round it. */
export type Sides = { l: boolean; r: boolean; t: boolean; b: boolean };

/**
 * The landing page's cover edges (the user's, 2026-12-03: "too rigid ... make it feel more extending out and
 * continuous"): only the sides that face the open window melt into the blurred margin (wide windows: left and right, its
 * top and foot being the window's; upright screens: its foot, its sides being off screen), over this share of the
 * cover's side, eased in, so the picture seems to carry on out into the window. None for a cover filling the window.
 */
export const LANDING_SOFT = 0.33;
export const landingSides = (f: { wide: boolean; fill: boolean }): Sides | null => (f.fill ? null : f.wide ? { l: true, r: true, t: false, b: false } : { l: false, r: false, t: false, b: true });
