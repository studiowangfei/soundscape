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

/**
 * TRIAL (2026-12-04), within the swap: on upright screens (phones, iPads held upright) the landing page's cover in the
 * middle of the window, as wide as it, its edge bleed and its colours above and below (the user's: "try centering it as
 * fit with edge bleed etc. at top and bottom"), not across the window's top (Tune → Covers; off by default since
 * 2026-12-10, the user's, after shipping on from 2026-12-07). To drop it:
 * this, readCoverMiddle and the "middle" layout (art.ts coverFrame, edgeBleed, zoomOrigin; stage-model.ts Kind).
 */
export const COVER_MIDDLE_STORE = "soundscape.coverMiddle";
const DEFAULT_MIDDLE = false;

const readSwitch = (key: string, fallback: boolean) => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
};

/** Swapped, as saved in this browser (on, if nothing's saved or it can't be read). */
export const readCoverSwap = (): boolean => readSwitch(COVER_SWAP_STORE, DEFAULT_SWAP);
/** The landing page's cover in the middle on upright screens, as saved in this browser (off, if nothing's saved). */
export const readCoverMiddle = (): boolean => readSwitch(COVER_MIDDLE_STORE, DEFAULT_MIDDLE);

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function setSwitch(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    // Blocked storage: for this page only.
  }
  for (const l of listeners) l();
}

/** The landing page's cover layout: swapped, in the middle (upright screens too) or not; or as it was. */
export const landingLayout = (swap: boolean, middle: boolean): Layout => (swap ? (middle ? "middle" : "centred") : "fill");

const COVER_SWAP_PARAM: Param = { key: "coverSwap", label: "Landing centred, song pages full (off: as before)", min: 0, max: 1, step: 1, value: DEFAULT_SWAP ? 1 : 0 };
const COVER_MIDDLE_PARAM: Param = { key: "coverMiddle", label: "Phones: landing cover in the middle (off: across the top)", min: 0, max: 1, step: 1, value: DEFAULT_MIDDLE ? 1 : 0, when: "coverSwap" };

/** Whether the covers are swapped and where the landing page's goes (the pages re-lay their backdrops as they're
 * switched), and Tune's section for them. */
export function useCoverSwap(): { swap: boolean; middle: boolean; section: TuneSection } {
  const swap = useSyncExternalStore(subscribe, readCoverSwap, () => DEFAULT_SWAP);
  const middle = useSyncExternalStore(subscribe, readCoverMiddle, () => DEFAULT_MIDDLE);
  return {
    swap,
    middle,
    section: {
      title: "Covers",
      specs: [COVER_SWAP_PARAM, COVER_MIDDLE_PARAM],
      values: { coverSwap: swap ? 1 : 0, coverMiddle: middle ? 1 : 0 },
      onParam: (k, v) => setSwitch(k === "coverMiddle" ? COVER_MIDDLE_STORE : COVER_SWAP_STORE, v === 1),
      onReset: () => {
        setSwitch(COVER_SWAP_STORE, DEFAULT_SWAP);
        setSwitch(COVER_MIDDLE_STORE, DEFAULT_MIDDLE);
      },
    },
  };
}

/** Which of a cover's sides melt into the blurred margin round it. */
export type Sides = { l: boolean; r: boolean; t: boolean; b: boolean };

/**
 * The landing page's cover edges (the user's, 2026-12-03: "too rigid ... make it feel more extending out and
 * continuous"): only the sides that face the open window melt into the blurred margin (wide windows: left and right, its
 * top and foot being the window's; upright screens: its foot, its sides being off screen, or its top and foot when it's
 * in the middle), over this share of the cover's side, eased in, so the picture seems to carry on out into the window.
 * None for a cover filling the window.
 */
export const LANDING_SOFT = 0.33;
export const landingSides = (f: { wide: boolean; fill: boolean; centred?: true }): Sides | null =>
  f.fill ? null : f.wide ? { l: true, r: true, t: false, b: false } : { l: false, r: false, t: !!f.centred, b: true };
