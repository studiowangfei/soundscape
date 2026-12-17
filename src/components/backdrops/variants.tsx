"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { beadBox, beadsCarry, toBeads, trailStrip, type BeadBox } from "./beads";
import { drawBlurred } from "./canvas-blur";
import { backdropSize, BG, softCut, centredDropScale, coverFrame, edgeBleed, fillDropScale, fitCanvas, freeCanvases, freeWhenGone, holdTransform, paneScale, pushInAnimation, rgb, sampleSquare, zoomAt, zoomOrigin, type Layout, type LoadedArt, type Song } from "./art";
import { coarseNow, phoneNow, wideNow } from "../env";
import { claim, giveBack, HOLD_MS, HOLD_SLOP, release, FOG_PLAYED } from "../gesture";
import { haptic } from "../haptics";
import { landingDrift } from "../landing/drift-trial";
import { LANDING_SOFT, landingSides, type Sides } from "./cover-swap-trial";
import { touchIntent, type TouchPoint } from "../paging";
import { dripAt, dripFront, dripProgress, dripSpot, dripStretch, newDrip, newFall, oneInThree, pathDrops, inRunsWay, segmentDistance, showsToRun, sweepRadii, TRAIL_SOFT, trailHalf, trailTop, wipedAway, type Drip } from "./drip";
import { marksNear, SHOWS_FROM } from "./fading";
import { frontY, REDUCED_CLEAR_S, savedSplash, washRamp, washStrength, waterGone, frontShape, type SplashTune } from "./splash";
import { createWaterSim, type WaterSim } from "./splash-sim";
import { createFogRenderer } from "./fog-client";
import { slicer } from "./slicer";
import type { FogResult } from "./fog-job";
import { dropPainter, dropsTouch, fillParams, fogDrops, glassSeed, lensDrops, mistBlur, thickened, type Push } from "./fog-render";
import { LENS_MOVE_PX, lensReach, lensShift, LENS_STEP, PLACE } from "./refraction";
import { createRefraction } from "./refraction-client";
import { glassAlpha, keepDrop } from "./glass-edge";
import { paintTint, tintCanvas, tintColours, tintGeometry, TINT_STEP } from "./side-tint";
import { frameDraw, ticker } from "./ticker";
import { fog, fogNow } from "./fog-clock";
import { FOG_FONTS, type Params } from "./params";
import { onPane, touchesZone, WORDMARK, WORDMARK_FAMILY, WORDMARK_PHONE, wordmarkSpot } from "../landing/wordmark-place";

/** Every style gets the loaded artwork, its tunable settings (see params.ts) and the song. */
export type V = { art: LoadedArt; p: Params; song: Song };

// ── 7. Fog ──────────────────────────────────────────────────────────────────────────────────────────
/**
 * The cover behind a pane fogged with condensation (mist, lensing droplets, drip trails; see fog-render.ts), over
 * the crisp dimmed cover. Click and drag across it to wipe the fog away; optionally it creeps back. Wipes live in
 * their own mask, so changing fog settings keeps what's been wiped. While a song is shown the pane slowly fogs up
 * further, and now and then a droplet runs down on its own, leaving a trail. A song changing in place (the landing
 * page) changes only the scene behind the glass: wipes, trails, drops and the thickening all carry on. While `hold` is
 * on, a new cover is made but waits to go up until it's released (the landing wheel hasn't reached its song yet).
 * Each song has its own pane of glass, its droplets and trails falling differently (the same on every visit); `seed`
 * gives a fixed pane instead (the landing page's one window, whatever song is behind it). `wordmark`: the app's name
 * wiped out of the fog where the landing page has it (landing/wordmark-place.ts), in place of any writing, the fog
 * never coming back over it.
 */
/**
 * What the backdrop stage asks of a fog pane when the cover moves to another page: the cover as seen through the mist
 * right now (no droplets, writing or wipes: those are the window's), the whole pane unfaded (the cover square, `cover`
 * px, with its `pad`-px edge bleed round it), and how thick the fog has got (its thick pane's share × Thickest fog),
 * for the next pane to start at.
 */
export type FogHandle = {
  misted: () => { canvas: HTMLCanvasElement; cover: number; pad: number; thickness: number } | null;
  /** The side tint as painted (side-tint.ts tintCanvas: the whole window, one px every TINT_STEP CSS px, unpushed), or
   * null where there's none. */
  tint: () => HTMLCanvasElement | null;
  /** Lets one of the biggest droplets showing fall off the bottom now (the landing page's 💧); false if none could. From
   * then on the glass keeps a few big droplets condensing back (see condense). */
  drip: () => boolean;
  /** Sends the splash down the glass now (splash.ts); false if one's water is still on it or it's off in Tune. */
  splash: () => boolean;
  /** Whether a splash's water is on the glass now (💧 taps and shakes do nothing meanwhile). */
  busy: () => boolean;
};

/** Droplets condensed on the glass since it was built (see condense): their layout index starts here. */
const GROWN_BASE = 1_000_000;
/** How long a condensing droplet takes to grow to its size, ms. */
const GROW_MS = 2500;
/** How many big droplets the glass keeps for the 💧 once it has been used (see condense). */
const STOCK = 4;

/** The t at which smoothstep(t) = x (0…1), by halving. */
function unsmooth(x: number) {
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const t = (lo + hi) / 2;
    if (t * t * (3 - 2 * t) < x) lo = t;
    else hi = t;
  }
  return (lo + hi) / 2;
}

