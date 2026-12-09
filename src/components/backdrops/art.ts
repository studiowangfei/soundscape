"use client";

import { useEffect, useState } from "react";
import { coverAt } from "../cover";
import { isWide } from "../env";
import { afterFrame } from "./slicer";

export type Song = { title: string; artist: string; cover: string; coverKind: "album" | "artist" };
/** `src` is the file loaded (a cover's WebP for this screen, see cover.ts), `from` the URL it was asked for. */
export type LoadedArt = { img: HTMLImageElement; kind: "album" | "artist"; src: string; from: string };

import { BG } from "./bg";
export { BG };

/**
 * Loads a same-origin cover (or artist photo) so canvases can read its pixels.
 * Returns null until it loads, and stays null if it fails, so the backdrop keeps its dark base colour.
 */
export function useArtwork(src: string, kind: "album" | "artist"): LoadedArt | null {
  const [art, setArt] = useState<LoadedArt | null>(null);
  useEffect(() => {
    let alive = true;
    const img = new Image();
    const file = coverAt(src);
    img.src = file;
    // Decoded off the main thread before it's handed over, so drawing it the first time doesn't stall the page.
    img.decode().then(
      () => alive && setArt({ img, kind, src: file, from: src }),
      () => alive && setArt(null),
    );
    return () => {
      alive = false;
    };
  }, [src, kind]);
  return art;
}

/**
 * "beside": the song pages' cover next to the content (wide layout), or across the top of the window (stacked layout);
 * "centred": a song page's cover in the middle of a wide window, as tall as it (Tune → Song page → Cover, the user's
 * trial of 2026-12-02), stacked as "beside" on upright screens; "fill": the cover fills the whole window (the landing
 * page); "middle": the landing page's cover in the middle of the window (cover swap trial), as "centred" on wide windows
 * and on upright ones as wide as the window, halfway down (the user's trial of 2026-12-04).
 */
export type Layout = "beside" | "centred" | "fill" | "middle";

/** The stacked layout's cover covers the window's top 70% (globals.css .cover-box and .animate-subtle-zoom mirror it). */
export const STACK = 0.7;

/**
 * Where the cover sits. Beside: a square on the right in the wide layout (landscape screens; see env.ts); in the
 * stacked one (portrait screens: phones, iPads held upright) a square covering the window's top 70% (the window's
 * width, or that band's height if more), centred in it, its edge bleed fading on down into the rest. Centred: in the
 * wide layout a square as big as the window's shorter side (its height: top to foot, under the title, the user's of
 * 2026-12-02 after trying it 150 px down), in the middle of it, its edge bleed fading out to the left and right
 * (`centred`, which only this frame has); stacked as beside on portrait screens, where the cover is centred across the
 * window already. Middle: as centred, on upright screens too, where it's as wide as the window, halfway down it, its edge
 * bleed fading out above and below (the landing page on phones, the user's of 2026-12-04: "centering it as fit with edge
 * bleed etc. at top and bottom"). Fill: a square as big as the window's longer side,
 * centred, so the window crops it. `wide`: the browser's own answer (wideNow()), which is exactly what CSS lays out by;
 * from the size when not given.
 */
export function coverFrame(W: number, H: number, layout: Layout = "beside", wide = isWide(W, H)): { wide: boolean; fill: boolean; centred?: true; side: number; ox: number; oy: number } {
  if (layout === "fill") {
    const side = Math.max(W, H);
    return { wide, fill: true, side, ox: Math.round((W - side) / 2), oy: Math.round((H - side) / 2) };
  }
  if ((layout === "centred" && wide) || layout === "middle") {
    const side = Math.round(Math.min(W, H));
    return { wide, fill: false, centred: true, side, ox: Math.round((W - side) / 2), oy: Math.round((H - side) / 2) };
  }
  if (!wide) {
    const band = H * STACK;
    const side = Math.round(Math.max(W, band));
    return { wide, fill: false, side, ox: Math.round((W - side) / 2) || 0, oy: Math.round((band - side) / 2) || 0 }; // || 0: no -0
  }
  const side = Math.round(Math.min(H * 0.92, W * 0.52));
  return { wide, fill: false, side, ox: W - side, oy: Math.round((H - side) / 2) };
}

