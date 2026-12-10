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
  { key: "clicks", label: "💧 taps for a splash", min: 2, max: 6, step: 1, value: 5, when: "on" },
  { key: "within", label: "…within", min: 0.5, max: 3, step: 0.1, value: 1.5, unit: "s", when: "on" },
  { key: "shake", label: "Shake for a splash", min: 20, max: 60, step: 1, value: 32, unit: "m/s²", when: "on" },
  { key: "secs", label: "Water crossing", min: 0.4, max: 5, step: 0.05, value: 1.5, unit: "s", when: "on" },
  { key: "drain", label: "Water runs off in", min: 0.5, max: 5, step: 0.1, value: 2.5, unit: "s", when: "on" },
  { key: "back", label: "Fog returns after a splash", min: 10, max: 180, step: 1, value: 60, unit: "s", when: "on" },
  { key: "lobe", label: "Front's lobes", min: 0, max: 600, step: 10, value: 200, unit: "px", when: "on" },
  { key: "uneven", label: "Front's unevenness", min: 0, max: 1, step: 0.05, value: 0.5, when: "on" },
  { key: "bend", label: "Bending", min: 0, max: 12, step: 0.1, value: 5, when: "on" },
  { key: "highlights", label: "Highlights", min: 0, max: 6, step: 0.05, value: 0.3, when: "on" },
  { key: "foam", label: "Foam", min: 0, max: 1, step: 0.05, value: 0, when: "on" },
  { key: "linger", label: "Last streams linger", min: 0, max: 8, step: 0.5, value: 5, when: "on" },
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
  linger: number;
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
 * splash lasts less than the total 6.5s"), planned so the last of it is off the glass at `secs` + `drain`.
 *
 * It pours in full until the front has nearly crossed (`pourFull` crossings), for `pourMin` crossings at least (the
 * front still washes the whole window). Then it dies down the way water runs off a window (the user, 2026-12-09: "most
 * of the amount of the water coming down quickly in the beginning and then towards the end there's just a small amount
 * of water coming down more slowly"): quickly at first (to about a third every `fall` crossings, or every quarter of the
 * time it has), down to a trickle (`trickle` of it, less and less as it goes: its streams stop one by one, the thinnest
 * first) that keeps coming until the pour stops, in streams (pourWidth, pourDepth, pourStreams); thin water runs far
 * slower than thick (about h²), so the sheet runs off quickly and the streams come down slowly. (Before, the pour stayed in full until it stopped: the whole sheet ran off
 * in the last moment.)
 *
 * The pour stops early enough for its last streams to run off before the end: `tail` crossings and the fade before it,
 * `tailLong` for a long run-off (measured: there the last streams run on bare glass, quicker than through what's left
 * of the sheet in a short one; since the streams keep to themselves, 2026-12-09, they need a little longer, 0.35 rather
 * than 0.2). Water too thin to run is left as a film
 * that dries over the run-off's last part (`dryFor` of it), all of it by the end, and whatever is left fades to the
 * washed glass over the last moment (`fade` s at most). For the trickle's last part (`last` of it, from `lastFrom`) only
 * its last few streams still pour (lastCount, keepAt), and they linger (slowAt, lastColumns).
 */
export const RUN_OFF = { tail: 0.45, tailLong: 0.35, pourMin: 0.6, pourFull: 0.85, fall: 0.3, trickle: 0.25, dryFor: 0.3, fade: 0.3, last: 0.35 } as const;

export type RunOff = {
  end: number;
  pourFull: number;
  pourEnd: number;
  fall: number;
  dryFrom: number;
  dryPeak: number;
  fade: number;
  lastFrom: number;
  slowFrom: number;
  slowFor: number;
  slowRoom: number;
};

export function runOff(secs: number, drain: number): RunOff {
  const R = RUN_OFF;
  const end = secs + drain;
  const fade = Math.min(R.fade, 0.3 * drain);
  // (tailLong from a run-off of 3.3 crossings, from tail at 2)
  const tail = R.tail - (R.tail - R.tailLong) * Math.min(1, Math.max(0, (drain / secs - 2) / 1.3));
  const pourEnd = Math.max(R.pourMin * secs, end - fade - tail * secs);
  const pourFull = Math.min(R.pourFull * secs, pourEnd);
  const fall = Math.max(1e-3, Math.min(R.fall * secs, 0.25 * (pourEnd - pourFull)));
  const dryFrom = Math.max(secs, pourEnd, end - R.dryFor * drain);
  const lastFrom = pourEnd - R.last * (pourEnd - pourFull);
  // (lingering: once the last streams pour alone and the front is down, over 0.3 crossings; none on a run-off of half a
  // crossing or less, all of it from 0.8)
  const slowRoom = Math.min(1, Math.max(0, Math.round(((drain / secs - 0.5) / 0.3) * 1e6) / 1e6));
  return { end, pourFull, pourEnd, fall, dryFrom, dryPeak: 0.8 / (end - dryFrom), fade, lastFrom, slowFrom: Math.max(lastFrom, secs), slowFor: 0.3 * secs, slowRoom };
}