export function Fog({ art, p, song, layout = "beside", hold = false, seed, onReady, handleRef, startThick = 0, clockFrom, wordmark = false }: V & { layout?: Layout; hold?: boolean; seed?: number; onReady?: () => void; handleRef?: { current: FogHandle | null }; startThick?: number; clockFrom?: () => number; wordmark?: boolean }) {
  // Told once, when the first build is on screen (the backdrop stage waits for it before showing this pane).
  const readyRef = useRef(onReady);
  useEffect(() => {
    readyRef.current = onReady;
  });
  const announced = useRef(false);
  const pane = useMemo(() => seed ?? glassSeed(`${song.artist}\n${song.title}`), [seed, song.artist, song.title]);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const fogRef = useRef<HTMLCanvasElement>(null);
  // The glass as it was, fading out over a slow change as the fog canvas fades in with it (see composeSlow).
  const easeRef = useRef<HTMLCanvasElement>(null);
  // The droplets on the glass, at the screen's px over the part of the pane the window shows (beads.ts): the fog canvas
  // has the mist, rendered coarser (soft anyway), and this one, over it, the droplets, sharp. The same wipes, trails and
  // writing cut through both.
  const beadsRef = useRef<HTMLCanvasElement>(null);
  const beadsMade = useRef<unknown[]>([]); // what the droplets' canvas was last drawn from (drawFog)
  // The fog in two parts: the scene as seen through the mist (it moves with the scene: see the zoom loop) and the
  // droplets on the glass, in the droplets' layer's px (they stay put). The thick pane's two are below.
  const sceneSrc = useRef<HTMLCanvasElement | null>(null);
  const lensSrc = useRef<HTMLCanvasElement | null>(null);
  // The droplets showing a picture of the scene are kept out of lensSrc and painted apart, again as the scene pushes in
  // (refraction.ts; Tune → Fog → Droplets follow the zoom): their atlas now (two canvases taking turns, so one being drawn
  // from is never written to; `shown` is the one in use), each one's place, what it was painted for, and the pane it's
  // of (the build's number). `lensPane`: that pane's lenses' farthest reach from the push-in's origin (fog px), its
  // droplets' layer's px per fog px, and its refraction; `lensFresh`: painted again since the droplets' canvas was drawn.
  const lensAtlas = useRef<{ canvases: [HTMLCanvasElement, HTMLCanvasElement]; shown: 0 | 1; places: Int32Array; push: Push; hide: number; pane: number } | null>(null);
  const lensPane = useRef({ id: 0, reach: 0, k: 1, refraction: 1 });
  const lensFresh = useRef(false);
  const lensLag = useRef(16); // how long the last paint took to come back, ms
  const refractor = useRef<ReturnType<typeof createRefraction> | null>(null);
  const swappedGen = useRef(0); // the build now showing (a newer one still on its way holds the droplets' repainting)
  const liveDrops = useRef(p.liveDrops !== 0);
  const liveNow = p.liveDrops !== 0;
  useEffect(() => {
    liveDrops.current = liveNow;
  }, [liveNow]);
  const mask = useRef<FadingLayer | null>(null); // opaque where the fog has been wiped
  const built = useRef(false);
  // Mask layout: cover size and bleed margin in mask px, px per CSS px, where the fog layer fades out at its edges, and
  // the part of it across that's in the window (mask px: the stacked layout crops the cover's sides on phones).
  // `dropFade`: how many of its droplets the glass keeps at a point (glass-edge.ts): all over the cover, thinning out
  // across the bleed round it to none at the pane's edge. `beads`: the droplets' layer (beads.ts), null until built.
  const geom = useRef<{ cover: number; pad: number; q: number; fade: Fade | null; dropFade: Fade | null; view: [number, number] | null; beads: BeadBox | null }>({ cover: 0, pad: 0, q: 1, fade: null, dropFade: null, view: null, beads: null });
  // The finger-written title (or the wordmark): where the fog is cleared, and the water beads left on the glass.
  const writing = useRef<Writing | null>(null);
  // Where the pane lies in the window (CSS px) and its px to a CSS px, and the window's width: for the wordmark; and the
  // wordmark's zone (fog px), where no droplets are.
  const onScreen = useRef<WordmarkPane>({ x: 0, y: 0, k: 1, W: 0 });
  const markZone = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const clearSrc = useRef<HTMLCanvasElement | null>(null); // the clear (unfogged) view, for measuring contrast
  const clearRaw = useRef<HTMLCanvasElement | null>(null); // the same without the pane's edge fade
  // A soft patch of denser fog around the writing, only as strong as needed for the text to read on this cover.
  const haze = useRef<{ layer: HTMLCanvasElement; alpha: number } | null>(null);
  // The wordmark is wiped clean, no film left.
  const clarity = useRef(wordmark ? 1 : p.clarity);
  const textFog = useRef(1); // how much of the writing is still clear (1 → 0 as the fog returns over it)
  const writtenAt = useRef(0);
  const wroteMark = useRef(""); // where the wordmark in `writing` was written for (its pane's size and place)
  // Fogging up: the same pane rendered thicker, faded in over the plain fog (0 → 1) since the pane was first shown.
  const thickSrc = useRef<HTMLCanvasElement | null>(null);
  const thickSpecksSrc = useRef<HTMLCanvasElement | null>(null); // its tiniest droplets, for run trails fogging back over
  const thickLensSrc = useRef<HTMLCanvasElement | null>(null);
  // Fogging up from where the last page's fog had got to (the stage carries it over to the landing page; a song page's
  // starts clear), as a share of this pane's thick pane: so the first build waits for the thick pane too, and the clock
  // starts that far along.
  const startShare = Math.min(1, Math.max(0, startThick / (p.thickMax || 1)));
  const thick = useRef(startShare);
  const thickT0 = useRef(unsmooth(startShare));
  const shownAt = useRef(0);
  // Drops running down on their own. swept: where runs took the droplets off the glass (their trails, the spots they
  // left, the droplets they took along), which stay gone: the fog there is the mist with only its texture (specksSrc,
  // the tiniest droplets) on the glass. clearness: how
  // clear those places still are, a thin film at first, fading as the mist forms again. restDrops: the drops where
  // runs stopped, fading with it (rested: where they are, to repaint them over a new cover). All pinned like the wipe
  // mask; plus the drops running now, on a canvas of their own (dropsRef).
  const swept = useRef<HTMLCanvasElement | null>(null);
  const clearness = useRef<FadingLayer | null>(null);
  const specksSrc = useRef<HTMLCanvasElement | null>(null);
  const restDrops = useRef<FadingLayer | null>(null);
  const rested = useRef<{ d: Drip; at: { x: number; y: number; r: number } }[]>([]);
  const sweptAny = useRef(false); // anything swept yet (skips the pass until then)
  const sweptN = useRef(0); // changes to the swept glass (the droplets' layer is redrawn only when what's on it changes)
  const scratch = useRef<{ cov: HTMLCanvasElement; clr: HTMLCanvasElement; film: HTMLCanvasElement } | null>(null);
  const drips = useRef<Drip[]>([]); // running now (several when runs start closer together than they last)
  const dropsRef = useRef<HTMLCanvasElement>(null);
  const dropsShown = useRef(false); // anything on dropsRef to clear
  const dropsDrawn = useRef<[number, number, number, number][]>([]); // where (its px), to clear just there
  const allDrops = useRef<ReturnType<typeof fogDrops>>([]);
  const gone = useRef(new Set<number>()); // droplets off the glass (runners and those they took), by layout index
  // Droplets condensed since (condense), like fogDrops()'s plus when each began to grow, on a layer of their own drawn
  // over the fog (pinned like the rest of the glass); whether the glass keeps condensing them (once the 💧 is used).
  const grown = useRef<(ReturnType<typeof fogDrops>[number] & { born: number })[]>([]);
  const grownC = useRef<HTMLCanvasElement | null>(null);
  const grownCount = useRef(0);
  const grownN = useRef(0); // repaints of grownC
  const regrow = useRef(false);
  const startRunRef = useRef<(now: number, ask: boolean, at?: { x: number; y: number; reach: number }) => boolean>(() => false);
  // The splash (splash.ts, splash-sim.ts): the wash it leaves on the glass (fog px: opaque where the water has passed,
  // over `base`, how strongly an earlier wash still showed as this one began), how strongly the wash shows now (all of it
  // until the front has left the bottom, then evenly down to nothing), and the splash going on: when it began, its front,
  // its settings, its water (null once drained, or where there's no WebGL) and when its front left the bottom (0: not
  // yet). A layer of its own, not the wipe mask: that fades back ever more slowly (a third still showing at Fog returns),
  // unnoticed on a wipe, minutes of a half-washed cover after a splash.
  const wash = useRef<HTMLCanvasElement | null>(null);
  const washK = useRef(0);
  const washN = useRef(0); // repaints of the wash
  const splashing = useRef<{ t0: number; ph: number[]; tune: SplashTune; reduced: boolean; water: WaterSim | null; waterEnd: number; doneAt: number; base: number; clock: { wake: () => void; stop: () => void } | null } | null>(null);
  const splashRef = useRef<() => boolean>(() => false);
  const splashBusy = useCallback(() => {
    const sp = splashing.current;
    if (!sp) return false;
    const t = (fogNow() - sp.t0) / 1000;
    return sp.reduced ? t < REDUCED_CLEAR_S : !waterGone(t, sp.tune);
  }, []);
  const dropNearRef = useRef<(x: number, y: number, reach: number) => boolean>(() => false);
  const dropLook = useRef({ film: 0.3 });
  // Running drops are painted exactly as their droplets were baked (dropPainter), hazed like the plain and thick fog.
  const painter = useRef<ReturnType<typeof dropPainter> | null>(null);
  const hides = useRef({ base: 0, thick: 0 });
  // The scene's push-in right now (a scale) about (ox, oy) in fog px, and the pane's soft edges (song pages): they're the
  // glass's, so they're laid on after the mist has been drawn pushed in.
  const zoom = useRef({ z: 1, ox: 0, oy: 0, reach: 0 }); // reach: the farthest point on screen from the origin, CSS px
  const pushIn = useRef({ zoom: 0, secs: 0 }); // the push-in now running (zoom 0: held still)
  const wakeText = useRef(() => {}); // restarts the writing's fog-return clock (it sleeps while there's nothing to fog)
  const wakeDrips = useRef(() => {}); // restarts the runs' clock (it sleeps between runs)
  const edgeFade = useRef<HTMLCanvasElement | null>(null);
  // What's behind the pane where it fades out at its edges (the page and the cover's glow, without the cover), in fog px:
  // the fog fades into it rather than turning see-through, so the clear cover under it doesn't show through where the
  // mist thins (wipes and trails still cut through to it). Null on the full-screen pane, which doesn't fade.
  const paneBack = useRef<HTMLCanvasElement | null>(null);
  const tinted = useRef<HTMLCanvasElement | null>(null); // the side tint, under it all (side-tint.ts)

  /**
   * The push-in the droplets see at `now` (the fog's time, fog-clock.ts, ms; refraction.ts): the scene's, with Tune → Fog → Droplets
   * follow the zoom; else none, as the pane's droplets were rendered.
   */
  const pushAt = useCallback(
    (now: number): Push =>
      liveDrops.current ? { z: zoomAt((now - shownAt.current) / 1000, pushIn.current.zoom, pushIn.current.secs), ox: zoom.current.ox, oy: zoom.current.oy } : { z: 1, ox: 0, oy: 0 },
    [],
  );
  /**
   * The droplets' canvas (beadsRef), drawn again as far as it has changed. `cut`: where runs swept the glass, and along
   * the trails being cleared right now (drawFog); `running`: the runs going on.
   */
  const drawBeads = useCallback((cut: HTMLCanvasElement | null, running: { d: Drip; s: number }[]) => {
    // The droplets on the glass, on a canvas of their own at the screen's px (beads.ts), over the mist: whole wherever
    // they are (the mist fades out at the pane's edges, its droplets thin out instead: thinDrops), the thick pane's
    // coming in as the fog thickens, cut by the writing and by where runs swept the glass, then the drops where runs
    // stopped and those condensed since, and all of it by the wipes. What's in the glass's px is drawn the whole pane
    // over, scaled and shifted so the window's part lands on this canvas.
    // Most drawings only move the mist on (the push-in): the droplets are drawn again only when what's on their canvas
    // has changed (`made`: everything it's drawn from), the thick pane's coming in by fiftieths (too little to see), and
    // where only runs going on have changed it, just along their trails (trailStrip).
    const c = fogRef.current;
    const b = beadsRef.current;
    const box = geom.current.beads;
    if (!c || !mask.current) return;
    const w = writing.current;
    const thickNow = thickLensSrc.current ? Math.round(thick.current * 50) / 50 : 0;
    const textNow = w && w.clear.width === c.width ? Math.round(clarity.current * textFog.current * 100) / 100 : 0;
    const rest = restDrops.current;
    const made = [b, box, lensSrc.current, thickLensSrc.current, thickNow, w, textNow, swept.current, sweptN.current, rest, rest?.version, grownC.current, grownN.current, grown.current.length, mask.current, mask.current.version, washN.current, Math.round(washK.current * 200)];
    // The droplets showing a picture, painted again since (refraction.ts): just where they are.
    const atlas = lensAtlas.current;
    const lensRects = lensFresh.current && atlas ? lensBoxes(atlas.places) : [];
    lensFresh.current = false;
    const strips = box && made.every((v, i) => v === beadsMade.current[i]) ? [...running.map(({ d, s }) => trailStrip(d, s, box)), ...lensRects] : null;
    beadsMade.current = made;
    if ((!strips || strips.length) && b && box && lensSrc.current && b.width === box.w && b.height === box.h) {
      const g = b.getContext("2d")!;
      if (strips) {
        g.save();
        g.beginPath();
        for (const r of strips) g.rect(...r);
        g.clip();
      }
      const pane = [-box.x, -box.y, c.width * box.k, c.height * box.k] as const;
      g.clearRect(0, 0, box.w, box.h); // within the strips only, if drawn just there (as "copy" isn't, in every browser)
      g.drawImage(lensSrc.current, 0, 0, box.w, box.h);
      if (thickLensSrc.current && thickNow > 0) {
        g.globalAlpha = thickNow;
        g.drawImage(thickLensSrc.current, 0, 0, box.w, box.h);
        g.globalAlpha = 1;
      }
      if (atlas) drawLenses(g, atlas); // as hazy as the fog is thick: they're painted for it (mixHide)
      g.globalCompositeOperation = "destination-out";
      if (textNow > 0) {
        g.globalAlpha = textNow;
        g.drawImage(w!.clear, ...pane);
        g.globalAlpha = 1;
      }
      if (cut) g.drawImage(cut, ...pane);
      g.globalCompositeOperation = "source-over";
      rest?.drawOn(g, box.w, box.h);
      if (grownC.current && grown.current.length) g.drawImage(grownC.current, 0, 0, box.w, box.h);
      g.globalCompositeOperation = "destination-out";
      mask.current.drawOn(g, pane[2], pane[3], pane[0], pane[1]);
      if (wash.current && washK.current > 0) {
        g.globalAlpha = washK.current;
        g.drawImage(wash.current, ...pane);
        g.globalAlpha = 1;
      }
      // Nothing left on the wordmark's zone (its droplets came off whole as the pane was built: this takes any speck).
      const z = markZone.current;
      if (z) {
        g.fillStyle = "#000";
        g.fillRect(z.x0 * box.k - box.x, z.y0 * box.k - box.y, (z.x1 - z.x0) * box.k, (z.y1 - z.y0) * box.k);
      }
      g.globalCompositeOperation = "source-over";
      if (strips) g.restore();
    }
  }, []);
  /**
   * The droplets showing a picture, painted again (refraction.ts), laid on: at the next drawing of the fog while runs go
   * on (it's drawn every frame then), else on the droplets' canvas alone, just where they are.
   */
  const refreshLenses = useCallback(() => {
    lensFresh.current = true;
    if (drips.current.length) return;
    drawBeads(sweptAny.current && clearness.current ? swept.current : null, []);
  }, [drawBeads]);

  /**
   * Fog canvas = the mist (pushed in with the scene), minus the writing, plus its water beads, minus the user's wipes;
   * the droplets' canvas over it (beadsRef) = its droplets, cut the same way. `at`: the moment (the fog's time, ms)
   * whose push-in to draw the mist at: now, or where the scene will be once a slow change has eased in (composeSlow).
   */
  const drawFog = useCallback((at?: number) => {
    const c = fogRef.current;
    if (!c || !sceneSrc.current || !mask.current) return;
    const ctx = c.getContext("2d")!;
    // The mist shows the scene behind the glass, so it's drawn pushed in just as the scene is; all that's on the glass
    // (droplets, writing, trails, wipes) is drawn as it is.
    // The mist is drawn pushed in exactly as far as the scene is right now (the scene moves on its own: see the push-in).
    zoom.current.z = zoomAt(((at ?? fogNow()) - shownAt.current) / 1000, pushIn.current.zoom, pushIn.current.secs);
    const { z, ox, oy } = zoom.current;
    const behind = (g: CanvasRenderingContext2D, img: CanvasImageSource, alpha = 1) => {
      g.setTransform(z, 0, 0, z, ox * (1 - z), oy * (1 - z));
      g.globalAlpha = alpha;
      g.drawImage(img, 0, 0, c.width, c.height);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
    };
    ctx.globalCompositeOperation = "copy";
    behind(ctx, sceneSrc.current);
    ctx.globalCompositeOperation = "source-over";
    if (thickSrc.current && thick.current > 0) behind(ctx, thickSrc.current, thick.current);
    if (edgeFade.current) {
      ctx.globalCompositeOperation = "destination-in";
      ctx.drawImage(edgeFade.current, 0, 0, c.width, c.height);
      // Faded into what's behind the pane (pushed in with the scene, as that is), not into the clear cover beneath.
      if (paneBack.current) {
        ctx.globalCompositeOperation = "destination-over";
        behind(ctx, paneBack.current);
      }
      ctx.globalCompositeOperation = "source-over";
    }
    const w = writing.current;
    if (w && w.clear.width === c.width) {
      const h = haze.current;
      if (h && h.alpha > 0) {
        ctx.globalCompositeOperation = "source-atop"; // only where there's fog to thicken
        ctx.globalAlpha = h.alpha * textFog.current;
        ctx.drawImage(h.layer, 0, 0);
        ctx.globalAlpha = 1;
      }
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = clarity.current * textFog.current; // a finger leaves a thin film behind
      ctx.drawImage(w.clear, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      if (w.ridges) {
        ctx.globalAlpha = textFog.current;
        ctx.drawImage(w.ridges, 0, 0);
        ctx.globalAlpha = 1;
      }
    }
    // Where runs swept the glass (and along the trail being cleared right now) the droplets are gone for good:
    // the fog there is droplet-free mist, a thin film where the glass is still clear, full where the mist has formed
    // again. Then the drops where runs stopped.
    const now = fogNow();
    const running = drips.current.map((d) => ({ d, s: dripProgress(d, now) }));
    let cut: HTMLCanvasElement | null = null; // the glass swept so far and the trails being cleared, for the droplets too
    if (swept.current && clearness.current && (running.length || sweptAny.current)) {
      if (scratch.current?.cov.width !== c.width) {
        const make = () => Object.assign(document.createElement("canvas"), { width: c.width, height: c.height });
        scratch.current = { cov: make(), clr: make(), film: make() };
      }
      const { cov, clr, film } = scratch.current;
      const trails = running.map(({ d, s }) => ({ path: trailPath(d, s), soft: `blur(${Math.max(1, d.r * TRAIL_SOFT)}px)` }));
      const addTrail = (g: CanvasRenderingContext2D) => {
        for (const t of trails) {
          g.filter = t.soft;
          g.fillStyle = "#000";
          g.fill(t.path);
        }
        g.filter = "none";
      };
      const g = cov.getContext("2d")!;
      g.globalCompositeOperation = "copy";
      g.drawImage(swept.current, 0, 0, c.width, c.height);
      g.globalCompositeOperation = "source-over";
      addTrail(g);
      const k = clr.getContext("2d")!;
      k.clearRect(0, 0, c.width, c.height);
      clearness.current.drawOn(k, c.width, c.height);
      addTrail(k);
      ctx.globalCompositeOperation = "destination-out";
      ctx.drawImage(cov, 0, 0);
      cut = cov;
      if (specksSrc.current) {
        // The returning mist (pushed in with the scene), thickened with the rest of the pane, laid over it just as the
        // thick fog is; and its texture, the tiniest droplets, on the glass (staying put).
        const f = film.getContext("2d")!;
        f.globalCompositeOperation = "copy";
        behind(f, sceneSrc.current);
        f.globalCompositeOperation = "source-over";
        if (thickSrc.current && thick.current > 0) behind(f, thickSrc.current, thick.current);
        f.drawImage(specksSrc.current, 0, 0, c.width, c.height);
        if (thickSpecksSrc.current && thickSrc.current && thick.current > 0) {
          f.globalAlpha = thick.current;
          f.drawImage(thickSpecksSrc.current, 0, 0, c.width, c.height);
          f.globalAlpha = 1;
        }
        f.globalCompositeOperation = "destination-in";
        if (edgeFade.current) f.drawImage(edgeFade.current, 0, 0, c.width, c.height);
        if (edgeFade.current && paneBack.current) {
          f.globalCompositeOperation = "destination-over"; // faded into what's behind the pane, as the fog is
          behind(f, paneBack.current);
          f.globalCompositeOperation = "destination-in";
        }
        f.drawImage(cov, 0, 0);
        f.globalCompositeOperation = "destination-out"; // thinned to the film where the glass is still clear
        f.globalAlpha = 1 - dropLook.current.film;
        f.drawImage(clr, 0, 0);
        f.globalAlpha = 1;
        // Added, not laid over: where the swept edge is soft (coverage c) this gives fog·(1−c) + mist·c, a true
        // crossfade. Drawing over the cut fog instead leaves it only 1 − c + c² opaque, a faint stroke along the edges.
        ctx.globalCompositeOperation = "lighter";
        ctx.drawImage(film, 0, 0);
      }
    }
    ctx.globalCompositeOperation = "destination-out";
    mask.current.drawOn(ctx, c.width, c.height);
    if (wash.current && washK.current > 0) {
      ctx.globalAlpha = washK.current;
      ctx.drawImage(wash.current, 0, 0, c.width, c.height);
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = "source-over";
    drawBeads(cut, running);
    // Running drops sit on the glass, over everything: each its droplet's own look, faded like the fog around it and
    // hazed as far as the fog has thickened, stretching only while it slides. They have a canvas of their own, above
    // the copy of the old glass that fades out when the cover changes, so a drop never doubles up mid-run.
    const top = dropsRef.current?.getContext("2d");
    if (top && (running.length || dropsShown.current)) {
      for (const r of dropsDrawn.current) top.clearRect(...r);
      dropsDrawn.current = [];
      dropsShown.current = false;
      const paint = painter.current;
      const fade = geom.current.dropFade;
      const box = geom.current.beads;
      if (paint && fade) {
        const hide = mixHide(hides.current, thickSrc.current ? thick.current : 0);
        const push = pushAt(now); // seeing the scene pushed in, as the droplets do
        for (const { d, s } of running) {
          const at = dripAt(d, s);
          if (box) dropsDrawn.current.push(paintBead(top, paint, box, d, at, d.e * dripStretch(d, now), hide, glassAlpha(fadeAt(fade, c.width, at.x, at.y)), push));
          dropsShown.current = true;
        }
      }
    }
  }, [drawBeads, pushAt]);

  // The stage's handle: the cover through the mist, the whole pane in fog px (the clear cover under the plain and thick
  // mist, unpushed and unfaded: the stage applies the push-in and the fade), and the fog's thickness.
  const thickMaxNow = p.thickMax;
  useEffect(() => {
    if (!handleRef) return;
    handleRef.current = {
      misted: () => {
        const clear = clearRaw.current;
        const mist = sceneSrc.current;
        const { cover, pad } = geom.current;
        if (!clear || !mist || !cover) return null;
        const out = blank(clear.width);
        const g = out.getContext("2d")!;
        g.drawImage(clear, 0, 0);
        // As washed as the glass is after a splash (uniform once its front has passed; partway through it, as far as the
        // front has got), so the cover doesn't jump to fogged as it leaves. The wipes stay the window's.
        const sp = splashing.current;
        const washed = sp ? washK.current * (sp.doneAt ? 1 : Math.min(1, (fogNow() - sp.t0) / 1000 / (sp.reduced ? REDUCED_CLEAR_S : sp.tune.secs))) : 0;
        g.globalAlpha = 1 - washed;
        g.drawImage(mist, 0, 0, out.width, out.height);
        g.globalAlpha = 1;
        const t = thickSrc.current ? thick.current : 0;
        if (t > 0 && thickSrc.current) {
          g.globalAlpha = t * (1 - washed);
          g.drawImage(thickSrc.current, 0, 0, out.width, out.height);
          g.globalAlpha = 1;
        }
        return { canvas: out, cover, pad, thickness: t * thickMaxNow };
      },
      tint: () => tinted.current,
      drip: () => {
        if (splashBusy()) return false;
        regrow.current = true;
        const started = startRunRef.current(fogNow(), true);
        wakeDrips.current();
        return started;
      },
      splash: () => splashRef.current(),
      busy: splashBusy,
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, thickMaxNow, splashBusy]);

  const drawnAt = useRef(0);
  // Easing a slow change in (see composeSlow): the crossfade running, if one is; whether the next drawing is a slow one;
  // what the last slow drawing took (ms); and whether this browser can (an exact crossfade needs plus-lighter, and none
  // with Reduce motion).
  const easing = useRef<{ anims: Animation[]; start: number; ms: number } | null>(null);
  const easeNext = useRef(false);
  const easeCost = useRef(0);
  const canEase = useRef(false);
  useEffect(() => {
    canEase.current = CSS.supports("mix-blend-mode", "plus-lighter") && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);
  /** Ends a crossfade at once: the fog canvas, which already holds where it was going, alone on screen. */
  const settle = useCallback(() => {
    const e = easing.current;
    if (!e) return;
    easing.current = null;
    for (const a of e.anims) a.cancel();
    if (fogRef.current) fogRef.current.style.opacity = "";
    if (easeRef.current) easeRef.current.style.opacity = "0";
  }, []);
  // A slow drawing: what's on screen goes onto the copy (mid-crossfade, the very mix of the two showing), the fog canvas
  // is drawn for where the scene will be as the crossfade to it ends, and the two crossfade (the browser runs it:
  // nothing to draw meanwhile). Each runs a little longer than until the next slow drawing can come, which takes over
  // from wherever it has got to, so the mist never stops between drawings. Added together in their isolated group
  // (plus-lighter), the two make an exact mix at every moment: no dip or bump where the fog is see-through. The wipes
  // and writing are the same in both, so they hold still; only the mist moves, a little each frame. The droplets are
  // on a canvas of their own, drawn as they are.
  const drawEased = useCallback(() => {
    const a = fogRef.current;
    const b = easeRef.current;
    if (!a || !b || !a.width) return;
    if (b.width !== a.width || b.height !== a.height) [b.width, b.height] = [a.width, a.height];
    const g = b.getContext("2d")!;
    const was = easing.current;
    const cost = easeCost.current;
    // How far the crossfade will have got as this drawing shows (the browser runs it on meanwhile, the drawing aside).
    const u = was ? Math.min(1, Math.max(0, (performance.now() + cost + 8 - was.start) / was.ms)) : 1;
    if (u < 1) {
      // copy × (1 − u) + glass × u, as the group shows them
      g.globalCompositeOperation = "destination-in";
      g.globalAlpha = 1 - u;
      g.fillRect(0, 0, b.width, b.height);
      g.globalCompositeOperation = "lighter";
      g.globalAlpha = u;
      g.drawImage(a, 0, 0);
      g.globalAlpha = 1;
    } else {
      g.globalCompositeOperation = "copy";
      g.drawImage(a, 0, 0);
    }
    g.globalCompositeOperation = "source-over";
    for (const x of was?.anims ?? []) x.cancel();
    easing.current = null;
    const t0 = performance.now();
    // Until the next slow drawing has been made and is showing: SLOW_MS (or frameDraw's wait after a slow drawing), the
    // drawing, and a frame or two.
    const ms = Math.max(SLOW_MS, 2 * cost) + cost + 2 * 16.7;
    // That moment in the fog's time, as drawFog takes it (the page's clock ran on through every card opened, the
    // fog's didn't: drawn on the page's, the mist was pushed in that much further than the scene, 2026-12-16).
    drawFog(fog.at(t0 + cost + ms));
    const t1 = performance.now();
    easeCost.current = t1 - t0;
    drawnAt.current = t1;
    b.style.opacity = "1";
    a.style.opacity = "0";
    const anims = [a.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: "linear", fill: "forwards" }), b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "linear", fill: "forwards" })];
    // Timed from now, not from whenever the browser gets round to starting them, so how far along they are is known.
    for (const x of anims) x.startTime = t1;
    const e = { anims, start: t1, ms };
    easing.current = e;
    anims[0].finished.then(() => easing.current === e && settle(), () => {});
  }, [drawFog, settle]);
  const drawNow = useCallback(() => {
    if (easeNext.current) {
      easeNext.current = false;
      return drawEased();
    }
    // Drawn as it is right now (a wipe, a drop running): any crossfade ends at once, so the change shows in full.
    settle();
    drawFog();
    drawnAt.current = performance.now();
  }, [drawFog, drawEased, settle]);
  // Drawing the fog is the page's heaviest work, and many things ask for it: wipes, running drops, the push-in, trails
  // fogging over, thickening. All asks in a frame make one drawing, at the next frame, and a slow drawing makes the next
  // wait (see frameDraw).
  const frames = useRef<ReturnType<typeof frameDraw> | null>(null);
  const compose = useCallback(() => {
    easeNext.current = false; // an ask to show a change at once wins over a slow one in the same frame
    (frames.current ??= frameDraw(drawNow)).request();
  }, [drawNow]);
  // The slow changes (the push-in, thickening, wipes and trails fogging back over, the writing fogging over) each ask
  // for a drawing up to ten times a second; they share one: an ask waits until SLOW_MS after the last drawing, and is
  // dropped if a drawing has been made since (every drawing shows them all as they are at that moment). A slow drawing
  // eases in over the time until the next can come (drawEased): drawn every 100-250 ms, the push-in moved the mist on
  // in visible steps, 2-6 px at the window's edges (the scene under it moves every frame), the more on bigger windows
  // (2026-11-20).
  const composeEased = useCallback(() => {
    if (!canEase.current) return compose();
    easeNext.current = true;
    (frames.current ??= frameDraw(drawNow)).request();
  }, [compose, drawNow]);
  const slowQueued = useRef(0);
  const composeSlow = useCallback(() => {
    if (slowQueued.current) return;
    const asked = performance.now();
    slowQueued.current = window.setTimeout(() => {
      slowQueued.current = 0;
      if (drawnAt.current <= asked) composeEased();
    }, Math.max(0, drawnAt.current + SLOW_MS - asked));
  }, [composeEased]);
  useEffect(
    () => () => {
      frames.current?.cancel();
      clearTimeout(slowQueued.current);
      slowQueued.current = 0;
      settle();
    },
    [settle],
  );

  /** Takes a droplet off the glass for good: its spot turns clear, fading back to droplet-free mist. */
  /** `clear` false: only takes it off the glass, leaving droplet-free mist (a run's spot: its trail clears the glass). */
  const takeDrop = useCallback((x: number, y: number, rx: number, ry: number, clear = true) => {
    for (const g of [swept.current?.getContext("2d"), clear ? clearness.current?.mark() : null]) if (g) sweep(g, x, y, rx, ry);
    sweptAny.current = true;
    sweptN.current++;
  }, []);

  /** Paints the droplets condensed since the pane was built (grown), each as far as it has grown, seeing this cover. */
  const paintGrown = useCallback((now = fogNow()) => {
    const size = fogRef.current?.width ?? 0;
    const paint = painter.current;
    const { dropFade: fade, beads } = geom.current;
    if (!size || !paint || !fade || !beads) return;
    if (grownC.current?.width !== beads.w || grownC.current.height !== beads.h) grownC.current = blank(beads.w, beads.h);
    const g = grownC.current.getContext("2d")!;
    g.clearRect(0, 0, beads.w, beads.h);
    grownN.current++;
    const hide = mixHide(hides.current, thickSrc.current ? thick.current : 0);
    for (const d of grown.current) {
      const k = 1 - (1 - Math.min(1, (now - d.born) / GROW_MS)) ** 2; // quickly at first, settling into its size
      const at = { x: d.x * size, y: d.y * size, r: d.rd * size * (0.4 + 0.6 * k) };
      paintBead(g, paint, beads, d, at, d.e, hide, k * glassAlpha(fadeAt(fade, size, at.x, at.y)), pushAt(now));
    }
  }, [pushAt]);

  /** Ends a run at progress s: its trail so far joins the swept glass; `rest` leaves the drop where it stopped. */
  const endDrip = useCallback((d: Drip, s: number, rest: boolean) => {
    if (!d.leftSpot) {
      d.leftSpot = true;
      takeDrop(d.x0, d.y0, ...dripSpot(d), false);
    }
    const trail = trailPath(d, s);
    for (const g of [swept.current?.getContext("2d"), clearness.current?.mark()]) {
      if (!g) continue;
      g.filter = `blur(${Math.max(1, d.r * TRAIL_SOFT)}px)`;
      g.fillStyle = "#000";
      g.fill(trail);
      g.filter = "none";
    }
    sweptAny.current = true;
    sweptN.current++;
    const fade = geom.current.dropFade;
    if (rest && restDrops.current && painter.current && fade) {
      const end = dripAt(d, s);
      const hide = mixHide(hides.current, thickSrc.current ? thick.current : 0);
      const { cover, pad, beads } = geom.current;
      if (beads) paintBead(restDrops.current.mark(), painter.current, beads, d, end, d.e, hide, glassAlpha(fadeAt(fade, cover + 2 * pad, end.x, end.y)), pushAt(fogNow()));
      rested.current.push({ d, at: end });
    }
    drips.current = drips.current.filter((x) => x !== d);
  }, [takeDrop, pushAt]);

  // A new cover goes up in place of a frozen copy of what was on screen (scene and glass), which then fades away.
  const prevRef = useRef<HTMLDivElement>(null);
  const shownArt = useRef<LoadedArt | null>(null);
  const frozen = useRef(false);
  const thawToken = useRef(0);
  const freeze = useCallback(() => {
    settle(); // the glass as it's going to be, alone
    const wrap = prevRef.current;
    const scene = baseRef.current;
    const glass = fogRef.current;
    if (!wrap || !scene || !glass?.width) return;
    const [pb, pg, pd] = Array.from(wrap.children) as HTMLCanvasElement[];
    pb.width = scene.width;
    pb.height = scene.height;
    pb.getContext("2d")!.drawImage(scene, 0, 0);
    Object.assign(pb.style, holdTransform(getComputedStyle(scene))); // the scene's push-in, held exactly where it is
    pg.width = glass.width;
    pg.height = glass.height;
    pg.getContext("2d")!.drawImage(glass, 0, 0);
    Object.assign(pg.style, { left: glass.style.left, top: glass.style.top, width: glass.style.width, height: glass.style.height });
    const beads = beadsRef.current;
    [pd.width, pd.height] = [beads?.width ?? 0, beads?.height ?? 0];
    if (beads?.width) {
      pd.getContext("2d")!.drawImage(beads, 0, 0);
      Object.assign(pd.style, { left: beads.style.left, top: beads.style.top, width: beads.style.width, height: beads.style.height });
    }
    wrap.style.transition = "none";
    wrap.style.opacity = "1";
    wrap.getBoundingClientRect(); // applies it now, so thaw() in the same task still fades from it
    frozen.current = true;
  }, [settle]);
  const thaw = useCallback(() => {
    const wrap = prevRef.current;
    if (!wrap || !frozen.current) return;
    frozen.current = false;
    const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Drift trial (landing/drift-trial.ts): the landing page's old picture drifts away as it fades, the new one, solid
    // under it, comes in from the other side (its reflection filling the strip of window ahead of it).
    const drift = wordmark && !instant ? landingDrift.next : 0; // cover swap trial (was layout === "fill": the landing page, which has the wordmark)
    landingDrift.next = 0;
    if (drift) {
      wrap.style.transition = "none";
      const out = wrap.animate([{ opacity: 1, translate: "0 0" }, { opacity: 0, translate: `0 ${-drift}px` }], { duration: 600, easing: "ease" });
      wrap.style.opacity = "0";
      void out.finished.then(() => out.cancel(), () => {});
      for (const el of [baseRef.current, fogRef.current, easeRef.current, beadsRef.current, dropsRef.current]) {
        if (!el) continue;
        el.style.setProperty("-webkit-box-reflect", drift > 0 ? "above" : "below");
        const done = () => el.style.removeProperty("-webkit-box-reflect");
        void el.animate([{ translate: `0 ${drift}px` }, { translate: "0 0" }], { duration: 600, easing: "ease" }).finished.then(done, done);
      }
    } else {
      wrap.style.transition = instant ? "none" : "opacity 600ms ease";
      wrap.style.opacity = "0";
    }
    const token = ++thawToken.current;
    window.setTimeout(() => {
      if (token !== thawToken.current || frozen.current) return;
      for (const c of Array.from(wrap.children) as HTMLCanvasElement[]) c.width = c.height = 0; // free the copies
    }, instant ? 0 : 650);
  }, [wordmark]); // cover swap trial (was [layout])

  /** Draws the title and artist as if written with a fingertip on the fogged glass (see fingerWriting()). */
  const { text, font, textSize, finger, textAngle, textX, textY, textDrips, dripWidth, spacing } = p;
  const visibility = useRef(p.visibility);

  /**
   * Text visibility: compare the clear view and the fog under the strokes; if they're too alike (flat or plain covers),
   * thicken the fog around the text towards a tone that contrasts (lighter over dark covers, darker grey over light
   * ones), just enough to reach the target difference set by Text visibility. None round the wordmark, which stays
   * subtle (the user's, 2026-12-02).
   */
  const updateHaze = useCallback(() => {
    const w = writing.current;
    const fogC = sceneSrc.current;
    const clearC = clearSrc.current;
    if (wordmark || !w || !fogC || !clearC || !w.samples.length || fogC.width !== w.clear.width) {
      haze.current = null;
      return;
    }
    const size = fogC.width;
    // Read back only round the strokes (the landing page's pane is up to 1600 px a side).
    const { x0, y0 } = w.box;
    const [bw, bh] = [w.box.x1 - x0 + 1, w.box.y1 - y0 + 1];
    const fogPx = fogC.getContext("2d")!.getImageData(x0, y0, bw, bh).data;
    const clearPx = clearC.getContext("2d")!.getImageData(x0, y0, bw, bh).data;
    const lum = (d: Uint8ClampedArray, i: number) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    let lf = 0;
    let lc = 0;
    const tint = [0, 0, 0];
    for (const p of w.samples) {
      const x = p % size;
      const i = (((p - x) / size - y0) * bw + (x - x0)) * 4;
      lf += lum(fogPx, i);
      lc += lum(clearPx, i);
      for (let k = 0; k < 3; k++) tint[k] += fogPx[i + k];
    }
    lf /= w.samples.length;
    lc /= w.samples.length;
    const target = 0.32 * visibility.current; // wanted brightness difference between fog and cleared strokes
    // Veil tone: the fog's own colour pushed lighter (dark covers) or darker (light covers).
    const lighter = lc < 0.5;
    const veil = tint.map((v) => {
      const m = v / w.samples.length;
      return lighter ? m + (235 - m) * 0.75 : m * 0.35;
    });
    const lv = (0.2126 * veil[0] + 0.7152 * veil[1] + 0.0722 * veil[2]) / 255;
    const want = lighter ? lc + target : lc - target;
    const reach = (want - lf) / (lv - lf || 1e-3);
    const alpha = Math.max(0, Math.min(0.8, Math.abs(lf - lc) >= target ? 0 : reach));
    if (alpha <= 0.01) {
      haze.current = null;
      return;
    }
    // The patch: the text's box, padded and very soft, so it reads as thicker fog rather than a shape.
    const pad = w.fontPx * 0.7;
    const shape = document.createElement("canvas");
    shape.width = shape.height = size;
    const sc = shape.getContext("2d")!;
    sc.filter = `blur(${w.fontPx * 0.45}px)`;
    sc.fillStyle = `rgb(${veil.map(Math.round).join(",")})`;
    sc.beginPath();
    sc.roundRect(w.box.x0 - pad, w.box.y0 - pad, w.box.x1 - w.box.x0 + 2 * pad, w.box.y1 - w.box.y0 + 2 * pad, pad);
    sc.fill();
    haze.current = { layer: shape, alpha };
  }, [wordmark]);
  // Visibility only re-measures the haze; it doesn't rewrite the text (which would restart its fog-return clock).
  useEffect(() => {
    visibility.current = p.visibility;
    updateHaze();
    compose();
  }, [updateHaze, compose, p.visibility]);
  const write = useCallback(async (restartClock: boolean) => {
    const { cover, pad, q, view } = geom.current;
    if (!cover) return;
    if (wordmark) {
      // The name comes out the same on the same pane in the same place, so a new cover keeps it: written anew, its
      // read-back waited in Safari for the new cover's drawing to be done, 70 ms just as it went up (2026-12-04).
      const at = JSON.stringify([cover + 2 * pad, onScreen.current]);
      if (writing.current && wroteMark.current === at) return;
      const next = await wordmarkWriting({ size: cover + 2 * pad, pane: onScreen.current });
      writing.current = next;
      wroteMark.current = at;
      if (!writtenAt.current) writtenAt.current = fogNow();
      return;
    }
    wroteMark.current = "";
    if (!text) {
      writing.current = null;
      return;
    }
    const face = FOG_FONTS[Math.round(font)] ?? FOG_FONTS[0];
    const next = await fingerWriting({ size: cover + 2 * pad, cover, pad, q, view, title: song.title, artist: song.artist, face, textSize, finger, angle: textAngle, x: textX, y: textY, drips: textDrips, dripWidth, spacing });
    writing.current = next;
    // Freshly written text starts clear; the fog then creeps back over it (if Text fogs over is set).
    if (restartClock || !writtenAt.current) writtenAt.current = fogNow();
    wakeText.current();
  }, [song.title, song.artist, text, font, textSize, finger, textAngle, textX, textY, textDrips, dripWidth, spacing, wordmark]);

  // Rewrite (cheap) when the text settings change; recompose when only the clarity changes.
  useEffect(() => {
    if (!built.current) return;
    let live = true;
    write(true).then(() => {
      if (!live) return;
      updateHaze();
      compose();
    });
    return () => {
      live = false;
    };
  }, [write, compose, updateHaze]);
  useEffect(() => {
    clarity.current = wordmark ? 1 : p.clarity;
    compose();
  }, [compose, p.clarity, wordmark]);

  // Fog returning over the writing: eases from clear to fully fogged over `textRefog` seconds (0 = never). Recomposed
  // up to ~10 times a second (with the other slow changes), plenty for a change this slow; only while there's writing still clearing (rewriting
  // the text wakes it), so with no writing it never runs. Never over the wordmark.
  useEffect(() => {
    if (!p.textRefog || wordmark) {
      textFog.current = 1;
      compose();
      return;
    }
    const clock = ticker((now) => {
      if (!writing.current) return "stop";
      const t = Math.min(1, Math.max(0, (now - writtenAt.current) / (p.textRefog * 1000)));
      const next = 1 - t * t * (3 - 2 * t);
      if (Math.abs(next - textFog.current) > 0.002 || (t >= 1 && next !== textFog.current)) {
        textFog.current = next;
        composeSlow();
      }
      return t >= 1 ? "stop" : 66;
    });
    wakeText.current = clock.wake;
    return () => {
      clock.stop();
      wakeText.current = () => {};
    };
  }, [compose, composeSlow, p.textRefog, wordmark]);

  const { density, opacity, blur, bloom, drops, dropSize, refraction, trails, patchiness, brightness, glow, bleed, edgeSoft, thickMax } = p;
  const sideTint = p.tint ?? 0;
  const sideTintFar = p.tintFar ?? 0.25;
  const zoomPct = p.zoom;
  const thickOn = p.thicken > 0;
  const buildGen = useRef(0);
  const sized = useRef<{ W: number; H: number; dpr: number; wide: boolean } | null>(null); // what the last build was for
  const lastCover = useRef<{ art: LoadedArt | null; at: number }>({ art: null, at: 0 }); // the latest cover asked for, and when
  const held = useRef(hold);
  const released = useRef<(() => void)[]>([]); // new covers made and waiting for `hold` to go off
  useEffect(() => {
    held.current = hold;
    if (!hold) for (const go of released.current.splice(0)) go();
  }, [hold]);
  // The panes render in background workers (fog-client.ts), the plain and the thick one in parallel.
  const renderers = useRef<{ base: ReturnType<typeof createFogRenderer>; thick: ReturnType<typeof createFogRenderer> } | null>(null);
  useEffect(() => {
    const r = { base: createFogRenderer(), thick: createFogRenderer() };
    renderers.current = r;
    return () => {
      r.base.dispose();
      r.thick.dispose();
      if (renderers.current === r) renderers.current = null;
    };
  }, []);
  // The droplets showing a picture of the scene, painted again as it pushes in (refraction.ts), in a worker of their own:
  // asked for once they'd have moved LENS_STEP px (half a screen px: steps too small to see), so as often as the push-in
  // is quick (up to every other frame or so at its quickest on a big window; at its turns, hardly at all), one at a time;
  // or when the fog has thickened (they're as hazy as it is). Not while a new pane is on its way (a new cover, a resize),
  // nor while the page is hidden. Each is laid onto the droplets' canvas where they are (refreshLenses).
  useEffect(() => {
    const worker = createRefraction();
    refractor.current = worker;
    let alive = true;
    const take = (painted: Awaited<ReturnType<typeof worker.paint>>) => {
      const at = lensAtlas.current;
      if (!alive || !painted || !at || at.pane !== painted.pane) return;
      const next = (1 - at.shown) as 0 | 1;
      const c = at.canvases[next];
      const { atlas } = painted;
      if (c.width !== atlas.width || c.height !== atlas.height) [c.width, c.height] = [atlas.width, atlas.height];
      c.getContext("2d")!.putImageData(new ImageData(atlas.data, atlas.width, atlas.height), 0, 0);
      lensAtlas.current = { ...at, shown: next, places: atlas.places, push: painted.push, hide: painted.hide };
      requestAnimationFrame(() => alive && lensAtlas.current?.pane === painted.pane && refreshLenses());
    };
    const clock = ticker((now) => {
      const at = lensAtlas.current;
      const pane = lensPane.current;
      const moving = pushIn.current.zoom > 0 && liveDrops.current;
      if (!at || at.pane !== pane.id || worker.busy || buildGen.current !== swappedGen.current || document.hidden) return moving ? 33 : 250;
      const hide = mixHide(hides.current, thickSrc.current ? thick.current : 0);
      const push = pushAt(now + lensLag.current); // where the scene will be as it shows
      const moved = lensShift(pane.reach, pane.k, pane.refraction, at.push.z, push.z);
      if (moved < LENS_STEP && Math.abs(hide - at.hide) < 0.01) return moving ? 16 : 250;
      const asked = performance.now();
      void worker.paint(pane.id, hide, push).then((painted) => {
        lensLag.current = performance.now() - asked;
        take(painted);
      });
      return moving ? 16 : 250;
    });
    return () => {
      alive = false;
      clock.stop();
      worker.dispose();
      if (refractor.current === worker) refractor.current = null;
    };
  }, [pushAt, refreshLenses]);
  useEffect(() => {
    const build = async () => {
      const r = renderers.current;
      if (!r) return;
      // The backdrop's own size (100lvh tall: steady on phones as the toolbars come and go), and the layout CSS uses.
      const { W, H } = backdropSize(baseRef.current!);
      const dpr = window.devicePixelRatio || 1;
      sized.current = { W, H, dpr, wide: wideNow() };
      const f = coverFrame(W, H, layout, sized.current.wide);
      // Full screen: no edge bleed (the cover already fills the window) and droplets drawn to look as they do on song
      // pages. How sharp: paneScale (the landing page's, which has the wordmark, kept small enough not to hold up its
      // wheel).
      const edge = edgeBleed(f, H, bleed); // CSS px: the fogged pane runs this far past the cover and fades out
      const q = paneScale(f, edge, dpr, coarseNow(), wordmark);
      const coverPx = Math.round(f.side * q);
      const pad = Math.round(edge * q);
      const size = coverPx + 2 * pad;
      const span = f.side + 2 * edge;
      // The droplets' layer: the screen's px over the window's part of the pane, which goes onto whole screen px.
      const beads = beadBox({ W, H, dpr, paneX: f.ox - edge, paneY: f.oy - edge, span, size });
      const tuned = { density, opacity, blur: mistBlur(blur, phoneNow()), bloom, drops, dropSize, refraction, trails, patchiness, brightness, seed: pane };
      // The centred cover's pane is bigger than the one beside the content: its droplets are drawn to look the same
      // too.
      const params = f.fill ? fillParams(tuned, fillDropScale(W, H, bleed)) : f.centred ? fillParams(tuned, centredDropScale(f, W, H, bleed)) : tuned;
      const sides = wordmark ? landingSides(f) : null; // cover swap trial (the landing page, which has the wordmark)
      const src = padCover(art.img, coverPx, pad, sides ? LANDING_SOFT * coverPx : edgeSoft * q, sides);
      // Droplets where the pane fades out round the cover (its edge bleed): each on the glass whole or not there at all
      // (glass-edge.ts), all of them at the cover's edge, thinning out to none at the pane's, and none cut off by it.
      // The cover keeps every droplet, even where the mist starts fading over it.
      const dropFade = fadeStops(false, size, pad, f.fill);
      const everyDrop = fogDrops(params);
      type D = (typeof everyDrop)[number];
      const whole = (d: D) => d.x - d.rx > 0 && d.x + d.rx < 1 && d.y - d.ry > 0 && d.y + d.ry < 1;
      // None on the wordmark or round it (its zone): those reaching into it come off whole, as at the pane's edges.
      const zone = wordmark ? wordmarkLayout({ x: beads.paneX, y: beads.paneY, k: size / span, W }).zone : null;
      const onGlass = (d: D) => !(zone && touchesZone(d, size, zone)) && (f.fill || (whole(d) && keepDrop(d.i, pane, fadeAt(dropFade, size, d.x * size, d.y * size))));
      const kept = everyDrop.filter(onGlass);
      const dropped = everyDrop.filter((d) => !onGlass(d));
      const thin = (c: HTMLCanvasElement) => thinDrops(c, kept, dropped, size, beads.box);
      // The scene pushes in about its canvas's transform origin; in fog px, so the mist can be drawn in step, and the
      // droplets see it pushed in (refraction.ts). Those big enough to see their picture of it move (LENS_MOVE_PX) are
      // rendered apart (their atlas), for the push-in now: once the pane is up they're painted again as it goes on.
      const [originX, originY] = getComputedStyle(baseRef.current!).transformOrigin.split(" ").map(parseFloat);
      const origin = { ox: ((originX - beads.paneX) * size) / span, oy: ((originY - beads.paneY) * size) / span };
      const keptAt = new Set(kept.map((d) => d.i));
      const lensKept = lensDrops(params, size).filter((d) => keptAt.has(d.i) && d.rx * beads.box.k >= LENS_MOVE_PX);
      const lensPush = { ...origin, z: zoomAt((fogNow() - shownAt.current) / 1000, pushIn.current.zoom, pushIn.current.secs) };
      // Off (Tune → Fog → Droplets follow the zoom), they're rendered with the rest, standing still, as they always were.
      const apart = liveNow;
      // Render off the main thread; what's on screen stays, drops still running, until the new panes arrive (a newer
      // build drops this one). Once the pane has thickened, a new cover waits for its thick pane too, so the fog doesn't
      // thin out while that's on its way.
      const gen = ++buildGen.current;
      const newCover = shownArt.current !== art;
      const coverBox = { x: pad, y: pad, w: coverPx, h: coverPx };
      // A centred cover's surround is painted in the worker too, from the pane it renders (fog-job.ts).
      const surround = f.centred ? { frame: { side: f.side, ox: f.ox, oy: f.oy }, W, H, box: coverBox } : undefined;
      // The thick pane's lenses are the same droplets (thickened: only the mist differs), painted with the rest as hazy as
      // the fog is thick: rendered apart too, with none painted.
      const thickJob = thickOn ? r.thick.render({ src, size, scale: q, params: thickened(params, thickMax), view: beads.view, ...(apart ? { lens: { drops: [], push: lensPush, from: LENS_MOVE_PX } } : {}) }) : null;
      const waitThick = newCover && thick.current > 0 ? thickJob : null;
      const [out, thicker] = await Promise.all([r.base.render({ src, size, scale: q, params, view: beads.view, surround, ...(apart ? { lens: { drops: lensKept, push: lensPush, from: LENS_MOVE_PX } } : {}) }), waitThick]);
      if (!out || gen !== buildGen.current) return;
      const atlas = out.atlas ?? null;
      // Everything the new pane needs is made first, off screen, what's showing left as it is: a few ms at a time between
      // frames (slicer) once something is showing, so on the landing page it's ready while the wheel is still turning,
      // and as it arrives only the swap is left. All at once as it arrived, it held the wheel up 70-130 ms in Safari
      // just as it settled (2026-12-04). The first build, with nothing showing yet, goes straight through.
      const pause = slicer(() => gen !== buildGen.current, shownArt.current ? 6 : Infinity);
      const painterNext = dropPainter(src, size, params, beads.box.k); // in the droplets' layer's px
      // The fog's layers keep their full extent (the pane's soft edges are laid on after the mist is pushed in: compose);
      // the clear cover underneath, drawn into the scene once, gets them now.
      const layer = (data: Uint8ClampedArray<ArrayBuffer>, edges = false) => {
        const c = document.createElement("canvas");
        c.width = c.height = size;
        const o = c.getContext("2d")!;
        o.putImageData(new ImageData(data, size, size), 0, 0);
        if (edges) feather(o, f.wide, size, pad, f.fill, !!f.centred);
        return c;
      };
      // Underneath: the side tint (the window beside the cover in the colours of its edge there, as seen through the
      // mist: side-tint.ts; round a centred one, those colours in full out to the window's edges), then the clear
      // (dimmed) cover, with the same bleed.
      const tg = f.centred ? null : tintGeometry(f, W, H, edge);
      const painted = f.centred ? (out.surround ?? null) : tg && sideTint > 0 ? paintTint(tg, tintColours(out.clear, size, coverBox, tg.side, out.scene), W, H, sideTint, sideTintFar) : null;
      const tintedNext = painted && tintCanvas(painted);
      if (!(await pause())) return;
      // The scene canvas's picture, drawn off screen at its size (art.ts fitCanvas) and copied onto it as the cover goes up.
      const ks = Math.min(2, dpr);
      const sceneNext = blank(Math.round(W * ks), Math.round(H * ks));
      const sctx = sceneNext.getContext("2d")!;
      sctx.setTransform(ks, 0, 0, ks, 0, 0);
      drawBleed(sctx, art, f, W, H, glow, tintedNext);
      const paneBackNext = f.fill
        ? null
        : (() => {
            const kb = sceneNext.width / W;
            const back = blank(size);
            back.getContext("2d")!.drawImage(sceneNext, (f.ox - edge) * kb, (f.oy - edge) * kb, span * kb, span * kb, 0, 0, size, size);
            return back;
          })();
      if (!(await pause())) return;
      const clearSrcNext = layer(out.clear, true);
      if (!(await pause())) return;
      const clearRawNext = layer(out.clear); // unfeathered, for the stage (misted)
      if (!(await pause())) return;
      // The scene canvas is pushed in about its origin (up to 1 + zoom%), so its edges spread past the fog canvas, which
      // stays put; there the clear cover would show beside the fog's faded edge. It's left out of those strips (the fog
      // covers the rest of it, but where wipes and trails cut through), and fades back in from each strip's inner edge to
      // where its own edge fade is full: cut off square, a wipe across the line showed it as a hard edge. Only on sides
      // where the fog canvas ends inside the window: where it reaches the window's edge (a full-screen pane's top and
      // bottom on a portrait phone), what spreads past it is off screen, and a strip left out there would show in a wipe
      // as the blurred glow beneath.
      {
        const [ox0, oy0] = getComputedStyle(baseRef.current!).transformOrigin.split(" ").map(parseFloat);
        const spread = (d: number, inside: boolean) => (inside ? Math.max(0, Math.ceil(((zoomPct || 0) / 100) * d * q)) : 0);
        const [x0, y0] = [f.ox - edge, f.oy - edge];
        const [l, t] = [spread(ox0 - x0, x0 > 0), spread(oy0 - y0, y0 > 0)];
        const [r, b] = [spread(x0 + span - ox0, x0 + span < W), spread(y0 + span - oy0, y0 + span < H)];
        const inset = blank(size);
        const o = inset.getContext("2d")!;
        o.drawImage(clearSrcNext, 0, 0);
        o.globalCompositeOperation = "destination-in";
        const fade = fadeStops(f.wide, size, pad, f.fill, !!f.centred);
        for (const [horizontal, cut0, cut1, stops] of [[true, l, r, fade.h], [false, t, b, fade.v]] as const) {
          if (!cut0 && !cut1) continue;
          const g = horizontal ? o.createLinearGradient(0, 0, size, 0) : o.createLinearGradient(0, 0, 0, size);
          for (const [at, a] of softCut(stops, size, cut0, cut1, 40 * q)) g.addColorStop(at, `rgba(0,0,0,${a})`);
          o.fillStyle = g;
          o.fillRect(0, 0, size, size);
        }
        sctx.drawImage(inset, f.ox - edge, f.oy - edge, span, span);
        freeCanvases(inset);
      }
      if (!(await pause())) return;
      // The droplets, in the droplets' layer's px.
      const beadLayer = (data: Uint8ClampedArray<ArrayBuffer>) => {
        const c = blank(beads.box.w, beads.box.h);
        c.getContext("2d")!.putImageData(new ImageData(data, beads.box.w, beads.box.h), 0, 0);
        return c;
      };
      const sceneSrcNext = layer(out.scene);
      if (!(await pause())) return;
      const lensSrcNext = thin(beadLayer(out.lenses));
      const atlasNext = atlas && blank(atlas.width, atlas.height);
      atlasNext?.getContext("2d")!.putImageData(new ImageData(atlas!.data, atlas!.width, atlas!.height), 0, 0);
      if (!(await pause())) return;
      const specksSrcNext = layer(out.specks);
      if (!(await pause())) return;
      const edgeFadeNext = f.fill
        ? null
        : (() => {
            const m = blank(size);
            const o = m.getContext("2d")!;
            o.fillStyle = "#000";
            o.fillRect(0, 0, size, size);
            feather(o, f.wide, size, pad, f.fill, !!f.centred);
            return m;
          })();
      // The thick pane's layers, likewise (null if superseded on the way).
      type Thick = { scene: HTMLCanvasElement; lens: HTMLCanvasElement; specks: HTMLCanvasElement };
      const thickLayers = async (t: FogResult, pause: () => Promise<boolean>): Promise<Thick | null> => {
        if (!(await pause())) return null;
        const scene = layer(t.scene);
        if (!(await pause())) return null;
        const lens = thin(beadLayer(t.lenses));
        if (!(await pause())) return null;
        const specks = layer(t.specks);
        return { scene, lens, specks };
      };
      const thickNext = thicker && (await thickLayers(thicker, pause));
      if (gen !== buildGen.current) return;
      // A new cover on the landing page waits for the wheel to arrive at its song (`hold`).
      if (newCover && held.current) {
        await new Promise<void>((go) => released.current.push(go));
        if (gen !== buildGen.current) return;
      }
      // The swap.
      if (shownArt.current && newCover) freeze();
      {
        const { ctx } = fitCanvas(baseRef.current!); // the same size as sceneNext (the window's, unless it changed since)
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(sceneNext, 0, 0);
        ctx.restore();
      }
      freeCanvases(sceneNext, paneBack.current, clearSrc.current, clearRaw.current, sceneSrc.current, lensSrc.current, specksSrc.current, edgeFade.current);
      painter.current = painterNext;
      hides.current = { base: opacity * 0.92, thick: thickened(params, thickMax).opacity * 0.92 };
      tinted.current = tintedNext;
      paneBack.current = paneBackNext;
      clearSrc.current = clearSrcNext;
      clearRaw.current = clearRawNext;
      sceneSrc.current = sceneSrcNext;
      lensSrc.current = lensSrcNext;
      freeCanvases(...(lensAtlas.current?.canvases ?? []));
      lensAtlas.current = atlas && atlasNext ? { canvases: [atlasNext, blank(atlas.width, atlas.height)], shown: 0, places: atlas.places, push: lensPush, hide: opacity * 0.92, pane: gen } : null;
      lensPane.current = { id: gen, reach: lensReach(lensKept, origin), k: beads.box.k, refraction: params.refraction };
      if (atlas) refractor.current?.pane(gen, { src, size, params: { refraction: params.refraction, brightness: params.brightness }, box: beads.box, drops: lensKept });
      swappedGen.current = gen;
      specksSrc.current = specksSrcNext;
      edgeFade.current = edgeFadeNext;
      // Keep earlier wipes and run trails across rebuilds, resizes and bleed changes, pinned to the cover.
      const was = geom.current;
      const carry = (old: FadingLayer | null) => {
        if (old && old.size === size && was.pad === pad) return old;
        if (!old || !was.cover) return new FadingLayer(size);
        const k = coverPx / was.cover;
        return old.carried(size, k, pad - was.pad * k);
      };
      const carryCanvas = (old: HTMLCanvasElement | null) => {
        if (old && old.width === size && was.pad === pad) return old;
        const m = blank(size);
        if (old && was.cover) {
          const k = coverPx / was.cover;
          m.getContext("2d")!.drawImage(old, pad - was.pad * k, pad - was.pad * k, old.width * k, old.height * k);
        }
        return m;
      };
      // The drops left where runs stopped are on the droplets' layer: onto the new one, pinned to the cover likewise.
      const carryBeads = (old: FadingLayer | null) => {
        const [wb, nb] = [was.beads, beads.box];
        if (old && wb && old.size === nb.w && old.h === nb.h && wb.x === nb.x && wb.y === nb.y && wb.k === nb.k) return old;
        if (!old || !wb || !was.cover) return new FadingLayer(nb.w, nb.h);
        const K = coverPx / was.cover;
        const c = beadsCarry(wb, nb, K, pad - was.pad * K);
        return old.moved(nb.w, nb.h, c.s, c.x, c.y);
      };
      mask.current = carry(mask.current);
      clearness.current = carry(clearness.current);
      restDrops.current = carryBeads(restDrops.current);
      swept.current = carryCanvas(swept.current);
      if (wash.current && wash.current.width !== size) {
        wash.current = blank(size); // painted afresh for the new pane (the splash's clock repaints it, or fills it once done)
        if (splashing.current?.doneAt || splashing.current?.reduced) wash.current.getContext("2d")!.fillRect(0, 0, size, size);
        washN.current++;
      }
      // Drops mid-run carry on over a new cover, but not into a new layout (a resize): they're in the old one's pixels.
      if (coverPx !== was.cover || pad !== was.pad) {
        drips.current = [];
        const k = coverPx / was.cover;
        const shift = pad - was.pad * k;
        rested.current = was.cover ? rested.current.map(({ d, at }) => ({ d, at: { x: at.x * k + shift, y: at.y * k + shift, r: at.r * k } })) : [];
      }
      allDrops.current = kept;
      const view: [number, number] = [Math.max(pad, (edge - f.ox) * q), Math.min(pad + coverPx, (W - f.ox + edge) * q)];
      geom.current = { cover: coverPx, pad, q, fade: fadeStops(f.wide, size, pad, f.fill, !!f.centred), dropFade, view, beads: beads.box };
      onScreen.current = { x: beads.paneX, y: beads.paneY, k: size / span, W };
      markZone.current = zone;
      settle();
      for (const c of [fogRef.current!, easeRef.current!]) {
        c.width = c.height = size;
        Object.assign(c.style, { left: `${beads.paneX}px`, top: `${beads.paneY}px`, width: `${span}px`, height: `${span}px` });
      }
      for (const c of [beadsRef.current!, dropsRef.current!]) {
        [c.width, c.height] = [beads.box.w, beads.box.h];
        Object.assign(c.style, { left: `${beads.css.left}px`, top: `${beads.css.top}px`, width: `${beads.css.width}px`, height: `${beads.css.height}px` });
      }
      zoom.current.ox = origin.ox;
      zoom.current.oy = origin.oy;
      zoom.current.reach = Math.max(Math.hypot(originX, originY), Math.hypot(W - originX, originY), Math.hypot(originX, H - originY), Math.hypot(W - originX, H - originY));
      // The thick pane: a new cover's own if it came along, else none until it lands. Settings changes keep the previous
      // one meanwhile, stretched to the new size.
      const setThick = (t: Thick | null) => {
        freeCanvases(thickSrc.current, thickLensSrc.current, thickSpecksSrc.current);
        thickSrc.current = t?.scene ?? null;
        thickLensSrc.current = t?.lens ?? null;
        thickSpecksSrc.current = t?.specks ?? null;
      };
      if (!thickJob || waitThick) setThick(thickNext);
      else if (newCover) setThick(null);
      // The drops runs left on the glass see the new cover through them, each still as strong as it was.
      if (newCover) {
        const rd = restDrops.current;
        const shows = (at: { x: number; y: number; r: number }) => {
          const b = toBeads(beads.box, at);
          return b.x >= 0 && b.y >= 0 && b.x < rd.size && b.y < rd.h && rd.alphaAt(Math.floor(b.x), Math.floor(b.y)) > 0;
        };
        rested.current = rested.current.filter(({ at }) => shows(at));
        const hide = mixHide(hides.current, thickSrc.current ? thick.current : 0);
        if (rested.current.length) rd.repaint((g) => rested.current.forEach(({ d, at }) => paintBead(g, painter.current!, beads.box, d, at, d.e, hide, 1, lensPush)));
      }
      if (grown.current.length) paintGrown(); // the new cover through them, at the new size
      drawNow(); // at once: the canvas was just cleared (resized)
      built.current = true;
      if (!announced.current) {
        announced.current = true;
        readyRef.current?.();
      }
      void write(false).then(() => {
        updateHaze();
        compose();
      });
      shownArt.current = art;
      thaw();
      if (thickJob && !waitThick)
        void thickJob.then(async (t) => {
          if (!t || gen !== buildGen.current) return;
          const next = await thickLayers(t, slicer(() => gen !== buildGen.current));
          if (!next || gen !== buildGen.current) return;
          setThick(next);
          compose();
        });
    };
    // Slider drags and window resizes settle before rebuilding, and so do covers coming quicker than that (a key held
    // down on the landing wheel); any other new cover starts at once.
    let timer = 0;
    const schedule = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => void build(), 80);
    };
    const now = performance.now();
    const coverNow = art !== lastCover.current.art && now - lastCover.current.at > 80;
    if (art !== lastCover.current.art) lastCover.current = { art, at: now };
    if (built.current && !coverNow) schedule();
    else void build();
    // Rebuilt only when the backdrop really changes: its size (a window resized, a device turned), the layout, or the
    // screen's pixel density (a window moved to another display). Not as a phone's toolbars come and go.
    const resized = () => {
      const s = sized.current;
      const { W, H } = baseRef.current ? backdropSize(baseRef.current) : { W: 0, H: 0 };
      if (!s || s.W !== W || s.H !== H || s.dpr !== (window.devicePixelRatio || 1) || s.wide !== wideNow()) schedule();
    };
    const observer = new ResizeObserver(resized);
    if (baseRef.current?.parentElement) observer.observe(baseRef.current.parentElement);
    let dppx = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    const onDppx = () => {
      dppx.removeEventListener("change", onDppx);
      dppx = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      dppx.addEventListener("change", onDppx);
      resized();
    };
    dppx.addEventListener("change", onDppx);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      dppx.removeEventListener("change", onDppx);
    };
  }, [art, layout, wordmark, compose, drawNow, settle, paintGrown, write, updateHaze, freeze, thaw, density, opacity, blur, bloom, drops, dropSize, refraction, trails, patchiness, brightness, pane, glow, bleed, edgeSoft, thickOn, thickMax, zoomPct, sideTint, sideTintFar, liveNow]);

  // Wiping. With a mouse: click and drag. With a finger (or pen) on a song page that fits the window (nothing to scroll:
  // upright phones, tablets): rest, rub or drag along to wipe, from where it pressed; a finger thrown off swipes instead,
  // turning the song (paging.ts touchIntent; useSongTurn), and the browser's own drag is held off while that's told.
  // Elsewhere (the landing page, whose wheel a drag turns; a page that scrolls; the player, data-wipe-hold): press and
  // hold still for a moment (HOLD_MS), then drag; a quick drag stays the page's. (Song pages wiped at once from
  // 2026-11-08, then only after a hold from 2026-11-17, when swipes came to turn songs: too hard to start, 2026-11-19.)
  // It works over the song's title and artist too (on phones they sit on the fog), not on controls or the card row. The backdrop ignores the pointer, so
  // follow it at the window and map it onto the fog. With `tapDrip`, a quick tap on a droplet heavy enough to run (or a
  // mouse press on one, which would otherwise wipe it away) sends it down the glass instead, and the pointer shows a
  // hand over one.
  useEffect(() => {
    let last: { x: number; y: number } | null = null;
    let wiping: number | null = null; // the pointer that's wiping
    // A finger on the fog that isn't wiping yet: where it pressed and has been since (event times), when a hold would be
    // up, and whether it's told by its pace (a page that fits) or a hold.
    let hold: { id: number; x: number; y: number; timer: number; due: number; path: TouchPoint[]; pace: boolean } | null = null;
    // A finger wiping after a hold: where it pressed, and when (event time) the hold was complete (its path, if told by
    // its pace). A busy page can handle a drag's first moves late, after the hold's timer; their own timestamps still
    // tell that the finger moved (or was thrown) before the hold was up, so it was a drag after all: the wipe stands down
    // and the page (or the wheel) has the touch.
    let held: { x: number; y: number; due: number; path: TouchPoint[] | null } | null = null;
    const root = document.documentElement;
    const locate = (e: { clientX: number; clientY: number }) => {
      const c = fogRef.current;
      const m = mask.current;
      if (!c || !m) return null;
      const rect = c.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * m.size;
      const y = ((e.clientY - rect.top) / rect.height) * m.size;
      const inside = x >= 0 && y >= 0 && x <= m.size && y <= m.size;
      return { m, x, y, r: (p.brush / 2) * (m.size / rect.width), inside };
    };
    // The landing page's wheel (data-wheel) is a mouse's to click and drag; a finger held still on it wipes, and the
    // wheel lets go (a finger lands on a title more often than not: Chrome draws touches to the nearest one).
    const onControls = (e: PointerEvent) =>
      e.target instanceof Element &&
      (!!e.target.closest("button, input, select, textarea, a, [role=dialog], [data-backdrop-ui]:not([data-wheel]), [data-card-row]") ||
        (e.pointerType === "mouse" && !!e.target.closest("[data-wheel]")));
    /** How far round a tap reaches for a droplet, fog px: a fingertip's ~16 CSS px, a mouse pointer's ~6. */
    const reachOf = (at: NonNullable<ReturnType<typeof locate>>, e: PointerEvent) => (e.pointerType === "mouse" ? 6 : 16) * (at.r / (p.brush / 2));
    /** A tap or click on a runnable droplet: it runs down (an asked fall), and counts as playing with the fog. */
    const tapDrop = (e: PointerEvent) => {
      if (!p.tapDrip) return false;
      const at = locate(e);
      if (!at?.inside || !startRunRef.current(fogNow(), true, { x: at.x, y: at.y, reach: reachOf(at, e) })) return false;
      regrow.current = true; // the glass keeps a few big droplets in sight, as after the 💧
      wakeDrips.current();
      compose();
      haptic("tap");
      window.dispatchEvent(new Event(FOG_PLAYED));
      return true;
    };
    const overDrop = (e: PointerEvent) => {
      const at = p.tapDrip ? locate(e) : null;
      return !!at?.inside && dropNearRef.current(at.x, at.y, reachOf(at, e));
    };
    const stamp = (m: FadingLayer, x: number, y: number, r: number) => {
      const ctx = m.mark();
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(Math.min(0.99, 1 - p.softness), "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    const wipeTo = (at: NonNullable<ReturnType<typeof locate>>) => {
      window.dispatchEvent(new Event(FOG_PLAYED));
      // Stamp along the path so fast strokes stay continuous.
      const from = last ?? at;
      const steps = Math.max(1, Math.ceil(Math.hypot(at.x - from.x, at.y - from.y) / (at.r * 0.25)));
      for (let i = 1; i <= steps; i++) stamp(at.m, from.x + ((at.x - from.x) * i) / steps, from.y + ((at.y - from.y) * i) / steps, at.r);
      last = { x: at.x, y: at.y };
      // Wiping wins over running drops: one the stroke touches is wiped away, mid-run (its trail so far stays).
      for (const d of drips.current) {
        const s = dripProgress(d, fogNow());
        const o = dripAt(d, s);
        if (segmentDistance(o.x, o.y, from.x, from.y, at.x, at.y) < at.r + o.r) endDrip(d, s, false);
      }
      // Droplets condensed since the pane was built go with the wipe once it has cleared the glass at least halfway over
      // their middle, so none is left hidden under it for the 💧 to send running from clear glass (the baked ones are
      // part of the fog, and come back with it).
      const size = at.m.size;
      const condensed = grown.current.map((d) => ({ d, x: d.x * size, y: d.y * size }));
      const taken = new Set(wipedAway(condensed, from, at, at.r, (x, y) => at.m.alphaAt(Math.round(x), Math.round(y)) / 255).map((w) => w.d));
      if (taken.size) {
        grown.current = grown.current.filter((g) => !taken.has(g));
        paintGrown();
      }
      compose();
    };
    const noSelect = (on: boolean) => {
      root.style.userSelect = on ? "none" : "";
      root.style.webkitUserSelect = on ? "none" : "";
    };
    const endHold = () => {
      if (hold) clearTimeout(hold.timer);
      hold = null;
      if (wiping === null) noSelect(false);
    };
    const movedEarly = (x: number, y: number, t: number) => {
      if (!held || t > held.due) return false;
      return held.path ? touchIntent([...held.path, { t, x, y }]) === "swipe" : Math.hypot(x - held.x, y - held.y) > HOLD_SLOP;
    };
    // Nothing to scroll: the page fits the window.
    const fits = () => (document.scrollingElement ?? root).scrollHeight <= window.innerHeight + 1;
    // The fog takes the finger: it wipes from where it pressed, along the way it has come.
    const begin = (h: NonNullable<typeof hold>) => {
      clearTimeout(h.timer);
      hold = null;
      if (!claim(h.id, "fog")) return noSelect(false); // the wheel took it (a drag) first
      wiping = h.id;
      held = { x: h.x, y: h.y, due: h.due, path: h.pace ? h.path : null };
      navigator.vibrate?.(8); // a tick where there's one to give (Android): wiping has begun
      last = null;
      for (const pt of h.path) {
        const at = locate({ clientX: pt.x, clientY: pt.y });
        if (at) wipeTo(at);
      }
    };
    const standDown = () => {
      if (wiping !== null) giveBack(wiping, "fog");
      wiping = null;
      held = null;
      last = null;
      noSelect(false);
    };
    const onDown = (e: PointerEvent) => {
      if (onControls(e)) return;
      if (e.pointerType === "mouse") {
        if (e.button !== 0) return;
        const at = locate(e);
        if (!at?.inside) return;
        e.preventDefault(); // no text selection while wiping
        if (tapDrop(e)) return;
        wiping = e.pointerId;
        root.style.cursor = "grabbing";
        wipeTo(at);
        return;
      }
      if (!e.isPrimary || hold || wiping !== null || !locate(e)?.inside) return;
      noSelect(true); // a held finger mustn't start selecting the title instead
      const id = e.pointerId;
      const pace = !wordmark /* cover swap trial (was layout !== "fill": not the landing page) */ && !(e.target instanceof Element && e.target.closest("[data-wipe-hold]")) && fits();
      // Timed from the touch itself (its timestamp), not from when the page got round to handling it.
      const due = e.timeStamp + HOLD_MS;
      const timer = window.setTimeout(() => hold?.id === id && begin(hold), Math.max(0, due - performance.now()));
      hold = { id, x: e.clientX, y: e.clientY, timer, due, path: [{ t: e.timeStamp, x: e.clientX, y: e.clientY }], pace };
    };
    const onMove = (e: PointerEvent) => {
      if (hold && e.pointerId === hold.id) {
        hold.path.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
        if (hold.pace) {
          const intent = touchIntent(hold.path);
          if (intent === "swipe") endHold(); // thrown: the page's (a turn)
          else if (intent === "wipe") begin(hold);
        } else if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP) endHold(); // a drag: scrolling, or the wheel
        return;
      }
      if (wiping === null) {
        // A grab hand over the fog says it can be wiped; a pointing one over a droplet, that it can be sent running.
        if (e.pointerType === "mouse") root.style.cursor = onControls(e) || !locate(e)?.inside ? "" : overDrop(e) ? "pointer" : "grab";
        return;
      }
      if (e.pointerId !== wiping) return;
      if (movedEarly(e.clientX, e.clientY, e.timeStamp)) return standDown();
      if (held?.path && e.timeStamp <= held.due) held.path.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
      const at = locate(e);
      if (at) wipeTo(at);
    };
    const onUp = (e: PointerEvent) => {
      if (hold && e.pointerId === hold.id) {
        // Lifted before the hold was up, without moving off: a tap (on a landing wheel's title, the wheel's: it spins
        // or opens).
        if (e.type === "pointerup" && !(e.target instanceof Element && e.target.closest("[data-row]"))) tapDrop(e);
        endHold();
      }
      if (e.pointerId !== wiping) return;
      wiping = null;
      held = null;
      last = null;
      if (e.pointerType === "mouse") root.style.cursor = "grab";
      else {
        release(e.pointerId);
        noSelect(false);
      }
    };
    // While a finger wipes, the page mustn't scroll under it (the browser would take the touch away): its touchmoves are
    // cancelled; and on a page that fits, while it's still to be told whether it wipes or swipes (the browser takes a
    // finger that has moved 10-15 px, before a wiping pace can be told from a flick). Such a listener has to say so up
    // front (passive: false); it only cancels then.
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (wiping !== null && t && movedEarly(t.clientX, t.clientY, e.timeStamp)) return standDown();
      if ((wiping !== null || hold?.pace) && e.cancelable) e.preventDefault();
    };
    // A long press can bring up the browser's menu (Android) or a text selection: not while holding or wiping.
    const onContextMenu = (e: Event) => {
      if (hold || wiping !== null) e.preventDefault();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      endHold();
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("contextmenu", onContextMenu);
      root.style.cursor = "";
      noSelect(false);
    };
  }, [compose, endDrip, paintGrown, p.brush, p.softness, p.tapDrip, wordmark]); // cover swap trial (was layout)

  // Fog creeping back over the wipes in `refog` seconds (0 = never), with no visible steps (see FadingLayer).
  useEffect(() => {
    if (!p.refog) return;
    return fadeLoop(() => [mask.current], p.refog, composeSlow);
  }, [composeSlow, p.refog]);

  // The pane starts out freshly fogged when first shown. A song changing in place (the landing page) keeps the same
  // glass, wipes, trails, drops and thickening and all; only the cover behind it changes (see build). Its push-in and
  // thickening count from now, or from when the stage says (`clockFrom`: built under a moving cover, from its landing,
  // so the cover lands exactly where this pane has it).
  useEffect(() => {
    // In the fog's time (fog-clock.ts): the stage's moment (on the page's clock) is as long ago as it says.
    const from = clockFrom?.();
    shownAt.current = from === undefined ? fogNow() : fogNow() - (performance.now() - from);
    // Once, as the pane first shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fogging up: eases the thick pane in over `thicken` seconds from when the pane was first shown (0 = never),
  // recomposing a few times a second, which is plenty for a change this slow.
  useEffect(() => {
    if (!p.thicken) {
      thick.current = 0;
      compose();
      return;
    }
    // Four times a second until it's fully thick, then it stops.
    const clock = ticker((now) => {
      const t = Math.min(1, Math.max(0, thickT0.current + (now - shownAt.current) / (p.thicken * 1000)));
      const next = t * t * (3 - 2 * t);
      if (Math.abs(next - thick.current) > 0.003 || (t >= 1 && next !== thick.current)) {
        thick.current = next;
        composeSlow();
      }
      return t >= 1 ? "stop" : 250;
    });
    return clock.stop;
  }, [compose, composeSlow, p.thicken]);

  // The scene behind the glass slowly pushes in and out (Zoom amount, over Zoom duration, timed as the other styles'
  // CSS push-in), and the mist seen through the glass with it. The scene is a Web Animation the browser runs on its own,
  // smooth at any frame rate; the mist (drawn in drawFog, pushed in as far as the scene will be) is redrawn at most every
  // SLOW_MS, once the picture has moved half a pixel somewhere on screen, and only when the fog's drawing budget allows,
  // each drawing easing in over the time until the next (see composeSlow), so it moves on every frame with the scene.
  // Held still for reduced motion.
  useEffect(() => {
    const scene = baseRef.current;
    if (!scene) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const run = reduced ? null : pushInAnimation(p.zoom, p.zoomSecs);
    pushIn.current = run ? { zoom: p.zoom, secs: p.zoomSecs } : { zoom: 0, secs: 0 };
    let anim: Animation | null = null;
    const start = () => {
      scene.style.transform = "";
      if (!run) return;
      anim = scene.animate(run.keyframes, run.options);
      anim.startTime = fog.toReal(shownAt.current); // the same clock the mist reads (both count from the page's start)
    };
    // While the fog is paused (a card open) the push-in holds still: the animation is stopped and the scene kept at the
    // scale it had (zoomAt at the fog's paused moment, what the animation showed), then started afresh from there once
    // the fog goes on. Stopped rather than pause()d, so no browser can carry it on off the main thread meanwhile.
    const hold = () => {
      anim?.cancel();
      anim = null;
      if (run) scene.style.transform = `scale(${zoomAt((fog.now() - shownAt.current) / 1000, p.zoom, p.zoomSecs)})`;
    };
    if (fog.paused()) hold();
    else start();
    const offPause = fog.onPause(hold);
    const offResume = fog.onResume(start);
    let drawn = NaN; // the push-in last asked for
    const clock = ticker((now) => {
      const z = zoomAt((now - shownAt.current) / 1000, pushIn.current.zoom, pushIn.current.secs);
      if (Number.isNaN(drawn) || Math.abs(z - drawn) * zoom.current.reach >= 0.5) {
        drawn = z;
        composeSlow();
      }
      return run ? SLOW_MS : "stop";
    });
    return () => {
      clock.stop();
      offPause();
      offResume();
      anim?.cancel();
    };
  }, [composeSlow, p.zoom, p.zoomSecs]);

  useEffect(() => {
    dropLook.current = { film: 0.3 + 0.5 * p.opacity }; // the film the baked trails keep
  }, [p.opacity]);

  // Runs down the glass, from a droplet that shows as it should (not where the fog fades out, not under the writing,
  // not wiped or swept away) in the upper 70% of the cover and in sight (the window's upper 70%, clear of its sides).
  // One of its own (`ask` false): any big enough to run, bigger ones far likelier (by volume, r³); one run in three goes
  // all the way down, off the bottom edge of the pane, the others stop on the glass. One asked for (FogHandle.drip): one of the six biggest showing (bigger ones likelier),
  // falling off the bottom. One tapped (`at`, fog px, with how far round it a fingertip reaches): the runnable droplet
  // under it (dropNear), falling off the bottom as an asked one does. Returns whether one started.
  const toBottom = useRef(oneInThree());
  /** Where (x, y), as fractions of the fog layer, sits in the window's visible part: 0–1 across and down; NaN unplaced. */
  const inWindow = useCallback((x: number, y: number) => {
    const c = fogRef.current;
    const host = c?.parentElement;
    const w = parseFloat(c?.style.width ?? "");
    if (!c || !host?.clientWidth || !w) return [NaN, NaN] as const;
    return [(parseFloat(c.style.left) + x * w) / host.clientWidth, (parseFloat(c.style.top) + y * w) / host.clientHeight] as const;
  }, []);
  /** The runnable droplet nearest fog px (x, y), if it's under it (its own extent, or `reach` px round it, whichever is more). */
  const dropNear = useCallback((x: number, y: number, reach: number) => {
    const size = fogRef.current?.width ?? 0;
    const now = fogNow();
    let best: (typeof allDrops.current)[number] | null = null;
    let bestD = Infinity;
    for (const d of [...allDrops.current.filter((d) => d.canRun && !gone.current.has(d.i)), ...grown.current.filter((d) => now >= d.born + GROW_MS)]) {
      const dist = Math.hypot(d.x * size - x, d.y * size - y);
      if (dist <= Math.max(d.rd * (1 + d.wob * 1.5) * size * 1.2, reach) && dist < bestD) [best, bestD] = [d, dist];
    }
    return best;
  }, []);
  /**
   * How a droplet shows where it is (showsToRun): the pane's edge fade there, the writing, and how much of it is still
   * on the glass (the droplets' layer there: wipes and trails take it off; none outside the window).
   */
  const showing = useCallback((d: { i: number; x: number; y: number }) => {
    const fogC = fogRef.current;
    const size = fogC?.width ?? 0;
    const { fade, beads: box } = geom.current;
    const [x, y] = [d.x * size, d.y * size];
    const w = writing.current;
    const b = beadsRef.current;
    const at = box && toBeads(box, { x, y, r: 0 });
    const inBeads = !!b && !!at && at.x >= 0 && at.y >= 0 && at.x < b.width && at.y < b.height;
    return {
      edge: fogC && fade ? fadeAt(fade, size, x, y) : 0,
      nearText: !!w && x > w.box.x0 - w.fontPx && x < w.box.x1 + w.fontPx && y > w.box.y0 - w.fontPx && y < w.box.y1 + w.fontPx,
      grown: d.i >= GROWN_BASE,
      fogAlpha: inBeads ? b.getContext("2d")!.getImageData(Math.floor(at.x), Math.floor(at.y), 1, 1).data[3] : 0,
    };
  }, []);
  /** The droplet a tap at fog px (x, y) sends running: the runnable one under it, if it's in sight there. */
  const tappable = useCallback((x: number, y: number, reach: number) => {
    const d = dropNear(x, y, reach);
    return d && showsToRun(showing(d), true) ? d : null;
  }, [dropNear, showing]);
  useEffect(() => {
    // The hand over a droplet: only where a tap runs it. Judged once per droplet for a moment, not on every move (each
    // judgement reads the fog canvas back, which done often can make the browser take it off the GPU).
    let memo: { d: object; ok: boolean; t: number } | null = null;
    dropNearRef.current = (x, y, reach) => {
      const d = dropNear(x, y, reach);
      const now = performance.now();
      if (!d) return false;
      if (memo?.d !== d || now - memo.t > 300) memo = { d, ok: showsToRun(showing(d), true), t: now };
      return memo.ok;
    };
  }, [dropNear, showing]);
  const startRun = useCallback(
    (now: number, ask: boolean, at?: { x: number; y: number; reach: number }) => {
      if (splashing.current && !splashing.current.doneAt) return false; // a splash's water on the glass
      const fogC = fogRef.current;
      const size = fogC?.width ?? 0;
      const { cover, pad, fade } = geom.current;
      if (!built.current || !fogC || !swept.current || !cover || !fade || mask.current?.size !== size) return false;
      const lo = pad / size;
      const span = cover / size;
      const inArea = (d: { x: number; y: number }) => d.x > lo + span * 0.04 && d.x < lo + span * 0.96 && d.y > lo + span * 0.03 && d.y < lo + span * 0.7;
      const isGrown = (d: { i: number }) => d.i >= GROWN_BASE;
      const shows = (d: { i: number; x: number; y: number }) => showsToRun(showing(d), false);
      // In sight: the cover may be cropped by the window (its top and bottom on a wide one, its sides on a phone).
      const seen = (d: { x: number; y: number }) => {
        const [u, v] = inWindow(d.x, d.y);
        return u > 0.04 && u < 0.96 && v > 0.03 && v < 0.7;
      };
      let pool = [...allDrops.current.filter((d) => d.canRun && !gone.current.has(d.i)), ...grown.current.filter((d) => now >= d.born + GROW_MS)].filter(inArea);
      if (at) {
        const d = tappable(at.x, at.y, at.reach);
        pool = d ? [d] : [];
        ask = true;
      } else if (ask) {
        pool = pool.filter((d) => seen(d) && shows(d)).sort((a, b) => b.rd - a.rd);
        pool.length = Math.min(pool.length, STOCK + 2);
      } else pool = pool.filter(seen); // one of its own starts in sight too (on a phone's landing, half the cover is off it)
      for (let tries = 0; tries < 6 && pool.length; tries++) {
        let t = Math.random() * pool.reduce((sum, d) => sum + d.rd ** 3, 0);
        const k = pool.findIndex((d) => (t -= d.rd ** 3) <= 0);
        const d = pool.splice(k < 0 ? pool.length - 1 : k, 1)[0];
        if (!ask && !shows(d)) continue;
        if (isGrown(d)) {
          grown.current = grown.current.filter((g) => g !== d);
          paintGrown(now);
        } else gone.current.add(d.i);
        const [x, y] = [d.x * size, d.y * size];
        const full = ask || toBottom.current();
        const len = full ? size + d.rd * size * 1.5 - y : Math.min(cover * (0.15 + Math.random() * 0.25), pad + cover * 0.97 - y);
        const shape = { e: d.e, wob: d.wob, ph: d.ph };
        const run = ask ? newFall(x, y, d.rd * size, len, now, cover, shape) : newDrip(x, y, d.rd * size, len, now, cover, !full, shape);
        run.absorb = pathDrops(run, [...allDrops.current.filter((o) => !gone.current.has(o.i)), ...grown.current], size, d.i);
        drips.current.push(run);
        return true;
      }
      return false;
    },
    [inWindow, paintGrown, showing, tappable],
  );
  useEffect(() => {
    startRunRef.current = startRun;
  }, [startRun]);

  /**
   * Once the 💧 has been used, the glass keeps STOCK big droplets for it in sight: when fewer of its biggest are left
   * there (and those condensed since), a new one condenses somewhere clear of them in the upper part of what's in sight
   * of the cover, growing to a size among the biggest baked ones, shaped like one of them. Never on a run's trail or a
   * wipe until it has fogged over completely (nor in the way of a run still going): a droplet doesn't form where the
   * glass has been cleared until the mist is back. Returns false if it found nowhere to grow one.
   */
  const condense = useCallback((now: number) => {
    // Nowhere while a splash's wash still shows (the whole pane has been cleared: the mist isn't back yet).
    if (splashing.current && (!splashing.current.doneAt || washK.current * 255 >= SHOWS_FROM)) return false;
    const size = fogRef.current?.width ?? 0;
    const { cover, pad, fade } = geom.current;
    const runners = allDrops.current.filter((d) => d.canRun).sort((a, b) => b.rd - a.rd);
    if (!size || !cover || !fade || !runners.length) return false;
    const big = runners[Math.min(STOCK + 1, runners.length - 1)].rd;
    const seen = (d: { x: number; y: number }) => {
      const [u, v] = inWindow(d.x, d.y);
      return u > 0.04 && u < 0.96 && v > 0.03 && v < 0.7;
    };
    const left = [...runners.filter((d) => d.rd >= big && !gone.current.has(d.i) && seen(d)), ...grown.current];
    if (left.length >= STOCK) return true;
    const w = writing.current;
    const lo = pad / size;
    const span = cover / size;
    for (let tries = 0; tries < 60; tries++) {
      const x = lo + span * (0.06 + Math.random() * 0.88);
      const y = lo + span * (0.05 + Math.random() * 0.55);
      const [u, v] = inWindow(x, y);
      if (!(u > 0.06 && u < 0.94 && v > 0.05 && v < 0.6)) continue;
      const nearText = !!w && x * size > w.box.x0 - w.fontPx && x * size < w.box.x1 + w.fontPx && y * size > w.box.y0 - w.fontPx && y * size < w.box.y1 + w.fontPx;
      if (fadeAt(fade, size, x * size, y * size) < 0.6 || nearText || left.some((o) => Math.hypot(o.x - x, o.y - y) < span * 0.08)) continue;
      const like = runners[Math.floor(Math.random() * Math.min(runners.length, STOCK + 2))];
      const rd = big + Math.random() * (runners[0].rd - big);
      const rx = rd * (1 + like.wob * 1.5);
      // Not on another droplet, grown in full (two touching would have run together).
      const self = { x, y, rx, ry: rx * like.e };
      if (allDrops.current.some((o) => !gone.current.has(o.i) && dropsTouch(self, o)) || grown.current.some((o) => dropsTouch(self, o))) continue;
      // Clear of trails and wipes still showing (all of what it'd cover, rim and all, and a little more) and of runs
      // going on.
      const reach = rx * size * 1.3 + 2;
      const [fx, fy] = [x * size, y * size];
      if (clearness.current?.showsNear(fx, fy, reach) || mask.current?.showsNear(fx, fy, reach) || inRunsWay(fx, fy, reach, drips.current)) continue;
      grown.current.push({ i: GROWN_BASE + grownCount.current++, x, y, rd, rx, ry: rx * like.e, e: like.e, wob: like.wob, ph: Math.random() * 6.3, canRun: true, born: now });
      return true;
    }
    return false;
  }, [inWindow]);

  // The runs' clock: drops running down (several at once when they start closer together than they last) and droplets
  // condensing. Runs of its own: the first starts `dripFirst` seconds after the pane is shown, then one at most every
  // `dripEvery` seconds (start to start, 1–2× that apart); off for reduced motion (one asked for still runs).
  useEffect(() => {
    const auto = !!p.autoDrips && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gap = () => p.dripEvery * 1000 * (1 + Math.random());
    let next = auto ? fogNow() + (p.dripFirst ?? 2) * 1000 : Infinity;
    let nextGrow = 0;
    // Every frame while a drop runs or a droplet grows; between runs it sleeps until the next one is due.
    const clock = ticker((now) => {
      const running = drips.current;
      for (const d of running) {
        const s = dripProgress(d, now);
        // Its spot is taken off the glass once it has moved off it (its trail clears the glass there, as big as the
        // drop); until then it covers its old self exactly.
        if (!d.leftSpot && s * d.len >= d.r * 0.6) {
          d.leftSpot = true;
          takeDrop(d.x0, d.y0, ...dripSpot(d), false);
        }
        // Droplets in its path go as its front reaches them, and those it would stop on when it stops.
        const front = dripFront(d, s, now);
        while (d.absorb[d.taken] && d.absorb[d.taken].y - d.absorb[d.taken].ry <= front) {
          const o = d.absorb[d.taken++];
          takeDrop(o.x, o.y, o.rx, o.ry, o.clear); // one only overlapping the run's spot just goes, no clear dot
          if (o.i < GROWN_BASE) gone.current.add(o.i);
          else {
            grown.current = grown.current.filter((g) => g.i !== o.i);
            paintGrown(now);
          }
        }
        if (s >= 1) endDrip(d, 1, d.rests); // replaces drips.current; `running` stays as it was
      }
      if (now >= next && built.current) next = startRun(now, false) ? now + gap() : now + 2000;
      let growing = false;
      if (regrow.current && built.current) {
        if (now >= nextGrow) nextGrow = now + (condense(now) ? 800 + Math.random() * 800 : 1000);
        growing = grown.current.some((g) => now < g.born + GROW_MS + 100);
        if (growing) paintGrown(now);
      }
      if (running.length || growing) {
        compose();
        return "frame";
      }
      if (!built.current) return auto || regrow.current ? 250 : "stop"; // waits for the pane to be built
      const due = Math.min(next, regrow.current ? nextGrow : Infinity);
      return due === Infinity ? "stop" : Math.max(16, due - now);
    });
    wakeDrips.current = clock.wake;
    return () => {
      clock.stop();
      wakeDrips.current = () => {};
      drips.current = [];
      compose();
    };
  }, [compose, condense, endDrip, paintGrown, startRun, takeDrop, p.autoDrips, p.dripFirst, p.dripEvery]);

  // Run trails and their water fog over again in `dripFade` seconds (0 = never), as smoothly as the wipes.
  useEffect(() => {
    if (!p.dripFade) return;
    // FadingLayer's seconds are a time constant (about a third is left after them); a third of the setting leaves ~3%
    // at the set time, so the trail has fogged over by then, as the label says.
    return fadeLoop(() => [clearness.current, restDrops.current], p.dripFade / 3, composeSlow);
  }, [composeSlow, p.dripFade]);

  // Its canvases let go once it's gone (Safari kept their pixels: art.ts freeWhenGone).
  const root = useRef<HTMLDivElement>(null);

  // The splash (splash.ts): the water comes down the whole window, simulated (splash-sim.ts), and shows the glass washed
  // wherever it has been; once it has run off and its beads have dried, the glass takes the wash over from it (where the
  // water went), and the fog, the droplets with it, those condensed since, drops running and those resting where runs
  // stopped are gone there. The wash then fades evenly away over Fog returns after a splash, the fog and its droplets
  // coming back with it. With reduced motion there's no water: the glass clears over 400 ms. Where there's no WebGL2
  // the glass is washed in a front like the water's (splash.ts frontY), unseen.
  useEffect(() => {
    const LIP = 6; // CSS px behind the front's leading edge
    const fill = () => {
      const w = wash.current!;
      const g = w.getContext("2d")!;
      g.globalAlpha = 1;
      g.fillRect(0, 0, w.width, w.height);
      washN.current++;
    };
    // Whether fog px (fx, fy) lies above the front `t` s in, on a window H CSS px tall.
    const aboveFront = (sp: NonNullable<typeof splashing.current>, t: number, H: number) => {
      const { x: px, y: py, k } = onScreen.current;
      return (fx: number, fy: number) => py + fy / k < frontY(px + fx / k, t, sp.ph, H, sp.tune) - LIP;
    };
    const paintWash = (sp: NonNullable<typeof splashing.current>, t: number, H: number) => {
      const w = wash.current!;
      const size = w.width;
      const g = w.getContext("2d")!;
      g.clearRect(0, 0, size, size);
      if (sp.base > 0) {
        g.globalAlpha = sp.base; // an earlier wash still showing this much stays where the water hasn't got to yet
        g.fillRect(0, 0, size, size);
        g.globalAlpha = 1;
      }
      const { x: px, y: py, k } = onScreen.current;
      const step = Math.max(2, 3 * k);
      g.beginPath();
      g.moveTo(0, -1);
      for (let fx = 0; ; fx += step) {
        const x = Math.min(fx, size);
        g.lineTo(x, (frontY(px + x / k, t, sp.ph, H, sp.tune) - LIP - py) * k);
        if (x >= size) break;
      }
      g.lineTo(size, -1);
      g.closePath();
      g.fill();
      washN.current++;
    };
    // Everything on the glass above the front goes with it.
    const takeAbove = (sp: NonNullable<typeof splashing.current>, t: number, H: number, now: number) => {
      const above = aboveFront(sp, t, H);
      const size = fogRef.current?.width ?? 0;
      for (const d of [...drips.current]) {
        const s = dripProgress(d, now);
        const o = dripAt(d, s);
        if (above(o.x, o.y)) endDrip(d, s, false);
      }
      const kept = grown.current.filter((d) => !above(d.x * size, d.y * size));
      if (kept.length !== grown.current.length) {
        grown.current = kept;
        paintGrown(now);
      }
    };
    // The whole pane washed (or, from the simulated water, where it went: `mask`, one byte a cell of `cell` CSS px from
    // the window's top left), and everything that was on the glass gone with it.
    const washedAll = (sp: NonNullable<typeof splashing.current>, now: number, mask?: { data: Uint8Array; w: number; h: number; cell: number } | null) => {
      if (!mask) fill();
      else {
        const m = blank(mask.w, mask.h);
        const mg = m.getContext("2d")!;
        const img = mg.createImageData(mask.w, mask.h);
        for (let i = 0; i < mask.data.length; i++) img.data[i * 4 + 3] = mask.data[i];
        mg.putImageData(img, 0, 0);
        const w = wash.current!;
        const g = w.getContext("2d")!;
        g.clearRect(0, 0, w.width, w.height);
        if (sp.base > 0) {
          g.globalAlpha = sp.base;
          g.fillRect(0, 0, w.width, w.height);
          g.globalAlpha = 1;
        }
        const { x: px, y: py, k } = onScreen.current;
        g.imageSmoothingEnabled = true;
        g.drawImage(m, -px * k, -py * k, mask.w * mask.cell * k, mask.h * mask.cell * k);
        washN.current++;
      }
      for (const d of [...drips.current]) endDrip(d, dripProgress(d, now), false);
      if (grown.current.length) {
        grown.current = [];
        paintGrown(now);
      }
      restDrops.current?.clear();
      rested.current = [];
      sp.doneAt = now;
      washK.current = 1;
    };
    splashRef.current = () => {
      const tune = savedSplash();
      const c = fogRef.current;
      const host = root.current;
      const scene = baseRef.current;
      // Not while the fog is paused (a card open over it: a shake then would only splash once the card had closed).
      if (!tune.on || !built.current || !c || !host || !scene || splashBusy() || fog.paused()) return false;
      const was = splashing.current;
      was?.clock?.stop();
      was?.water?.dispose();
      const size = c.width;
      if (wash.current?.width !== size) wash.current = blank(size);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const ph = frontShape((Math.random() * 2 ** 32) >>> 0);
      const sp: NonNullable<typeof splashing.current> = { t0: fogNow(), ph, tune, reduced, water: null, waterEnd: 0, doneAt: 0, base: was ? washK.current : 0, clock: null };
      splashing.current = sp;
      if (!reduced)
        sp.water = createWaterSim(host, scene, {
          seed: (Math.random() * 1e6) | 0,
          tune,
          sceneBox: () => {
            const [hb, sb] = [host.getBoundingClientRect(), scene.getBoundingClientRect()];
            return { x: sb.left - hb.left, y: sb.top - hb.top, w: sb.width, h: sb.height };
          },
        });
      if (reduced) {
        fill();
        washK.current = sp.base;
      }
      haptic("splash");
      window.dispatchEvent(new Event(FOG_PLAYED));
      sp.clock = ticker((now) => {
        if (splashing.current !== sp) return "stop";
        const t = (now - sp.t0) / 1000;
        const H = host.clientHeight;
        if (!sp.doneAt) {
          if (sp.reduced) {
            washK.current = Math.max(sp.base, washRamp(t));
            washN.current++;
            if (t >= REDUCED_CLEAR_S) washedAll(sp, now);
          } else if (sp.water) {
            // The simulated water shows the washed glass itself while it runs; once it's gone, the glass takes over
            // where it went.
            sp.water.advance(t);
            if (t >= sp.water.duration) {
              washedAll(sp, now, sp.water.wetMask());
              // It stays, its last frame (the washed glass) on show, until the fog has been drawn washed, at a frame to
              // come: gone at once, the fog under it showed unwashed for a frame or two (the user, 2026-12-08: "there's
              // a flash after the water down").
              sp.waterEnd = fogNow();
            } else sp.water.draw();
          } else if (t >= tune.secs) washedAll(sp, now);
          else {
            washK.current = 1;
            // A frame ahead: the fog is drawn at the next frame, the water now.
            paintWash(sp, t + 1 / 60, H);
            takeAbove(sp, t, H, now);
          }
          compose();
        } else {
          if (sp.water && drawnAt.current > sp.waterEnd) {
            sp.water.dispose();
            sp.water = null;
          }
          const k = washStrength((now - sp.doneAt) / 1000, tune.back);
          if (k !== washK.current) {
            washK.current = k;
            composeSlow();
          }
        }
        if (sp.doneAt && washK.current <= 0) {
          splashing.current = null;
          if (wash.current) wash.current.width = wash.current.height = 0;
          wash.current = null;
          washN.current++;
          compose();
          return "stop";
        }
        return sp.water || !sp.doneAt ? "frame" : Math.max(16, tune.back * 5); // the fade: a redraw every 0.5% at most
      });
      return true;
    };
  }, [compose, composeSlow, endDrip, paintGrown, splashBusy]);
  // A splash going on stops with the pane, its water let go of.
  useEffect(
    () => () => {
      const sp = splashing.current;
      sp?.clock?.stop();
      sp?.water?.dispose();
      splashing.current = null;
    },
    [],
  );
  useEffect(() => {
    const el = root.current;
    return () => freeWhenGone(el);
  }, []);

  return (
    <div ref={root} className="absolute inset-0 overflow-hidden">
      {/* The scene behind the pane pushes in and out, the mist seen through the glass with it (the zoom loop drives both;
          the class only gives the origin); the glass itself (droplets, wipes, trails) stays put. */}
      <canvas ref={baseRef} data-stage-scene className={`animate-subtle-zoom h-full w-full ${layout === "centred" ? "zoom-centred" : ""}`} style={{ transformOrigin: zoomOrigin(layout), animation: "none" }} />
      {/* The glass, and its copy as it was crossfading out over a slow change (composeSlow), added together within their
          own group, so the mix is exact and the scene beneath shows through it as through either one. */}
      <div className="absolute inset-0 isolate">
        <canvas ref={fogRef} className="absolute" />
        <canvas ref={easeRef} aria-hidden className="absolute opacity-0 [mix-blend-mode:plus-lighter]" />
      </div>
      {/* The droplets on the glass, at the screen's px (beads.ts). */}
      <canvas ref={beadsRef} aria-hidden className="absolute" />
      <div ref={prevRef} aria-hidden className="pointer-events-none absolute inset-0 opacity-0">
        <canvas className="absolute inset-0 h-full w-full" />
        <canvas className="absolute" />
        <canvas className="absolute" />
      </div>
      <canvas ref={dropsRef} className="absolute" />
    </div>
  );
}

/** How often at most the fog is redrawn for its slow changes, the push-in among them (the scene itself moves every frame, on its own). */
const SLOW_MS = 100;

const blank = (width: number, height = width) => Object.assign(document.createElement("canvas"), { width, height });

/**
 * A mask or overlay (wipes, run trails, the water runs left) that fades away over time without visible steps. Canvas
 * alpha is 8-bit, so small fades round away and have to be applied in steps, which the eye sees as the fog returning
 * layer by layer. Here the fade is applied to `aged` in 25% steps, and between steps `aged` is drawn with an alpha
 * that eases towards the next one, so each applied step lands where the eye already is. New marks go to `fresh` at
 * full strength and join `aged` at the next step. Once nothing could show more than 0.4%, it's cleared outright (no
 * faint traces of old wipes).
 */
class FadingLayer {
  private px: [HTMLCanvasElement, HTMLCanvasElement] | null = null; // made at the first mark, let go once it's clear
  get aged() {
    return (this.px ??= [blank(this.size, this.h), blank(this.size, this.h)])[0];
  }
  get fresh() {
    return (this.px ??= [blank(this.size, this.h), blank(this.size, this.h)])[1];
  }
  private pending = 0; // fade accrued since the last applied step
  version = 0; // bumped whenever what drawOn draws changes
  private left = 0; // the most any mark can still show: 1 after a new one, 0 when there's nothing
  private marked = false; // `fresh` has marks not yet joined to `aged`

  /** `size` × `h` px (square unless `h` is given: the droplets' layer is the window's part of the pane). */
  constructor(
    readonly size: number,
    readonly h = size,
  ) {}

  /** Called on every new mark, so the fade loops sleeping while nothing faded wake up (see fadeLoop). */
  static readonly onMark = new Set<() => void>();

  /** The context to draw new marks with. */
  mark() {
    this.version++;
    this.marked = true;
    this.left = 1;
    for (const wake of FadingLayer.onMark) wake();
    return this.fresh.getContext("2d")!;
  }

  get live() {
    return this.left > 0;
  }

  /** Accrues `ms` of fading at 1/`seconds` per second (each applied share multiplies what's left, as it always has). */
  advance(ms: number, seconds: number) {
    if (!this.live) return;
    this.version++;
    this.pending += ms / 1000 / seconds;
    if (this.pending < 0.25) return;
    const a = Math.min(1, this.pending);
    const g = this.aged.getContext("2d")!;
    g.globalCompositeOperation = "destination-out";
    g.fillStyle = `rgba(0,0,0,${a})`;
    g.fillRect(0, 0, this.size, this.h);
    g.globalCompositeOperation = "source-over";
    this.left *= 1 - a;
    if (this.marked) {
      g.drawImage(this.fresh, 0, 0);
      this.fresh.getContext("2d")!.clearRect(0, 0, this.size, this.h);
      this.marked = false;
      this.left = 1;
    }
    this.pending = 0;
    if (this.left < 0.004) this.clear();
  }

  /** Draws the layer with the context's current composite operation and alpha, w × h, its top-left at (x, y). */
  drawOn(ctx: CanvasRenderingContext2D, w: number, h: number, x = 0, y = 0) {
    if (!this.live) return;
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * (1 - this.pending);
    ctx.drawImage(this.aged, x, y, w, h);
    ctx.globalAlpha = a;
    if (this.marked) ctx.drawImage(this.fresh, x, y, w, h);
  }

  /** Whether any mark still shows (as drawn now, from about 1%: see SHOWS_FROM) within `r` of (x, y). */
  showsNear(x: number, y: number, r: number) {
    if (!this.live) return false;
    const x0 = Math.max(0, Math.floor(x - r));
    const y0 = Math.max(0, Math.floor(y - r));
    const w = Math.min(this.size, Math.ceil(x + r)) - x0;
    const h = Math.min(this.h, Math.ceil(y + r)) - y0;
    if (w <= 0 || h <= 0) return false;
    const strength = (c: HTMLCanvasElement) => (c === this.aged ? 1 - this.pending : 1); // as drawOn draws them
    for (const c of this.marked ? [this.aged, this.fresh] : [this.aged])
      if (marksNear(c.getContext("2d")!.getImageData(x0, y0, w, h).data, w, h, x0, y0, x, y, r, strength(c))) return true;
    return false;
  }

  /** How strongly (x, y) is marked, 0–255. */
  alphaAt(x: number, y: number) {
    const at = (c: HTMLCanvasElement) => c.getContext("2d")!.getImageData(x, y, 1, 1).data[3];
    return this.live ? Math.max(at(this.aged) * (1 - this.pending), this.marked ? at(this.fresh) : 0) : 0;
  }

  /** The same marks in new colours: `paint` draws them all again at full strength; each keeps how strongly it shows. */
  repaint(paint: (g: CanvasRenderingContext2D) => void) {
    if (!this.live) return;
    this.version++;
    const full = blank(this.size, this.h);
    paint(full.getContext("2d")!);
    for (const c of [this.aged, this.fresh]) {
      const g = c.getContext("2d")!;
      g.globalCompositeOperation = "source-in"; // the new colour, at the alpha that was there
      g.drawImage(full, 0, 0);
      g.globalCompositeOperation = "source-over";
    }
  }

  clear() {
    this.version++;
    this.px = null;
    this.pending = 0;
    this.left = 0;
    this.marked = false;
  }

  /** The same marks on a layer of another size, scaled by `k` and shifted by `shift` px (to stay pinned to the cover). */
  carried(size: number, k: number, shift: number) {
    return this.moved(size, size, k, shift, shift);
  }

  /** The same marks on a layer w × h: a px at (x, y) here goes to (x·s + x0, y·s + y0) there. */
  moved(w: number, h: number, s: number, x0: number, y0: number) {
    const next = new FadingLayer(w, h);
    if (!this.px) return next;
    for (const [from, to] of [[this.aged, next.aged], [this.fresh, next.fresh]]) to.getContext("2d")!.drawImage(from, x0, y0, from.width * s, from.height * s);
    Object.assign(next, { pending: this.pending, left: this.left, marked: this.marked });
    return next;
  }
}

/**
 * Runs the fade of some layers, recomposing while any of them still shows: often enough that each recompose changes
 * the fade by at most ~0.5% (up to every frame for short fades), and once more when one finishes. Asleep while nothing
 * is fading; a new mark on any layer wakes it. Returns the stop.
 */
function fadeLoop(layers: () => (FadingLayer | null)[], seconds: number, compose: () => void) {
  const every = Math.min(100, Math.max(0, seconds * 5)); // ms per 0.5% of fade
  let prev = NaN; // NaN after sleeping: the time asleep didn't fade anything
  let drawn = 0;
  const clock = ticker((now) => {
    const live = layers().filter((l): l is FadingLayer => !!l?.live);
    if (!live.length) {
      prev = NaN;
      return "stop";
    }
    for (const l of live) l.advance(Number.isNaN(prev) ? 0 : now - prev, seconds);
    prev = now;
    const finished = live.some((l) => !l.live);
    if (finished || now - drawn >= every) {
      drawn = now;
      compose();
    }
    if (live.every((l) => !l.live)) {
      prev = NaN;
      return "stop";
    }
    return every < 16 ? "frame" : every;
  });
  FadingLayer.onMark.add(clock.wake);
  return () => {
    FadingLayer.onMark.delete(clock.wake);
    clock.stop();
  };
}

/** Marks all a droplet covers (plus a margin) on the swept or clearness layer; the soft edge falls outside it. */
function sweep(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) {
  const [a, b] = sweepRadii(rx, ry);
  const soft = Math.max(0.5, rx * 0.1);
  g.filter = `blur(${soft}px)`;
  g.fillStyle = "#000";
  g.beginPath();
  g.ellipse(x, y, a + 2 * soft, b + 2 * soft, 0, 0, Math.PI * 2);
  g.fill();
  g.filter = "none";
}

/**
 * The trail from the start to progress s: a little narrower than the drop, widening up into the spot it left, as big as
 * the drop was, and round at the top like it (trailHalf, trailTop). The rest of its spot (its rim and shadow) is taken
 * off the glass apart, as it leaves (takeDrop, not clear).
 */
function trailPath(d: Drip, s: number) {
  const n = Math.max(2, Math.ceil((s * d.len) / 3));
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (const [hw, up] of trailTop(d).slice(0, -1)) {
    left.push([d.x0 - hw, d.y0 - up]);
    right.push([d.x0 + hw, d.y0 - up]);
  }
  for (let i = 0; i <= n; i++) {
    const at = dripAt(d, (s * i) / n);
    const hw = trailHalf(d, (s * i) / n);
    left.push([at.x - hw, at.y]);
    right.push([at.x + hw, at.y]);
  }
  const path = new Path2D();
  path.moveTo(...left[0]);
  for (const pt of [...left.slice(1), ...right.reverse()]) path.lineTo(...pt);
  path.closePath();
  return path;
}

const mixHide = (h: { base: number; thick: number }, thickness: number) => h.base + (h.thick - h.base) * thickness;

let spriteCanvas: HTMLCanvasElement | null = null;

/**
 * Draws a drop with the droplet painter (so it looks exactly as its droplet was baked into the fog) at its current
 * place and size, `e` its elongation, at `alpha` (the fog layer's edge fade there).
 */
function paintDrop(ctx: CanvasRenderingContext2D, paint: ReturnType<typeof dropPainter>, d: Pick<Drip, "wob" | "ph">, at: { x: number; y: number; r: number }, e: number, hide: number, alpha: number, push?: Push): [number, number, number, number] {
  const ry = at.r * e;
  const box = Math.ceil(Math.max(at.r, ry) * (1 + d.wob * 1.5) + 2);
  const w = 2 * box + 1;
  const ox = Math.floor(at.x) - box;
  const oy = Math.floor(at.y) - box;
  const img = new ImageData(w, w);
  paint({ cx: at.x, cy: at.y, rx: at.r, ry, wob: d.wob, ph: d.ph }, hide, img.data, w, w, ox, oy, false, undefined, push);
  if (!spriteCanvas || spriteCanvas.width < w) spriteCanvas = blank(Math.max(w, 64));
  const g = spriteCanvas.getContext("2d")!;
  g.clearRect(0, 0, w, w);
  g.putImageData(img, 0, 0);
  const before = ctx.globalAlpha;
  ctx.globalAlpha = before * alpha;
  ctx.drawImage(spriteCanvas, 0, 0, w, w, ox, oy, w, w);
  ctx.globalAlpha = before;
  return [ox, oy, w, w];
}

/**
 * paintDrop on the droplets' layer: `at` in fog px, drawn in the layer's px (the painter's: dropPainter's k). Returns
 * where it drew, in the layer's px.
 */
function paintBead(ctx: CanvasRenderingContext2D, paint: ReturnType<typeof dropPainter>, box: BeadBox, d: Pick<Drip, "wob" | "ph">, at: { x: number; y: number; r: number }, e: number, hide: number, alpha: number, push?: Push) {
  ctx.setTransform(1, 0, 0, 1, -box.x, -box.y);
  const [x, y, w, h] = paintDrop(ctx, paint, d, { x: at.x * box.k, y: at.y * box.k, r: at.r * box.k }, e, hide, alpha, push);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return [x - box.x, y - box.y, w, h] as [number, number, number, number];
}

/** The atlas's droplets laid onto the droplets' canvas in their places (refraction.ts paintLenses). */
function drawLenses(g: CanvasRenderingContext2D, at: { canvases: [HTMLCanvasElement, HTMLCanvasElement]; shown: 0 | 1; places: Int32Array }) {
  const src = at.canvases[at.shown];
  const p = at.places;
  for (let n = 0; n < p.length; n += PLACE) g.drawImage(src, p[n + 4], p[n + 5], p[n + 2], p[n + 3], p[n], p[n + 1], p[n + 2], p[n + 3]);
}

/** Where the atlas's droplets go on the droplets' canvas, [x, y, w, h] each. */
function lensBoxes(p: Int32Array): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (let n = 0; n < p.length; n += PLACE) out.push([p[n], p[n + 1], p[n + 2], p[n + 3]]);
  return out;
}

