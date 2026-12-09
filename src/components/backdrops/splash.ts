import type { Param } from "./params";

/**
 * The splash (docs/plans/2026-12-07-splash-design.md; the user's, 2026-12-07: "full width water coming down from the top
 * washing away the fog and droplets. after that, the fog creep back in through time"). A quick burst of 💧 taps or a very
 * hard shake sends a sheet of water down the whole window: its front comes down unevenly, the fog and every droplet go
 * where it has passed, the water drains away, and the fog comes back evenly over "Fog returns after a splash".
 *
 * The water itself is simulated (splash-sim.ts). The front's shape here is the glass's wash where that can't run (no
 * WebGL2): the fog is still washed away in a front like the water's, unseen.
 */

/** Tune → Splash (dev only), saved in this browser; the defaults are what ships (the user's, 2026-12-09). */
export const SPLASH_STORE = "soundscape.splash";

export const SPLASH_PARAMS: Param[] = [
  { key: "on", label: "Splash", min: 0, max: 1, step: 1, value: 1 },
  { key: "clicks", label: "💧 taps for a splash", min: 2, max: 6, step: 1, value: 6, when: "on" },
  { key: "within", label: "…within", min: 0.5, max: 3, step: 0.1, value: 1.2, unit: "s", when: "on" },
  { key: "shake", label: "Shake for a splash", min: 20, max: 60, step: 1, value: 36, unit: "m/s²", when: "on" },
  { key: "secs", label: "Water crossing", min: 0.4, max: 5, step: 0.05, value: 1.5, unit: "s", when: "on" },
  { key: "drain", label: "Water runs off in", min: 0.5, max: 5, step: 0.1, value: 2, unit: "s", when: "on" },
  { key: "back", label: "Fog returns after a splash", min: 10, max: 180, step: 1, value: 60, unit: "s", when: "on" },
  { key: "lobe", label: "Front's lobes", min: 0, max: 600, step: 10, value: 200, unit: "px", when: "on" },
  { key: "uneven", label: "Front's unevenness", min: 0, max: 1, step: 0.05, value: 0.5, when: "on" },
  { key: "bend", label: "Bending", min: 0, max: 12, step: 0.1, value: 4, when: "on" },
  { key: "highlights", label: "Highlights", min: 0, max: 6, step: 0.05, value: 0, when: "on" },
  { key: "foam", label: "Foam", min: 0, max: 1, step: 0.05, value: 0, when: "on" },
];

export type SplashTune = {
  on: number;
  clicks: number;
  within: number;
  shake: number;
  secs: number;
  drain: number;
  back: number;
  lobe: number;
  uneven: number;
  bend: number;
  highlights: number;
  foam: number;
};

export const SPLASH_DEFAULTS = Object.fromEntries(SPLASH_PARAMS.map((p) => [p.key, p.value])) as SplashTune;

/** Saved settings (JSON or an object) over the defaults, each kept to its slider's range; anything else ignored. */
export function readSplash(saved: unknown): SplashTune {
  let o: Record<string, unknown> = {};
  try {
    const v = typeof saved === "string" ? JSON.parse(saved) : saved;
    if (v && typeof v === "object") o = v as Record<string, unknown>;
  } catch {
    // Not JSON: the defaults.
  }
  const out = { ...SPLASH_DEFAULTS };
  for (const p of SPLASH_PARAMS) {
    const v = o[p.key];
    if (typeof v === "number" && Number.isFinite(v)) out[p.key as keyof SplashTune] = Math.min(p.max, Math.max(p.min, v));
  }
  return out;
}

/** The settings as saved in this browser, read as a splash starts (the defaults on a server or with storage blocked). */
export function savedSplash(): SplashTune {
  try {
    return readSplash(localStorage.getItem(SPLASH_STORE));
  } catch {
    return SPLASH_DEFAULTS;
  }
}

/** 💧 taps so far in a burst (ms). */
export type Burst = { taps: number[] };

/**
 * One 💧 tap at `now` ms: whether it sets off a splash. The `clicks`-th tap no more than `within` s after the first does;
 * a burst that runs out of time starts again from this tap, and after a splash the count starts again. The taps before
 * drop as usual (nothing is held back to see if more follow).
 */
export function burstTick(state: Burst | null, now: number, t: Pick<SplashTune, "clicks" | "within">): { state: Burst; splash: boolean } {
  let taps = state?.taps ?? [];
  if (taps.length && now - taps[0] > t.within * 1000) taps = [];
  taps = [...taps, now];
  if (taps.length >= t.clicks) return { state: { taps: [] }, splash: true };
  return { state: { taps }, splash: false };
}

/** The front's proportions, shares of the window's height: where it is as it comes in; its most lag at full unevenness. */
export const FRONT = { start: 0.04, lagMax: 0.16 } as const;

/** The narrowest the front's lobes get, CSS px ("Front's lobes" goes down to 0). */
export const LOBE_MIN = 10;
export const lobeOf = (lobe: number) => Math.max(LOBE_MIN, lobe);

/**
 * The water's run-off (the user, 2026-12-08: "when i set water crossing to 1.5s and water runs off in 5.0s. the whole
 * splash lasts less than the total 6.5s"), planned so the last of it is off the glass at `secs` + `drain`. The water
 * runs off by itself once the pour stops: water thick enough to see is off the glass about `tail` crossing times later
 * (measured), so the pour stops then. Before that it dies down slowly to `low` (a thinner sheet hardly shows) over a
 * long run-off, so the water keeps coming, and over `taper` crossings at the end. It pours for `pourMin` crossings at
 * least (the front still washes the whole window). Water too thin to run is left as a film that dries over the
 * run-off's last part (`dryFor` of it), all of it by the end, and whatever is left fades to the washed glass over the
 * last moment (`fade` s at most).
 */