/**
 * How far the glass holds back the last streams, `t` s in, 0 … 1 (times Tune → Splash → Last streams linger, more drag,
 * along their paths only: lastColumns): the user, 2026-12-09: "in reality you will mostly see couple streams going
 * slowly and lingering in the end of a splash". They creep down the glass, keeping their shape, while the rest runs off.
 * Only once they pour alone and the front is down (it would hold the sheet back), and only where the run-off has time.
 */
export const slowAt = (r: RunOff, t: number) => r.slowRoom * Math.min(1, Math.max(0, (t - r.slowFrom) / r.slowFor));

/** How much is still pouring in `t` s after the splash began, 1 … 0: in full, then dying down quickly to a trickle. */
export function pourAt(r: RunOff, t: number) {
  if (t >= r.pourEnd) return 0;
  if (t <= r.pourFull) return 1;
  const trickle = RUN_OFF.trickle * (1 - (t - r.pourFull) / (r.pourEnd - r.pourFull)) ** 0.5;
  return trickle + (1 - trickle) * Math.exp(-(t - r.pourFull) / r.fall);
}

/** As it dies down (`f` of it still pouring), the share of the top's width it still pours along: all of it in full, a
 * few streams narrowing at the end (the last of a bucket doesn't come evenly), none once it's stopped. */
export const pourWidth = (f: number) => (f >= 1 ? 1 : f <= 0 ? 0 : 0.1 + 0.9 * f ** 0.6);

/** … and how deep it pours in there, a share of the full pour: thinner, but still enough to see. */
export const pourDepth = (f: number) => 0.65 + 0.35 * Math.min(1, Math.max(0, f));

/**
 * The streams it dies down to (the user, 2026-12-09: "i do like the streams, but i want more variance of widths among the
 * streams, most of them should be narrower"): a place for one every `gap` CSS px or so along the top, each with its own
 * strength, most weak and a few strong (a Pareto's tail, `alpha`, up to `max` times the weakest). As it dies down all of
 * them narrow together, in proportion, and each stops once it would be narrower than `min` px (the weakest first): many
 * thin streams and a few wide ones, then a few thin ones at the end. They wander a little (`wander` px) as they come.
 * The narrower, the shallower (a thin stream on a window carries less and runs slower): `thin` of the pour's depth at
 * the narrowest, all of it from `full` px wide. At the very end only the strongest few pour, one every `lastPer` px of
 * the window's width (lastCount), narrowed to rivulets (at most `lastW` px), `lastD` of the pour's depth (a rivulet
 * carrying the last of it is thick: about the sheet's depth). (Before, one noise's high places poured: three or four streams, most of
 * them 50–150 px wide and one of 300–450; and along less of the top than planned, so as many streams pouring along all
 * of it, as deep, brought more water than before.)
 */
export const STREAMS = { gap: 28, min: 8, alpha: 0.9, max: 30, wander: 8, thin: 0.6, full: 48, lastPer: 480, lastW: 22, lastD: 1.5 } as const;

/** A stream's place along the top (CSS px), its strength (1 … STREAMS.max) and its wander's phase. */
export type PourStream = { x: number; c: number; ph: number };

/** A splash's streams, along a window `W` CSS px wide. */
export function pourStreams(W: number, seed: number): PourStream[] {
  const next = mulberry32((seed ^ 0x5eed) >>> 0);
  const n = Math.max(3, Math.round(W / STREAMS.gap));
  const cut = 1 - STREAMS.max ** -STREAMS.alpha;
  return Array.from({ length: n }, (_, i) => ({
    x: ((i + 0.15 + 0.7 * next()) * W) / n,
    c: (1 - next() * cut) ** (-1 / STREAMS.alpha),
    ph: next() * Math.PI * 2,
  }));
}

/** The share of the top the streams pour along at `g` px for the weakest (their places as they start, where they overlap once). */
function streamShare(ss: readonly PourStream[], W: number, g: number) {
  const iv = ss.filter((s) => s.c * g >= STREAMS.min).map((s) => [s.x - (s.c * g) / 2, s.x + (s.c * g) / 2]).sort((a, b) => a[0] - b[0]);
  let tot = 0;
  let e = 0;
  for (const [a, b] of iv) {
    const lo = Math.max(a, e, 0);
    const hi = Math.min(b, W);
    if (hi > lo) tot += hi - lo;
    e = Math.max(e, b);
  }
  return tot / W;
}