/**
 * How far (CSS px) a song page's fogged pane runs past its cover, fading out (the tuned Edge bleed): none on the
 * full-screen pane; on the stacked layout no further than 60% of the way down the window's part below the cover (its
 * top and sides are off screen), so the cover only spills a little way into it; above and below a cover in the middle of
 * an upright window (`centred`), no further than the window's edges.
 */
export function edgeBleed(f: { wide: boolean; fill: boolean; centred?: true; side: number; oy: number }, H: number, bleed: number) {
  if (f.fill) return 0;
  if (f.wide) return bleed;
  if (f.centred) return Math.round(Math.min(bleed, Math.max(0, f.oy)));
  return Math.round(Math.min(bleed, Math.max(0, H - f.oy - f.side) * 0.6));
}

/**
 * How many canvas px a CSS px the fog's pane at `f` is built at, `edge` its margin round the cover (edgeBleed), on a
 * screen of `dpr` px a CSS px, `coarse` a touch screen's: 1.5 (1 on touch screens: a third of the pixels, and it still
 * reads as mist), never past the screen's own; a full-screen pane's cover at most 1600 px a side; and the landing
 * page's (`landing`) centred cover's (cover swap trial) whole pane, margin and all, at most 1600 px too, as its
 * full-screen one was: built afresh as the wheel lands on each song, at 1.5 its 2250 px held the wheel up 84–242 ms on a
 * 2× screen, against 75–84 ms deployed (the user felt it, 2026-12-03).
 */
export function paneScale(f: { fill: boolean; side: number }, edge: number, dpr: number, coarse: boolean, landing: boolean) {
  const most = Math.min(coarse ? 1 : 1.5, dpr);
  if (f.fill) return Math.min(most, 1600 / f.side);
  return landing ? Math.min(most, 1600 / (f.side + 2 * edge)) : most;
}

/**
 * How much smaller droplets must be drawn on a full-screen pane to look as they do on a song page's cover (plus its
 * edge bleed) in the same window: the ratio of the two panes' sizes on screen.
 */
export function fillDropScale(W: number, H: number, bleed: number) {
  const f = coverFrame(W, H);
  return (f.side + 2 * edgeBleed(f, H, bleed)) / Math.max(W, H);
}

/**
 * The same for the centred cover's pane (Tune → Song page → Cover), bigger than the one beside the content in the same
 * window: its droplets drawn this much smaller, and more of them, so they look as they do there (fog-render.ts
 * fillParams). 1 for any other frame.
 */
export function centredDropScale(f: { wide: boolean; fill: boolean; centred?: true; side: number; oy: number }, W: number, H: number, bleed: number) {
  if (!f.centred) return 1;
  const b = coverFrame(W, H, "beside", f.wide);
  return (b.side + 2 * edgeBleed(b, H, bleed)) / (f.side + 2 * edgeBleed(f, H, bleed));
}

/**
 * Lets go of canvases done with: their pixels go once the next frame has been drawn, not whenever the garbage is next
 * collected. A cover change made some 200 MB of them on the landing page (a 2880 × 1800 scene, 1600 px layers), and in
 * Safari, left for the collector, they piled up until the page's frames slowed (2026-12-04). Not at once: Safari then
 * stopped to finish whatever had just been drawn from them.
 */
export function freeCanvases(...cs: (HTMLCanvasElement | null | undefined)[]) {
  for (const c of cs) if (c) doomed.add(c);
  if (sweep || !doomed.size) return;
  sweep = afterFrame().then(() => {
    sweep = null;
    for (const c of doomed) c.width = c.height = 0;
    doomed.clear();
  });
}
const doomed = new Set<HTMLCanvasElement>();
let sweep: Promise<void> | null = null;

/** How long after a component goes its canvases are emptied (freeWhenGone), ms. */
export const GONE_MS = 500;