export const RUN_OFF = { tail: 0.5, pourMin: 0.6, pourFull: 0.7, taper: 0.3, low: 0.5, dryFor: 0.3, fade: 0.3 } as const;

export type RunOff = { end: number; pourFull: number; taperFrom: number; low: number; pourEnd: number; dryFrom: number; dryPeak: number; fade: number };

export function runOff(secs: number, drain: number): RunOff {
  const R = RUN_OFF;
  const end = secs + drain;
  const pourEnd = Math.max(R.pourMin * secs, end - R.tail * secs);
  const taperFrom = Math.max(0, pourEnd - R.taper * secs);
  const pourFull = Math.min(R.pourFull * secs, taperFrom);
  // (dying down all the way to `low` only over a crossing or more)
  const low = 1 - (1 - R.low) * Math.min(1, (taperFrom - pourFull) / secs);
  const dryFrom = Math.max(secs, pourEnd, end - R.dryFor * drain);
  return { end, pourFull, taperFrom, low, pourEnd, dryFrom, dryPeak: 0.8 / (end - dryFrom), fade: Math.min(R.fade, 0.3 * drain) };
}

/** How much is still pouring in `t` s after the splash began, 1 … 0. */
export function pourAt(r: RunOff, t: number) {
  if (t <= r.pourFull) return 1;
  if (t <= r.taperFrom) return 1 - ((1 - r.low) * (t - r.pourFull)) / Math.max(1e-3, r.taperFrom - r.pourFull);
  return Math.max(0, r.low * (1 - (t - r.taperFrom) / Math.max(1e-3, r.pourEnd - r.taperFrom)));
}

/** How fast water too thin to run dries, `t` s in (thickness, in cells' units, a second): none until the run-off's last part. */
export const dryAt = (r: RunOff, t: number) => (t <= r.dryFrom ? 0 : r.dryPeak * Math.min(1, (t - r.dryFrom) / Math.max(1e-3, r.end - r.dryFrom)));

/** How much the water shows, `t` s in: 1, fading to the washed glass over the last moment. */
export const fadeAt = (r: RunOff, t: number) => Math.min(1, Math.max(0, (r.end - t) / r.fade));

/** A splash's front: four phases from its seed (each splash comes down differently). */
export function frontShape(seed: number): [number, number, number, number] {
  let s = seed >>> 0 || 1;
  const next = () => {
    // mulberry32
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  return [next(), next(), next(), next()].map((v) => v * Math.PI * 2) as [number, number, number, number];
}

/**
 * How far behind the front's leading fingers it is at window x (CSS px), 0 … `uneven` × FRONT.lagMax × H: broad lobes
 * about `lobe` px apart (two waves, so they don't repeat evenly), and narrow fingers running ahead of them.
 */
export function frontLag(x: number, ph: readonly number[], lobe: number, uneven: number, H: number) {
  const tau = Math.PI * 2;
  lobe = lobeOf(lobe);
  const broad = 0.6 * Math.sin((tau * x) / lobe + ph[0]) + 0.4 * Math.sin((tau * x) / (1.73 * lobe) + ph[1]);
  const finger = (0.5 + 0.5 * Math.sin((tau * x) / (0.29 * lobe) + ph[2])) ** 8 * (0.5 + 0.5 * Math.sin((tau * x) / (0.53 * lobe) + ph[3]));
  const n = Math.min(1, Math.max(0, 0.55 + 0.45 * broad - 0.6 * finger));
  return uneven * FRONT.lagMax * H * n;
}

/**
 * Where the front is at window x (CSS px from the top) `t` s after the splash began, on a window `H` CSS px tall. It
 * comes in just below the top, speeds up as it falls (0.3u + 0.7u², u = t / secs), its lobes and fingers drawing out as
 * it goes, and its last point leaves the bottom at `secs`.
 */
export function frontY(x: number, t: number, ph: readonly number[], H: number, s: Pick<SplashTune, "secs" | "lobe" | "uneven">) {
  const u = Math.max(0, t / s.secs);
  const L = s.uneven * FRONT.lagMax * H;
  const lead = H * FRONT.start + (H + L - H * FRONT.start) * (0.3 * u + 0.7 * u * u);
  return lead - frontLag(x, ph, s.lobe, s.uneven, H) * (0.3 + 0.7 * Math.min(1, u));
}

/** The film's top edge as it drains (CSS px from the top): whole until a third of the crossing, then running down to leave
 * the bottom (past the last of the front) at secs + drain, speeding up as it goes. */
export function drainTop(t: number, H: number, s: Pick<SplashTune, "secs" | "drain" | "uneven">) {
  const from = s.secs * 0.35;
  const end = s.secs + s.drain;
  if (t <= from) return 0;
  const k = Math.min(1, (t - from) / (end - from));
  return H * (1 + s.uneven * FRONT.lagMax) * k ** 1.6;
}

/** Whether the water has all gone `t` s after the splash began. */
export const waterGone = (t: number, s: Pick<SplashTune, "secs" | "drain">) => t >= s.secs + s.drain;

/** How strongly the wash still shows `since` s after the front left the bottom: evenly down to nothing over `back` s. */
export const washStrength = (since: number, back: number) => Math.min(1, Math.max(0, 1 - since / back));

/** With reduced motion: the glass clears over 400 ms, `t` s after the splash began (no water). */
export const REDUCED_CLEAR_S = 0.4;
export const washRamp = (t: number) => Math.min(1, Math.max(0, t / REDUCED_CLEAR_S));