type Face = (typeof FOG_FONTS)[number];

/** Seeded PRNG, so the hand-wobble and drips stay put while other settings change. */
function seeded(seed: number) {
  let v = seed;
  const next = () => ((v = (v * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < 4; i++) next(); // small seeds give tiny first values; skip them
  return next;
}

/**
 * Title and artist written into the fog with a fingertip, as two canvases the size of the fog layer:
 *  - clear: where the finger wiped (glyphs thickened into round-ended strokes, a little wobbly, plus drips that ran
 *    down from the bottoms of some letters);
 *  - ridges: the water the finger pushed aside, as small beads scattered along the stroke edges, and a bead at the end
 *    of each drip.
 */
async function fingerWriting(o: {
  size: number;
  cover: number;
  pad: number;
  q: number;
  /** The part of the cover across that's in the window (px), when not all of it. */
  view: [number, number] | null;
  title: string;
  artist: string;
  face: Face;
  textSize: number;
  finger: number;
  angle: number;
  x: number;
  y: number;
  drips: number;
  dripWidth: number;
  spacing: number;
}) {
  const make = () => {
    const c = document.createElement("canvas");
    c.width = c.height = o.size;
    return c;
  };
  // Resolve the app's next/font families (CSS variables) to real names for the canvas.
  const css = getComputedStyle(document.documentElement);
  const family = o.face.family.replace(/var\((--[\w-]+)\)/g, (_, v: string) => css.getPropertyValue(v).trim() || "serif");
  const titleSize = o.cover * 0.12 * o.textSize;
  await Promise.all([document.fonts.load(`${o.face.weight} ${titleSize}px ${family}`, o.title), document.fonts.load(`${o.face.weight} ${titleSize}px ${family}`, o.artist)]).catch(() => {});

  // 1. The glyphs, letter by letter with a little wobble, the block tilted by `angle` around its centre.
  const glyphs = make();
  const g = glyphs.getContext("2d")!;
  const rand = seeded(9001);
  const lines = [
    { text: o.title, size: titleSize },
    { text: o.artist, size: titleSize * 0.55 },
  ];
  // Fit the longest line to ~78% of the cover (of what's in the window of it), and keep it in the window.
  // Line width with the extra letter spacing (o.spacing is in ems).
  const widthOf = (l: (typeof lines)[number]) => {
    g.font = `${o.face.weight} ${l.size}px ${family}`;
    return g.measureText(l.text).width + o.spacing * l.size * Math.max(0, [...l.text].length - 1);
  };
  const widest = Math.max(...lines.map(widthOf));
  const [v0, v1] = o.view ?? [o.pad, o.pad + o.cover];
  const fit = Math.min(1, (Math.min(o.cover, v1 - v0) * 0.78) / Math.max(1, widest));
  const room = [v0 + (widest * fit) / 2 + (v1 - v0) * 0.06, v1 - (widest * fit) / 2 - (v1 - v0) * 0.06];
  const cx = room[0] > room[1] ? (v0 + v1) / 2 : Math.min(room[1], Math.max(room[0], o.pad + o.cover * o.x));
  const cy = o.pad + o.cover * o.y;
  const bottoms: { x: number; y: number; w: number; size: number; line: number }[] = [];
  g.translate(cx, cy);
  g.rotate((o.angle * Math.PI) / 180);
  g.fillStyle = "#000";
  g.textBaseline = "alphabetic";
  let y = -lines[0].size * fit * 0.25;
  for (const [li, l] of lines.entries()) {
    const fs = l.size * fit;
    g.font = `${o.face.weight} ${fs}px ${family}`;
    const chars = [...l.text];
    const gap = o.spacing * fs;
    const total = g.measureText(l.text).width + gap * Math.max(0, chars.length - 1);
    let x = -total / 2;
    for (const ch of chars) {
      const w = g.measureText(ch).width;
      const jy = (rand() - 0.5) * fs * 0.06;
      const rot = ((rand() - 0.5) * 4 * Math.PI) / 180;
      g.save();
      g.translate(x + w / 2, y + jy);
      g.rotate(rot);
      g.fillText(ch, -w / 2, 0);
      g.restore();
      // Any letter can drip (descenders too: water gathers at their tips). Punctuation can't.
      if (/[\p{L}\p{N}]/u.test(ch)) bottoms.push({ x: x + w / 2, y: y + jy, w, size: fs, line: li });
      x += w + gap;
    }
    y += fs * 0.95 + (li === 0 ? fs * 0.2 : 0);
  }

  // 2. Thicken into fingertip strokes: stamp the glyphs around a small circle (round ends and joins, even width).
  const clear = make();
  const c = clear.getContext("2d")!;
  const r = Math.max(1, titleSize * fit * 0.035 * o.finger);
  c.filter = `blur(${Math.max(0.6, o.q * 0.8)}px)`;
  for (let k = 0; k < 16; k++) c.drawImage(glyphs, Math.cos((k / 16) * Math.PI * 2) * r, Math.sin((k / 16) * Math.PI * 2) * r);
  c.drawImage(glyphs, 0, 0);
  c.filter = "none";

  // 3. Drips: a few letters shed a run of water downwards (gravity is straight down, whatever the tilt). Each starts
  //    where that letter's stroke reaches lowest (where the water gathers), found in the drawn strokes, so every drip
  //    hangs from ink rather than from the letter's empty box.
  const rot = (o.angle * Math.PI) / 180;
  const strokes = c.getImageData(0, 0, o.size, o.size).data;
  // Where the strokes are (bounding box, and a sample of stroke pixels for measuring contrast against the fog).
  const box = { x0: o.size, y0: o.size, x1: 0, y1: 0 };
  const samples: number[] = [];
  for (let i = 0, n = 0; i < strokes.length; i += 4 * 2) {
    if (strokes[i + 3] < 200) continue;
    const p = i / 4;
    const x = p % o.size;
    const y = (p - x) / o.size;
    box.x0 = Math.min(box.x0, x);
    box.y0 = Math.min(box.y0, y);
    box.x1 = Math.max(box.x1, x);
    box.y1 = Math.max(box.y1, y);
    if (n++ % 7 === 0) samples.push(p);
  }
  const lowest = (lx: number, ly: number, w: number, fs: number) => {
    const px0 = cx + lx * Math.cos(rot) - ly * Math.sin(rot);
    const py0 = cy + lx * Math.sin(rot) + ly * Math.cos(rot);
    let best: { x: number; y: number } | null = null;
    for (let x = Math.max(0, Math.round(px0 - w * 0.45)); x <= Math.min(o.size - 1, Math.round(px0 + w * 0.45)); x++) {
      for (let y = Math.min(o.size - 1, Math.round(py0 + fs * 0.3)); y >= Math.max(0, Math.round(py0 - fs)); y--) {
        if (strokes[(y * o.size + x) * 4 + 3] > 200) {
          if (!best || y > best.y) best = { x, y };
          break;
        }
      }
    }
    return best;
  };
  const beads: { x: number; y: number; r: number }[] = [];
  const pick = seeded(4242);
  // Title letters first (random order), then the artist's, so short titles still get their drips.
  const order = bottoms.map((b) => ({ b, k: b.line + pick() })).sort((a, b2) => a.k - b2.k);
  c.fillStyle = "#000";
  const residue: { x: number; y: number; r: number }[] = []; // drip beads and pools (drawn, not cleared)
  const threads: { x: number; y: number; w: number }[][] = []; // drip runs, shaded dark (the water film refracts)
  // Runs are drawn on their own canvas and softened like the strokes when merged, so the joint doesn't show.
  const runs = make();
  const rn = runs.getContext("2d")!;
  rn.fillStyle = "#000";
  const starts: { x: number; y: number }[] = [];
  let dripped = 0;
  for (const { b } of order) {
    if (dripped >= Math.round(o.drips)) break;
    const start = lowest(b.x, b.y, b.w, b.size);
    // Two drips can't share a spot (touching letters can report the same lowest point).
    if (!start || starts.some((p0) => Math.hypot(p0.x - start.x, p0.y - start.y) < r * 4)) continue;
    starts.push(start);
    dripped++;
    // Modelled on real drips on misted glass: water gathers at the letter's lowest point and leaves it through a
    // flared, tapering neck, then runs as a thin thread (a fifth or less of the finger's width) almost straight
    // down. The thread is thinnest near the top (sometimes pinched almost to nothing), slightly heavier lower down, and
    // ends in a small bead with a glint. Some letters only manage a short hanging drop.
    const walk = seeded(1000 + dripped * 97 + Math.round(b.x));
    const pendant = walk() < 0.3;
    const neck = r * 3.5; // the flared meniscus where the drip leaves the letter
    const inset = r * 1.1; // the run starts inside the stroke, so the neck grows out of it
    // Lengths follow the letter height. A short hanging drop hangs a quarter to half a letter below the neck.
    const len = inset + neck + (pendant ? b.size * (0.25 + walk() * 0.25) : b.size * (0.8 + walk() * 2.2));
    // Thread radius: 14–24% of the finger's, times Drip width (1–10×). Low floor so every step of the slider shows.
    const thread = Math.max(0.5, r * (0.14 + walk() * 0.1) * o.dripWidth);
    const pinchAt = !pendant && walk() < 0.5 ? len * (0.12 + walk() * 0.3) : -1;
    const pinchLen = len * (0.06 + walk() * 0.1);
    const step = Math.max(0.6, thread * 0.5);
    // Is there ink (a stroke) here? Strokes are already wiped and wet, so a drip running into one merges with it.
    const ink = (px: number, py: number) => {
      const ix = Math.round(px);
      const iy = Math.round(py);
      return ix >= 0 && iy >= 0 && ix < o.size && iy < o.size && strokes[(iy * o.size + ix) * 4 + 3] > 200;
    };
    let x = start.x;
    let y = start.y - inset;
    let vx = 0;
    let wobble = 0;
    let t = thread; // thins each time the drip loses water to a letter it crosses
    let neckAt = Infinity; // where the current neck begins: the exit from its letter, or from another one it crossed
    let free = false; // has the drip left its own letter yet?
    let ended = false;
    const path: { x: number; y: number; w: number }[] = [];
    // The joint: water spreads wide and shallow along the letter's lower edge, curving inwards into the thread from
    // both sides (two concave curves, flat along the edge and vertical where they meet the thread). Circles can only
    // make a ball here.
    const fillet = (ex: number, ey: number, tw: number) => {
      const fw = Math.max(r * 1.8, tw * 3);
      const fh = Math.max(r * 2.4, tw * 4);
      rn.beginPath();
      rn.moveTo(ex - fw, ey - r * 0.8); // tucked inside the letter
      rn.lineTo(ex - fw, ey);
      rn.quadraticCurveTo(ex - tw, ey, ex - tw, ey + fh);
      rn.lineTo(ex + tw, ey + fh);
      rn.quadraticCurveTo(ex + tw, ey, ex + fw, ey);
      rn.lineTo(ex + fw, ey - r * 0.8);
      rn.closePath();
      rn.fill();
    };
    for (let d = 0; d < len; d += step) {
      vx = vx * 0.92 + (walk() - 0.5) * 0.05; // a faint waver, nearly vertical
      if (walk() < 0.008) vx += (walk() < 0.5 ? -1 : 1) * 0.15; // rare slight kink
      vx = Math.max(-0.25, Math.min(0.25, vx));
      x += vx * step;
      y += step;
      if (!free) {
        // Still inside its own letter: nothing to draw (already clear). The neck starts right at the exit.
        if (d > inset * 0.5 && !ink(x, y)) {
          free = true;
          neckAt = d;
          fillet(x, y, t);
        } else continue;
      } else if (ink(x, y)) {
        // Ran into another letter: its water joins that stroke. Pass through (nothing to draw: it's already clear);
        // usually it's absorbed there, otherwise enough gathers at the stroke's lower edge to break away again.
        while (ink(x, y) && d < len) {
          y += step;
          d += step;
        }
        if (walk() < 0.5 || d >= len) {
          ended = true;
          break;
        }
        t = Math.max(0.5, t * 0.8);
        neckAt = d;
        fillet(x, y, t); // it breaks away from the lower edge of the letter it crossed the same way
      }
      wobble = wobble * 0.9 + (walk() - 0.5) * 0.05;
      const heavier = 1 + 0.6 * (d / len); // water gathers as it runs
      const pinched = pinchAt >= 0 && d > pinchAt && d < pinchAt + pinchLen ? 0.4 : 1;
      // Below the joint (drawn by fillet()), the thread. It eases from exactly the joint's width to its natural
      // variation over the neck, so there's no seam.
      const settle = Math.min(1, Math.max(0, (d - neckAt) / neck));
      const width = t * (1 + (heavier * (1 + wobble * 3) * pinched - 1) * settle);
      rn.beginPath();
      rn.arc(x, y, Math.max(0.45, width), 0, Math.PI * 2);
      rn.fill();
      // Shade and gloss the free-hanging thread, growing in along the neck (no visible start where it meets a letter).
      const shadeIn = Math.min(1, Math.max(0, (d - neckAt - neck * 0.3) / (neck * 0.7)));
      if (shadeIn > 0) path.push({ x, y, w: Math.max(0.45, width) * shadeIn });
    }
    // The bead at the end: small, a little taller than wide (none if the drip was absorbed by a letter).
    if (!ended) {
      const hr = Math.max(1.2, t * (2 + walk() * 0.8));
      rn.beginPath();
      rn.ellipse(x, y + hr * 0.3, hr, hr * 1.25, 0, 0, Math.PI * 2);
      rn.fill();
      residue.push({ x, y: y + hr * 0.3, r: hr });
    }
    threads.push(path);
  }
  const lettersOnly = make(); // the strokes before the drips joined them, for placing edge beads
  lettersOnly.getContext("2d")!.drawImage(clear, 0, 0);
  c.filter = `blur(${Math.max(0.6, o.q * 0.8)}px)`; // same softness as the strokes
  c.drawImage(runs, 0, 0);
  c.filter = "none";
  beads.push(...residue);

  // 4. Edge beads: the water a finger pushes aside gathers as small, irregular beads along the stroke edges (not a
  //    continuous ridge, which reads as an outline). Find the thin band just outside the strokes and scatter beads in it.
  const band = make();
  const bc = band.getContext("2d")!;
  const rr = Math.max(1.5, r * 0.5);
  for (let k = 0; k < 12; k++) bc.drawImage(lettersOnly, Math.cos((k / 12) * Math.PI * 2) * rr, Math.sin((k / 12) * Math.PI * 2) * rr);
  bc.globalCompositeOperation = "destination-out";
  bc.drawImage(clear, 0, 0);
  // Keep beads off the drips and their joints (real runs carry their water with them; beads there break the joint).
  for (let k = 0; k < 12; k++) bc.drawImage(runs, Math.cos((k / 12) * Math.PI * 2) * r * 1.5, Math.sin((k / 12) * Math.PI * 2) * r * 1.5);
  const ridges = make();
  const rc = ridges.getContext("2d")!;
  const px = bc.getImageData(0, 0, o.size, o.size).data;
  const edge: number[] = [];
  for (let i = 3; i < px.length; i += 4 * 3) if (px[i] > 140) edge.push((i - 3) / 4); // every 3rd pixel is plenty
  const scatter = seeded(777);
  const count = Math.min(1250, Math.round(edge.length / (rr * 4.4)));
  for (let n = 0; n < count; n++) {
    const at = edge[Math.floor(scatter() * edge.length)];
    beads.push({ x: (at % o.size) + (scatter() - 0.5), y: Math.floor(at / o.size) + (scatter() - 0.5), r: rr * (0.25 + scatter() ** 2 * 0.75) });
  }
  // Drip threads read as dark lines (light bends at the water film), darkest along their edges.
  if (threads.length) {
    const shade = make(); // drawn opaque, then applied once (overlapping translucent stamps would stack to black)
    const sh = shade.getContext("2d")!;
    sh.fillStyle = "#000";
    for (const path of threads) {
      for (const pt of path) {
        sh.beginPath();
        sh.arc(pt.x, pt.y, pt.w + 0.6 * Math.min(1, pt.w), 0, Math.PI * 2);
        sh.fill();
      }
    }
    rc.globalAlpha = 0.3;
    rc.drawImage(shade, 0, 0);
    // A faint glossy highlight along the left of each thread, where the water film catches the light.
    const gloss = make();
    const gl = gloss.getContext("2d")!;
    gl.fillStyle = "#fff";
    for (const path of threads) {
      for (const pt of path) {
        gl.beginPath();
        gl.arc(pt.x - pt.w * 0.4, pt.y, Math.max(0.35, pt.w * 0.3), 0, Math.PI * 2);
        gl.fill();
      }
    }
    rc.globalAlpha = 0.2;
    rc.drawImage(gloss, 0, 0);
    rc.globalAlpha = 1;
  }
  // Beads: dark rim, bright highlight top-left.
  for (const b of beads) {
    const rim = rc.createRadialGradient(b.x, b.y, b.r * 0.55, b.x, b.y, b.r * 1.08);
    rim.addColorStop(0, "rgba(0,0,0,0)");
    rim.addColorStop(1, `rgba(0,0,0,${b.r > 2 ? 0.45 : 0.28})`);
    rc.fillStyle = rim;
    rc.beginPath();
    rc.arc(b.x, b.y, b.r * 1.08, 0, Math.PI * 2);
    rc.fill();
    rc.fillStyle = `rgba(255,255,255,${b.r > 2 ? 0.6 : 0.35})`;
    rc.beginPath();
    rc.arc(b.x - b.r * 0.32, b.y - b.r * 0.38, Math.max(0.5, b.r * 0.22), 0, Math.PI * 2);
    rc.fill();
  }
  return { clear, ridges, box, samples, fontPx: titleSize * fit };
}

/**
 * What writing on the glass leaves (fingerWriting, wordmarkWriting), on canvases the size of the fog layer: where the
 * fog is cleared, and the water the finger pushed aside (none for the wordmark); the strokes' box and a sample of their
 * px (y × size + x), to measure how they read against the fog; and the letters' size, px.
 */
type Writing = { clear: HTMLCanvasElement; ridges: HTMLCanvasElement | null; box: { x0: number; y0: number; x1: number; y1: number }; samples: number[]; fontPx: number };

type WordmarkPane = { x: number; y: number; k: number; W: number };

/**
 * How the app's name is set on a fog pane lying in the window as `pane` says (its top left corner in CSS px, `k` of its
 * px to a CSS px, the window `W` wide): its size and font, each letter's width and the tracking (CSS px), its left end
 * and baseline (pane px), and its `zone` (pane px): its letters' box and WORDMARK.clear round it, kept free of droplets.
 * At once (the site's sans is the system's, always there), so the pane's build can keep the droplets off it.
 */
function wordmarkLayout(pane: WordmarkPane) {
  const phone = window.matchMedia(WORDMARK_PHONE).matches;
  const fs = phone ? WORDMARK.phoneSize : WORDMARK.size;
  const font = (px: number) => `${WORDMARK.weight} ${px}px ${WORDMARK_FAMILY}`;
  // The window's safe-area insets (a notch, the status bar), off a probe: a canvas can't read env().
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) 0 0 env(safe-area-inset-left)";
  document.body.append(probe);
  const cs = getComputedStyle(probe);
  const safe = { top: parseFloat(cs.paddingTop) || 0, left: parseFloat(cs.paddingLeft) || 0 };
  probe.remove();
  const g = blank(1).getContext("2d")!;
  g.font = font(fs);
  const chars = [...WORDMARK.text];
  const gap = WORDMARK.tracking * fs;
  const widths = chars.map((ch) => g.measureText(ch).width);
  const width = widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
  const { actualBoundingBoxAscent: ascent, actualBoundingBoxDescent: descent } = g.measureText(WORDMARK.text);
  const spot = wordmarkSpot({ W: pane.W, phone, width, safe });
  const k = pane.k;
  const [x0, base] = onPane(spot.x, spot.top + ascent, pane);
  const m = WORDMARK.clear * fs * k;
  const zone = { x0: x0 - m, y0: base - ascent * k - m, x1: x0 + width * k + m, y1: base + descent * k + m };
  return { fs, font, chars, widths, gap, width, ascent, descent, k, x0, base, zone };
}

/**
 * The app's name wiped out of the fog (landing/wordmark-place.ts), where the landing page has it (wordmarkLayout): on
 * the fog layer (`size` px a side), letter by letter with the name's tracking, its edges as soft as a wiped edge.
 */
async function wordmarkWriting(o: { size: number; pane: WordmarkPane }): Promise<Writing> {
  const first = wordmarkLayout(o.pane);
  await document.fonts.load(first.font(first.fs), WORDMARK.text).catch(() => {});
  const { fs, font, chars, widths, gap, width, ascent, descent, k, x0, base } = wordmarkLayout(o.pane);
  const clear = blank(o.size);
  const g = clear.getContext("2d")!;
  g.font = font(fs * k);
  g.fillStyle = "#000";
  g.textBaseline = "alphabetic";
  g.filter = `blur(${Math.max(0.5, 0.5 * k)}px)`;
  let x = x0;
  for (const [i, ch] of chars.entries()) {
    g.fillText(ch, x, base);
    x += (widths[i] + gap) * k;
  }
  g.filter = "none";

  // Where the strokes are (their box, and every 7th of their px), read back round the name only.
  const margin = Math.ceil(3 * k);
  const [bx0, by0] = [Math.max(0, Math.floor(x0) - margin), Math.max(0, Math.floor(base - ascent * k) - margin)];
  const [bx1, by1] = [Math.min(o.size - 1, Math.ceil(x0 + width * k) + margin), Math.min(o.size - 1, Math.ceil(base + descent * k) + margin)];
  const box = { x0: o.size, y0: o.size, x1: 0, y1: 0 };
  const samples: number[] = [];
  if (bx1 >= bx0 && by1 >= by0) {
    const bw = bx1 - bx0 + 1;
    const px = g.getImageData(bx0, by0, bw, by1 - by0 + 1).data;
    for (let i = 0, n = 0; i < px.length; i += 4) {
      if (px[i + 3] < 200) continue;
      const lx = (i / 4) % bw;
      const [sx, sy] = [bx0 + lx, by0 + (i / 4 - lx) / bw];
      box.x0 = Math.min(box.x0, sx);
      box.y0 = Math.min(box.y0, sy);
      box.x1 = Math.max(box.x1, sx);
      box.y1 = Math.max(box.y1, sy);
      if (n++ % 7 === 0) samples.push(sy * o.size + sx);
    }
  }
  return { clear, ridges: null, box, samples, fontPx: fs * k };
}

/** Page fill (or the fog's side tint, `tint`: side-tint.ts) plus the cover as soft light bleeding past its edges, under
 * the glass styles. */
export function drawBleed(ctx: CanvasRenderingContext2D, art: LoadedArt, f: ReturnType<typeof coverFrame>, W: number, H: number, glow: number, tint: HTMLCanvasElement | null = null) {
  const img = art.img;
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  ctx.fillStyle = rgb(BG);
  ctx.fillRect(0, 0, W, H);
  if (tint) ctx.drawImage(tint, 0, 0, tint.width * TINT_STEP, tint.height * TINT_STEP);
  ctx.globalAlpha = glow;
  const crop = { x: (img.naturalWidth - s) / 2, y: (img.naturalHeight - s) / 2, w: s, h: s };
  drawBlurred(ctx, img, crop, { x: f.ox - f.side * 0.2, y: f.oy - f.side * 0.2, w: f.side * 1.4, h: f.side * 1.4 }, 60);
  ctx.globalAlpha = 1;
}

/**
 * Fades an off-screen cover's edges into the page (multiplies its alpha): beside the content, longest towards it. With
 * `pad` > 0 the canvas holds the cover plus a bleed margin of `pad` px on every side, which fades out to nothing.
 */
type Fade = { h: [number, number][] | null; v: [number, number][] | null };

/**
 * Where a layer of `size` px fades out at its edges: alpha stops across (h) and down (v), at fractions of `size`. A
 * full-screen (`fill`) layer doesn't fade. A cover `centred` in a wide window (Tune → Song page → Cover) is shown
 * whole, fading out only across its bleed, on every side; with none, over its last 10% at the left and right (its top
 * and bottom are the window's), or at the top and bottom in the middle of an upright one (art.ts coverFrame's "middle":
 * its sides are the window's). stage-model.ts edgeStops lays the same fade on the moving cover.
 */
function fadeStops(wide: boolean, size: number, pad = 0, fill = false, centred = false): Fade {
  if (fill) return { h: null, v: null };
  const side = size - 2 * pad;
  const at = (px: number) => px / size; // canvas px → gradient offset
  const out: [number, number][] = pad ? [[0, 0], [at(pad), 1], [at(pad + side), 1], [1, 0]] : [];
  if (centred && !wide) return { h: pad ? out : null, v: pad ? out : [[0, 0], [0.1, 1], [0.9, 1], [1, 0]] };
  if (centred) return { h: pad ? out : [[0, 0], [0.1, 1], [0.9, 1], [1, 0]], v: pad ? out : null };
  if (wide) return { h: pad ? [[0, 0], [at(pad + side * 0.3), 1], [at(pad + side), 1], [1, 0]] : [[0, 0], [0.3, 1]], v: pad ? out : [[0, 0], [0.1, 1], [0.9, 1], [1, 0]] };
  return { h: pad ? out : null, v: pad ? out : [[0, 1], [0.9, 1], [1, 0]] };
}

/**
 * A layer of the droplets (a pane's lenses, on the droplets' layer `box` of a pane `size` fog px a side) with only those
 * on the glass left: `dropped` (where the pane fades out at its edges, glass-edge.ts) taken off whole, `kept` left
 * whole even where one overlaps a dropped one. Changes `c`.
 */
function thinDrops(c: HTMLCanvasElement, kept: ReturnType<typeof fogDrops>, dropped: ReturnType<typeof fogDrops>, size: number, box: BeadBox) {
  if (!dropped.length) return c;
  const m = blank(c.width, c.height);
  const o = m.getContext("2d")!;
  o.fillStyle = "#000";
  o.fillRect(0, 0, c.width, c.height);
  const s = size * box.k;
  const blot = (d: ReturnType<typeof fogDrops>[number]) => {
    o.beginPath();
    o.ellipse(d.x * s - box.x, d.y * s - box.y, (d.rx * size + 2) * box.k, (d.ry * size + 2) * box.k, 0, 0, Math.PI * 2);
    o.fill();
  };
  o.globalCompositeOperation = "destination-out";
  dropped.forEach(blot);
  o.globalCompositeOperation = "source-over";
  kept.forEach(blot);
  const g = c.getContext("2d")!;
  g.globalCompositeOperation = "destination-in";
  g.drawImage(m, 0, 0);
  g.globalCompositeOperation = "source-over";
  freeCanvases(m);
  return c;
}

/** The edge fade feather() applies at (x, y) px of a layer of `size` px, 0–1. */
function fadeAt(f: Fade, size: number, x: number, y: number) {
  const along = (stops: [number, number][] | null, t: number) => {
    if (!stops) return 1;
    const k = Math.min(1, Math.max(0, t));
    for (let i = 1; i < stops.length; i++) {
      const [t0, a0] = stops[i - 1];
      const [t1, a1] = stops[i];
      if (k <= t1) return t1 > t0 ? a0 + ((a1 - a0) * (k - t0)) / (t1 - t0) : a1;
    }
    return stops[stops.length - 1][1];
  };
  return along(f.h, x / size) * along(f.v, y / size);
}

export function feather(o: CanvasRenderingContext2D, wide: boolean, size: number, pad = 0, fill = false, centred = false) {
  o.save();
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.globalCompositeOperation = "destination-in";
  const pass = (horizontal: boolean, stops: [number, number][]) => {
    const g = horizontal ? o.createLinearGradient(0, 0, size, 0) : o.createLinearGradient(0, 0, 0, size);
    for (const [at, a] of stops) g.addColorStop(Math.min(1, Math.max(0, at)), `rgba(0,0,0,${a})`);
    o.fillStyle = g;
    o.fillRect(0, 0, size, size);
  };
  const f = fadeStops(wide, size, pad, fill, centred);
  if (f.h) pass(true, f.h);
  if (f.v) pass(false, f.v);
  o.restore();
}

/**
 * The cover drawn into a square with a `pad`-px margin on every side (for edge bleed). The margin is the cover's
 * edges stretched outward and heavily blurred (the blur dissolves the stretch streaks), and the crisp cover fades
 * into it over its outer `soft` px, so focus falls off gradually instead of stopping at the cover's edge.
 */
function padCover(img: HTMLImageElement, coverPx: number, pad: number, soft: number, sides: Sides | null = null) {
  const cover = document.createElement("canvas");
  cover.width = cover.height = coverPx;
  cover.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(sampleSquare(img, coverPx)), coverPx, coverPx), 0, 0);
  const size = coverPx + 2 * pad;
  const padded = padSquare(cover, pad, soft, sides);
  const px = padded.getContext("2d")!.getImageData(0, 0, size, size).data;
  freeCanvases(cover, padded);
  return px;
}