/**
 * Lets go of the canvases a component had on the page (`root` and those in it) once it's gone: call it as it unmounts.
 * Safari keeps a canvas's pixels after it's taken off the page, though nothing holds it any more and garbage collection
 * has run: the fog's and the moving cover's, some 90 MB a round trip from the landing to a song page and back, until
 * the phone reloaded the page (the user's, 2026-12-05; Chrome frees them). Emptied GONE_MS later, those still off the
 * page (React's development double mount puts them straight back). `later`: the wait (tests).
 */
export function freeWhenGone(root: Element | null, later: (f: () => void, ms: number) => void = (f, ms) => void setTimeout(f, ms)) {
  if (!root) return;
  const cs = [...(root.tagName === "CANVAS" ? [root] : []), ...root.querySelectorAll("canvas")] as HTMLCanvasElement[];
  later(() => {
    for (const c of cs) if (!c.isConnected) c.width = c.height = 0;
  }, GONE_MS);
}

/** Centre-crops to a square and area-averages down to n×n (halving in steps, so no aliasing). Returns RGBA. */
export function sampleSquare(img: HTMLImageElement, n: number): Uint8ClampedArray {
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  let cur = document.createElement("canvas");
  cur.width = cur.height = s;
  cur.getContext("2d")!.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, s, s);
  const chain: HTMLCanvasElement[] = [];
  while (cur.width / 2 >= n) {
    const next = document.createElement("canvas");
    next.width = next.height = Math.round(cur.width / 2);
    const ctx = next.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(cur, 0, 0, next.width, next.height);
    chain.push(cur);
    cur = next;
  }
  const out = document.createElement("canvas");
  out.width = out.height = n;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(cur, 0, 0, n, n);
  const px = ctx.getImageData(0, 0, n, n).data;
  freeCanvases(...chain, cur, out);
  return px;
}

export type RGB = [number, number, number];

/** Dominant colours by k-means on a 24×24 sample, most common first. */
export function palette(img: HTMLImageElement, k = 5): RGB[] {
  const px = sampleSquare(img, 24);
  const pts: RGB[] = [];
  for (let i = 0; i < px.length; i += 4) pts.push([px[i], px[i + 1], px[i + 2]]);
  let centers = Array.from({ length: k }, (_, j) => pts[Math.floor(((j + 0.5) / k) * pts.length)]);
  let counts = new Array(k).fill(0);
  for (let iter = 0; iter < 10; iter++) {
    const sums = centers.map(() => [0, 0, 0]);
    counts = new Array(k).fill(0);
    for (const p of pts) {
      let best = 0;
      let bd = Infinity;
      centers.forEach((c, j) => {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < bd) [bd, best] = [d, j];
      });
      counts[best]++;
      for (let ch = 0; ch < 3; ch++) sums[best][ch] += p[ch];
    }
    centers = centers.map((c, j) => (counts[j] ? (sums[j].map((v) => v / counts[j]) as RGB) : c));
  }
  return centers.map((c, j) => ({ c, n: counts[j] })).sort((a, b) => b.n - a.n).map((x) => x.c.map(Math.round) as RGB);
}

const sat = ([r, g, b]: RGB) => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
const lum = ([r, g, b]: RGB) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** The palette colour that reads best as an accent: saturated and not too dark. */
export function accentOf(colors: RGB[]): RGB {
  const scored = colors.map((c) => ({ c, s: sat(c) * 1.4 + Math.min(lum(c), 0.7) - (lum(c) < 0.12 ? 1 : 0) }));
  return scored.sort((a, b) => b.s - a.s)[0]?.c ?? [200, 160, 120];
}

export const rgb = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
export const luminance = lum;
export const saturation = sat;

/**
 * The size of the backdrop (the box a canvas fills). Backdrops are as tall as the window with the browser's toolbars
 * tucked away (100lvh), so on phones they don't change size, and redraw, as the toolbars come and go while scrolling.
 */
export function backdropSize(c: HTMLElement) {
  const box = c.parentElement;
  return { W: box?.clientWidth || window.innerWidth, H: box?.clientHeight || window.innerHeight };
}

/** Fit a canvas to its backdrop at device resolution (capped at 2x) and return a CSS-pixel context. */
export function fitCanvas(c: HTMLCanvasElement) {
  const { W, H } = backdropSize(c);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = Math.round(W * dpr);
  c.height = Math.round(H * dpr);
  const ctx = c.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W, H };
}