/** A stream's middle `t` s in (CSS px): where it starts, wandering a little. */
export const streamX = (s: PourStream, t: number) =>
  s.x + STREAMS.wander * (0.6 * Math.sin(2 * Math.PI * 0.3 * t + s.ph) + 0.4 * Math.sin(2 * Math.PI * 0.71 * t + 2.3 * s.ph));

/** How many streams pour at the very end: a couple (3 on a desktop, 1 on a phone). */
export const lastCount = (W: number) => Math.max(1, Math.round(W / STREAMS.lastPer));

/** The `n` strongest streams: the last to stop. */
export const lastStreams = (ss: readonly PourStream[], n: number) => [...ss].sort((a, b) => b.c - a.c).slice(0, n);

/** How far it has come down to its last streams, `t` s in, 0 … 1: from the trickle's middle to lastFrom. */
export function lastAt(r: RunOff, t: number) {
  const mid = r.pourFull + 0.5 * (r.pourEnd - r.pourFull);
  return Math.min(1, Math.max(0, (t - mid) / (r.lastFrom - mid)));
}

/**
 * How many of a splash's `total` streams may still pour `t` s in: all of them until the trickle's middle, then fewer
 * and fewer (the weakest stop), down to its last `n` from lastFrom.
 */
export function keepAt(r: RunOff, t: number, total: number, n: number) {
  const k = lastAt(r, t);
  return k <= 0 ? total : k >= 1 ? n : Math.ceil(total - (total - n) * k);
}

/**
 * Where the glass holds the last streams back (lingering): along each one's path, wherever it wanders, as wide as it
 * pours once it's alone (its middle and half-width, CSS px).
 */
export function lastColumns(ss: readonly PourStream[], W: number, r: RunOff) {
  const n = lastCount(W);
  const solo = pourStreamsAt(ss, W, pourAt(r, r.lastFrom), r.lastFrom, n, 1);
  return lastStreams(ss, n).map((l) => {
    const q = solo.find((s) => Math.abs(s.x - streamX(l, r.lastFrom)) < 1e-9);
    return { x: l.x, half: (q ? q.w : STREAMS.min) / 2 + STREAMS.wander + 6 };
  });
}

/**
 * Where the streams pour, `t` s in, as it dies down (`f` of it still pouring): each one's middle (CSS px), width and
 * depth (a share of the pour's), so that together they pour along pourWidth(f) of the top, only the `keep` strongest of
 * them if fewer may (keepAt), narrowing to rivulets as it comes down to its last ones (`last`, lastAt). (How wide they
 * are is worked out from where they start, so that as `f` falls they only stop, never start again.)
 */
export function pourStreamsAt(ss: readonly PourStream[], W: number, f: number, t: number, keep = Infinity, last = 0): { x: number; w: number; d: number }[] {
  const want = pourWidth(f);
  if (want <= 0) return [];
  let lo = 0;
  let hi = 2 * W;
  for (let k = 0; k < 40; k++) {
    const g = (lo + hi) / 2;
    if (streamShare(ss, W, g) < want) lo = g;
    else hi = g;
  }
  const { min, thin, full, lastW, lastD } = STREAMS;
  let on = ss.filter((s) => s.c * hi >= min);
  if (on.length > keep) {
    const cut = lastStreams(on, keep);
    on = on.filter((s) => cut.includes(s));
  }
  return on.map((s) => {
    const w0 = s.c * hi;
    const d0 = thin + (1 - thin) * Math.sqrt(Math.min(1, (w0 - min) / (full - min)));
    return { x: streamX(s, t), w: w0 + (Math.min(w0, lastW) - w0) * last, d: d0 + (lastD - d0) * last };
  });
}

/** How fast water too thin to run dries, `t` s in (thickness, in cells' units, a second): none until the run-off's last part. */
export const dryAt = (r: RunOff, t: number) => (t <= r.dryFrom ? 0 : r.dryPeak * Math.min(1, (t - r.dryFrom) / Math.max(1e-3, r.end - r.dryFrom)));

/** How much the water shows, `t` s in: 1, fading to the washed glass over the last moment. */
export const fadeAt = (r: RunOff, t: number) => Math.min(1, Math.max(0, (r.end - t) / r.fade));

/** A splash's front: four phases from its seed (each splash comes down differently). */
export function frontShape(seed: number): [number, number, number, number] {
  const next = mulberry32(seed);
  return [next(), next(), next(), next()].map((v) => v * Math.PI * 2) as [number, number, number, number];
}

/** Numbers 0 … 1 from a seed, the same each time (mulberry32). */
function mulberry32(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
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