/**
 * padCover's margin, for any square picture (a canvas, `cover.width` px a side, which is changed: its outer band is
 * faded): the picture with a `pad`-px margin round it, its edges stretched outward and heavily blurred, the crisp
 * picture fading into it over its outer `soft` px. The backdrop stage gives the moving cover the same margin. `sides`
 * (cover swap trial): only those sides fade, eased in.
 */
export function padSquare(cover: HTMLCanvasElement, pad: number, soft: number, sides: Sides | null = null): HTMLCanvasElement {
  const coverPx = cover.width;
  const cc = cover.getContext("2d")!;
  const size = coverPx + 2 * pad;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const o = c.getContext("2d")!;
  if (!pad) {
    o.drawImage(cover, 0, 0);
    return c;
  }
  const ext = document.createElement("canvas");
  ext.width = ext.height = size;
  const x = ext.getContext("2d")!;
  const e = coverPx - 1;
  x.drawImage(cover, pad, pad);
  x.drawImage(cover, 0, 0, 1, coverPx, 0, pad, pad, coverPx); // left
  x.drawImage(cover, e, 0, 1, coverPx, pad + coverPx, pad, pad, coverPx); // right
  x.drawImage(cover, 0, 0, coverPx, 1, pad, 0, coverPx, pad); // top
  x.drawImage(cover, 0, e, coverPx, 1, pad, pad + coverPx, coverPx, pad); // bottom
  for (const [sx, sy, dx, dy] of [[0, 0, 0, 0], [e, 0, pad + coverPx, 0], [0, e, 0, pad + coverPx], [e, e, pad + coverPx, pad + coverPx]]) {
    x.drawImage(cover, sx, sy, 1, 1, dx, dy, pad, pad); // corners
  }
  drawBlurred(o, ext, { x: 0, y: 0, w: size, h: size }, { x: 0, y: 0, w: size, h: size }, Math.max(6, pad * 0.35));
  freeCanvases(ext);
  // The crisp cover, its outer band faded so it melts into the blurred margin.
  const s = Math.min(coverPx / 2, soft) / coverPx;
  if (s > 0 && sides) {
    // Cover swap trial: just these sides, eased (smoothstep), so the fade has no edge of its own.
    cc.globalCompositeOperation = "destination-in";
    for (const horizontal of [true, false]) {
      const [a, b] = horizontal ? [sides.l, sides.r] : [sides.t, sides.b];
      if (!a && !b) continue;
      const g = horizontal ? cc.createLinearGradient(0, 0, coverPx, 0) : cc.createLinearGradient(0, 0, 0, coverPx);
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const k = t * t * (3 - 2 * t);
        g.addColorStop(t * s, `rgba(0,0,0,${a ? k : 1})`);
        g.addColorStop(1 - t * s, `rgba(0,0,0,${b ? k : 1})`);
      }
      cc.fillStyle = g;
      cc.fillRect(0, 0, coverPx, coverPx);
    }
  } else if (s > 0) {
    cc.globalCompositeOperation = "destination-in";
    for (const horizontal of [true, false]) {
      const g = horizontal ? cc.createLinearGradient(0, 0, coverPx, 0) : cc.createLinearGradient(0, 0, 0, coverPx);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(s, "rgba(0,0,0,1)");
      g.addColorStop(1 - s, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      cc.fillStyle = g;
      cc.fillRect(0, 0, coverPx, coverPx);
    }
  }
  o.drawImage(cover, pad, pad);
  return c;
}