/** Redraw on resize (rAF-throttled). */
export function useResizeDraw(draw: () => void, deps: unknown[]) {
  useEffect(() => {
    let raf = 0;
    draw();
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** A scene canvas's push-in as it is right now (transform and origin), to hold a frozen copy exactly in place. */
export function holdTransform(style: { transform: string; transformOrigin: string }) {
  return { transform: style.transform, transformOrigin: style.transformOrigin };
}

/** Where the scene pushes in towards: the centre on the full-screen pane and round a cover in the middle of the window;
 * song pages keep the style's own origin. */
export function zoomOrigin(layout: Layout): string | undefined {
  return layout === "fill" || layout === "middle" ? "50% 50%" : undefined;
}

/**
 * How far the scene is pushed in `t` seconds after it appeared, as a scale: in to 1 + `zoom`% over `secs`, then back out,
 * eased (CSS ease-in-out), starting a fifth of the way in. The same timing as the subtle-zoom animation the other styles
 * use (globals.css), worked out here because the Fog style moves its mist in step with the scene.
 */
export function zoomAt(t: number, zoom: number, secs: number) {
  if (!zoom || !(secs > 0)) return 1;
  const run = t / secs + 0.2;
  const lap = Math.floor(run);
  const along = lap % 2 === 0 ? run - lap : 1 - (run - lap); // alternate: out on every other lap
  return 1 + (zoom / 100) * easeInOut(along);
}

/**
 * zoomAt as a Web Animation, for the browser to run on its own at full frame rate: started at the moment the scene
 * appeared (set the animation's startTime to it), it shows the very scale zoomAt gives at every moment. Null when the
 * scene doesn't push in.
 */
export function pushInAnimation(zoom: number, secs: number) {
  if (!zoom || !(secs > 0)) return null;
  const keyframes: Keyframe[] = [{ transform: "scale(1)" }, { transform: `scale(${1 + zoom / 100})` }];
  const options = { duration: secs * 1000, delay: -0.2 * secs * 1000, iterations: Infinity, direction: "alternate" as const, easing: "ease-in-out" };
  return { keyframes, options };
}

/** CSS ease-in-out, cubic-bezier(0.42, 0, 0.58, 1): solved for the curve's x by Newton's method, then its y. */
function easeInOut(x: number) {
  const curve = (t: number, a: number, b: number) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  const slope = (t: number, a: number, b: number) => 3 * (1 - t) * (1 - t) * a + 6 * (1 - t) * t * (b - a) + 3 * t * t * (1 - b);
  let t = x;
  for (let i = 0; i < 8; i++) {
    const err = curve(t, 0.42, 0.58) - x;
    const d = slope(t, 0.42, 0.58);
    if (Math.abs(err) < 1e-7 || !d) break;
    t = Math.min(1, Math.max(0, t - err / d));
  }
  return curve(t, 0, 1);
}

/**
 * Gradient stops (offset, alpha) across a layer of `size` px whose own edge fade runs `stops` (fadeStops; null: none)
 * that leave out `cut0` px at its start and `cut1` at its end: nothing there, then fading in from each cut's edge to
 * where the layer's own fade is full (at least `min` px on), solid between.
 */
export function softCut(stops: [number, number][] | null, size: number, cut0: number, cut1: number, min: number): [number, number][] {
  const solid = (stops ?? []).filter(([, a]) => a === 1).map(([t]) => t * size);
  const lo = cut0 ? Math.max(cut0 + min, solid[0] ?? 0) : 0;
  const hi = cut1 ? Math.min(size - cut1 - min, solid[solid.length - 1] ?? size) : size;
  const at = (px: number) => Math.min(1, Math.max(0, px / size));
  const out: [number, number][] = [];
  if (cut0) out.push([0, 0], [at(cut0), 0]);
  out.push([at(lo), 1], [Math.max(at(lo), at(hi)), 1]);
  if (cut1) out.push([at(size - cut1), 0], [1, 0]);
  return out;
}
