/**
 * The side tint: on a song page, the part of the window the cover doesn't reach (left of it on wide screens, below it
 * on upright phones and tablets) takes on the colours of the cover's edge beside it, as light from the cover would,
 * instead of staying the page's near-black. (Round a cover centred in a wide window, the window takes them in full, as
 * if the cover ran on to its edges: paintSurround.) The colours are the cover's edge band (as seen through the mist),
 * softened along it until no detail is left, at the tint's strength where the fog's own edge fade begins, falling off
 * to `far` of that at the window's edge. Painted into the fog's scene under the cover (variants.tsx), so the fog fades
 * into it, and carried by the moving cover between the landing page and a song's (Stage.tsx).
 */
import { BG } from "./art";

export type RGB = [number, number, number];

/**
 * Where the tint goes, in CSS px. `side`: the window's part left of the cover or below it. Along the tint's run (x for
 * "left", y for "below"), `edge` is where the fog pane ends (its edge bleed's outer edge): the tint is at full strength
 * from there on (under the fog and the cover) and falls off towards the window's edge (x 0, or y H). Across it, the
 * colours are laid from `a0` to `a1`, the cover's span beside it (held at the ends beyond).
 */
export type TintGeom = { side: "left" | "below"; edge: number; a0: number; a1: number };

/** A side of the cover square, for reading the colours along its edge. */
export type CoverSide = "left" | "right" | "above" | "below";

/** CSS px per sample of the painted tint (it's soft, so drawn scaled up). */
export const TINT_STEP = 2;
/** How the tint falls off from the fog's edge to the window's: its share of the way back up, raised to this. */
export const TINT_CURVE = 1.4;

/**
 * The tint's place for a page's cover frame (art.ts coverFrame) with the fog's edge bleed `bleed` (CSS px, edgeBleed):
 * null on the full-screen pane, and where the fog already runs to the window's edge.
 */
export function tintGeometry(f: { wide: boolean; fill: boolean; side: number; ox: number; oy: number }, W: number, H: number, bleed: number): TintGeom | null {
  if (f.fill) return null;
  if (f.wide) {
    const edge = f.ox - bleed;
    return edge > 0 ? { side: "left", edge, a0: f.oy, a1: f.oy + f.side } : null;
  }
  const edge = f.oy + f.side + bleed;
  return edge < H ? { side: "below", edge, a0: f.ox, a1: f.ox + f.side } : null;
}

/**
 * The colours along a cover's edge, `n` of them: the band `band` (a fraction of the cover's side) in from its left or
 * right edge, averaged row by row in n runs down it, or in from its top or bottom edge, column by column across it.
 * `px` is RGBA, `width` px wide, with the cover's square at `box`; `top` (RGBA, straight alpha, same size), if given,
 * is laid over it first (the mist over the clear cover).
 */
export function edgeColours(px: Uint8ClampedArray, width: number, box: { x: number; y: number; w: number; h: number }, side: CoverSide, n: number, band: number, top?: Uint8ClampedArray): RGB[] {
  const left = side === "left" || side === "right"; // a band down an edge (else along one)
  const depth = Math.max(1, Math.round(band * (left ? box.w : box.h)));
  const length = left ? box.h : box.w;
  const out: RGB[] = [];
  for (let k = 0; k < n; k++) {
    const s0 = Math.floor((k * length) / n);
    const s1 = Math.max(s0 + 1, Math.floor(((k + 1) * length) / n));
    let r = 0, g = 0, b = 0, count = 0; // prettier-ignore
    for (let s = s0; s < s1; s++)
      for (let d = 0; d < depth; d++) {
        const x = side === "left" ? box.x + d : side === "right" ? box.x + box.w - 1 - d : box.x + s;
        const y = left ? box.y + s : side === "above" ? box.y + d : box.y + box.h - 1 - d;
        const i = (y * width + x) * 4;
        const a = top ? top[i + 3] / 255 : 0;
        r += top ? top[i] * a + px[i] * (1 - a) : px[i];
        g += top ? top[i + 1] * a + px[i + 1] * (1 - a) : px[i + 1];
        b += top ? top[i + 2] * a + px[i + 2] * (1 - a) : px[i + 2];
        count++;
      }
    out.push([r / count, g / count, b / count]);
  }
  return out;
}

/** The colours blurred along their run (a Gaussian, `sigma` samples), the ends held so they don't darken. */
export function softened(cols: RGB[], sigma: number): RGB[] {
  const reach = Math.ceil(sigma * 3);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
  const total = weights.reduce((a, w) => a + w, 0);
  return cols.map((_, i) => {
    const c: RGB = [0, 0, 0];
    weights.forEach((w, j) => {
      const src = cols[Math.min(cols.length - 1, Math.max(0, i + j - reach))];
      for (let k = 0; k < 3; k++) c[k] += (src[k] * w) / total;
    });
    return c;
  });
}

/** A small hash of a sample's place, 0–1, for dithering (the same every time, so a rebuild looks the same). */
function hash(x: number, y: number, salt: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * The tint over the whole window (W × H CSS px), one sample every TINT_STEP px (to be drawn scaled up), opaque: the page's
 * colour with the edge colours `cols` laid over it at `strength` from the fog's edge in, falling off to `far` of that at
 * the window's edge. Dithered (±1 level, triangular), as a dark ramp this long would otherwise show bands one level apart.
 * Null at strength 0.
 */
export function paintTint(g: TintGeom, cols: RGB[], W: number, H: number, strength: number, far: number) {
  if (!(strength > 0) || !cols.length) return null;
  const width = Math.ceil(W / TINT_STEP);
  const height = Math.ceil(H / TINT_STEP);
  const data = new Uint8ClampedArray(new ArrayBuffer(width * height * 4));
  const left = g.side === "left";
  const run = left ? g.edge : H - g.edge; // from the window's edge to the fog's
  const colourAt = (a: number) => colourAlong(cols, g.a0, g.a1, a);
  const alphaAt = (d: number) => strength * (far + (1 - far) * Math.pow(Math.min(1, Math.max(0, d / run)), TINT_CURVE));
  // Across: the strength column by column on the left, the colour column by column below.
  const across = Array.from({ length: width }, (_, x) => (x + 0.5) * TINT_STEP);
  const colA = left ? across.map(alphaAt) : null;
  const colCol = left ? null : across.map(colourAt);
  for (let y = 0; y < height; y++) {
    const cy = (y + 0.5) * TINT_STEP;
    const rowCol = left ? colourAt(cy) : null;
    const rowA = left ? 0 : alphaAt(H - cy);
    for (let x = 0; x < width; x++) {
      const c = rowCol ?? colCol![x];
      const a = colA ? colA[x] : rowA;
      const dither = hash(x, y, 1) + hash(x, y, 2) - 1;
      const i = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) data[i + k] = Math.round(BG[k] + (c[k] - BG[k]) * a + dither);
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

/** The colour at `a` along colours laid evenly from `a0` to `a1` (between the two nearest; the ends held beyond). */
function colourAlong(cols: RGB[], a0: number, a1: number, a: number): RGB {
  const u = Math.min(1, Math.max(0, (a - a0) / (a1 - a0))) * (cols.length - 1);
  const i = Math.min(cols.length - 2, Math.floor(u));
  if (i < 0) return cols[0];
  const t = u - i;
  return [0, 1, 2].map((k) => cols[i][k] + (cols[i + 1][k] - cols[i][k]) * t) as RGB;
}

/**
 * The sides of a cover square at `f` (CSS px) the window runs on past: round a cover centred in a wide window (art.ts
 * coverFrame's `centred`), its left and right, and above it.
 */
export function surroundSides(f: { side: number; ox: number; oy: number }, W: number, H: number): CoverSide[] {
  const out: CoverSide[] = [];
  if (f.ox > 0) out.push("left");
  if (f.ox + f.side < W) out.push("right");
  if (f.oy > 0) out.push("above");
  if (f.oy + f.side < H) out.push("below");
  return out;
}

/**
 * Round a cover centred in a wide window (the user's, 2026-12-02: "just the album cover colour extending, continuous on
 * both sides", where the side tint falling off and the fog's edge bleed fading out over the page's near-black had made
 * dark gradients down both sides): the whole window (W × H CSS px) in the colours along the cover's edges (`cols`, per
 * side: tintColours), in full, as if the cover's edges ran on to the window's. Each point takes the colour of the
 * cover's edge level with it; past a corner, a blend of the two edges' colours there, by its angle round the corner, so
 * no seam runs from it. Under the cover itself, the nearest edge's. The fog's own edge bleed fades out over it. One
 * sample every TINT_STEP px, opaque, dithered like paintTint. Null with no colours.
 */
export function paintSurround(f: { side: number; ox: number; oy: number }, cols: Partial<Record<CoverSide, RGB[]>>, W: number, H: number) {
  const sides = (Object.keys(cols) as CoverSide[]).filter((s) => cols[s]?.length);
  if (!sides.length) return null;
  const width = Math.ceil(W / TINT_STEP);
  const height = Math.ceil(H / TINT_STEP);
  const data = new Uint8ClampedArray(new ArrayBuffer(width * height * 4));
  const [x0, x1, y0, y1] = [f.ox, f.ox + f.side, f.oy, f.oy + f.side];
  const down = (s: CoverSide) => s === "left" || s === "right"; // its colours run down the window (else across it)
  const at = (s: CoverSide, a: number) => colourAlong(cols[s]!, down(s) ? y0 : x0, down(s) ? y1 : x1, a);
  const coloured = new Set(sides);
  const has = (s: CoverSide | null): s is CoverSide => s !== null && coloured.has(s);
  // Each side's colour at every sample row (left, right) or column (above, below), worked out once: the window was
  // painted point by point, a quarter of a million of them, several small arrays each, in the way of the landing
  // wheel as its cover changed (2026-12-03). The same values, so the same painting.
  const along: Partial<Record<CoverSide, Float64Array>> = {};
  for (const s of sides) {
    const n = down(s) ? height : width;
    const t = new Float64Array(n * 3);
    for (let j = 0; j < n; j++) t.set(at(s, (j + 0.5) * TINT_STEP), j * 3);
    along[s] = t;
  }
  const c = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    const cy = (y + 0.5) * TINT_STEP;
    const v = cy < y0 ? "above" : cy > y1 ? "below" : null;
    for (let x = 0; x < width; x++) {
      const cx = (x + 0.5) * TINT_STEP;
      const h = cx < x0 ? "left" : cx > x1 ? "right" : null;
      if (has(h) && has(v)) {
        // Past a corner: from the side's colour at the corner (level with the edge) to the top's or bottom's (in line
        // with it).
        const w = Math.atan2(Math.abs(cy - (v === "above" ? y0 : y1)), Math.abs(cx - (h === "left" ? x0 : x1))) / (Math.PI / 2);
        const a = at(h, v === "above" ? y0 : y1);
        const b = at(v, h === "left" ? x0 : x1);
        for (let k = 0; k < 3; k++) c[k] = a[k] + (b[k] - a[k]) * w;
      } else {
        // Beside the cover, its edge's colour level with it; under it (or past a side with no colours), the nearest
        // edge's that has them (the first of them, should two be as near).
        let s: CoverSide;
        if (has(h)) s = h;
        else if (has(v)) s = v;
        else {
          s = sides[0];
          let best = Infinity;
          for (const q of sides) {
            const d = q === "left" ? cx - x0 : q === "right" ? x1 - cx : q === "above" ? cy - y0 : y1 - cy;
            if (d < best) {
              best = d;
              s = q;
            }
          }
        }
        const t = along[s]!;
        const j = (down(s) ? y : x) * 3;
        for (let k = 0; k < 3; k++) c[k] = t[j + k];
      }
      const dither = hash(x, y, 1) + hash(x, y, 2) - 1;
      const i = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) data[i + k] = Math.round(c[k] + dither);
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

/** How the cover's edge is read for the tint: 32 colours along it, from a band 6% of its side deep, softened over 4 of
 * them (an eighth of the cover), so what's left is its colours, not its shapes. */
export const TINT_SAMPLES = 32;
export const TINT_BAND = 0.06;
export const TINT_SOFT = 4;

/** The tint's colours from a cover (see edgeColours for the arguments), softened. */
export function tintColours(px: Uint8ClampedArray, width: number, box: { x: number; y: number; w: number; h: number }, side: CoverSide, top?: Uint8ClampedArray): RGB[] {
  return softened(edgeColours(px, width, box, side, TINT_SAMPLES, TINT_BAND, top), TINT_SOFT);
}

/** The tint's colours from a picture on a canvas with the cover's square `cover` px a side, `inner` px in from its
 * corner (the moving cover's misted picture, with its margin): only the band is read back. */
export function pictureTintColours(c: HTMLCanvasElement, cover: number, inner: number, side: CoverSide): RGB[] {
  const depth = Math.max(1, Math.round(TINT_BAND * cover));
  const down = side === "left" || side === "right"; // a band down an edge (else along one)
  const far = inner + cover - depth; // where a band at the right or bottom edge starts
  const band = c.getContext("2d")!.getImageData(side === "right" ? far : inner, side === "below" ? far : inner, down ? depth : cover, down ? cover : depth).data;
  // The band read back is the cover's edge strip on its own: its box is laid so that strip is where edgeColours reads.
  const box = { x: side === "right" ? depth - cover : 0, y: side === "below" ? depth - cover : 0, w: cover, h: cover };
  return tintColours(band, down ? depth : cover, box, side);
}

/** The colours made `k` times as bright (the moving cover's picture has the page left's brightness). */
export const brighter = (cols: RGB[], k: number): RGB[] => cols.map((c) => c.map((v) => v * k) as RGB);

/** A painted tint (paintTint) on a canvas, one px a sample: to be drawn TINT_STEP times its size. */
export function tintCanvas(t: { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = t.width;
  c.height = t.height;
  c.getContext("2d")!.putImageData(new ImageData(t.data, t.width, t.height), 0, 0);
  return c;
}
