/**
 * The droplets' refraction, following the scene's push-in (the user's, 2026-12-04: it had stood still as the scene
 * pushed in behind it). Each droplet LENS_MOVE_PX or more in radius on screen (fog-render.ts lensDrops: about 70 on a
 * pane) is painted again as the scene moves on, seeing it pushed in; the smaller ones, whose pictures are too small to
 * see move, stay as the pane was rendered. They're painted into one small atlas, each in a box of its own, which the page
 * lays onto the droplets' layer in their places (variants.tsx), in a worker of their own (refraction-client.ts). Pure,
 * so it's tested in Node.
 */
import { dropPainter, type FogParams, type LensDrop, type Push } from "./fog-render";

/**
 * The droplets that follow the push-in: this many px in radius and more on the droplets' layer (the screen's px). All
 * those showing a picture (450-700 on a pane, from 1.5 fog px) were painted again at first, and laying them on held
 * Safari's frames up for seconds at a time (its canvas went on drawing them under a clip of 400-odd boxes, its GPU
 * process at a full core); about 70 are this big, and Safari draws them as smoothly as with none (2026-12-04).
 */
export const LENS_MOVE_PX = 8;

/** Each droplet's entry in an atlas's `places`: x, y (on the droplets' layer, its px), w, h, then where it is in the atlas (ax, ay). */
export const PLACE = 6;

/** How wide an atlas is (px): about 450-700 droplets, a few to 60 px across, come to a few hundred px tall. */
const ATLAS_W = 1024;

/** The lenses painted for one push-in: `data` (RGBA, straight alpha) `width` × `height`, and each one's place (PLACE). */
export type LensAtlas = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer>; places: Int32Array<ArrayBuffer> };

type Painter = ReturnType<typeof dropPainter>;
/** The droplets' layer: `k` px per fog px, its top-left at (x, y) of them, w × h (fog-render.ts lensBox). */
type Box = { k: number; x: number; y: number; w: number; h: number };

/**
 * The lenses `drops` (fog px) painted for the scene pushed in as `push` says, each into a box of its own in one atlas
 * (`width` px wide, as tall as they take, shelf by shelf, the tallest first), in the droplets' layer's px (`box`), each
 * covering just what the painter covers. Those off the layer are left out. `hide`: how far the mist hides the scene.
 * `places` keeps the droplets' order (lensDrops': where one overlaps another, the later goes on top).
 */
export function paintLenses(paint: Painter, drops: readonly LensDrop[], box: Box, hide: number, push: Push, width = ATLAS_W): LensAtlas {
  const { k } = box;
  const items = drops.flatMap((d) => {
    const [cx, cy, rx, ry] = [d.cx * k, d.cy * k, d.rx * k, d.ry * k];
    const pad = 1 + rx * d.wob; // as dropPainter's
    const [x0, y0] = [Math.floor(cx - rx - pad), Math.floor(cy - ry - pad)];
    const [x1, y1] = [Math.ceil(cx + rx + pad), Math.ceil(cy + ry + pad)];
    if (x1 <= box.x || y1 <= box.y || x0 >= box.x + box.w || y0 >= box.y + box.h) return [];
    return [{ d, cx, cy, rx, ry, x0, y0, w: x1 - x0, h: y1 - y0, ax: 0, ay: 0 }];
  });
  const W = Math.max(width, ...items.map((t) => t.w));
  let [x, y, shelf] = [0, 0, 0];
  for (const t of [...items].sort((a, b) => b.h - a.h)) {
    if (x + t.w > W) [x, y, shelf] = [0, y + shelf, 0];
    [t.ax, t.ay] = [x, y];
    x += t.w;
    shelf = Math.max(shelf, t.h);
  }
  const H = Math.max(1, y + shelf);
  const data = new Uint8ClampedArray(W * H * 4);
  const places = new Int32Array(items.length * PLACE);
  items.forEach((t, n) => {
    // Drawn straight into its box: the painter covers [x0, x0 + w) × [y0, y0 + h), here from (ax, ay).
    paint({ cx: t.cx, cy: t.cy, rx: t.rx, ry: t.ry, wob: t.d.wob, ph: t.d.ph }, hide, data, W, H, t.x0 - t.ax, t.y0 - t.ay, false, undefined, push);
    places.set([t.x0 - box.x, t.y0 - box.y, t.w, t.h, t.ax, t.ay], n * PLACE);
  });
  return { width: W, height: H, data, places };
}

/** The farthest of `drops` from the push-in's origin, fog px. */
export const lensReach = (drops: readonly LensDrop[], o: { ox: number; oy: number }) => drops.reduce((m, d) => Math.max(m, Math.hypot(d.cx - o.ox, d.cy - o.oy)), 0);

/**
 * How far the droplets' pictures have moved, at most, as the push-in went from scale `zFrom` to `zTo`, the droplets'
 * layer's px (`k` per fog px): what's behind a droplet `reach` fog px from the origin moves by reach × Δz / z, and its
 * picture of it is that shrunk by the refraction (each droplet sees `refraction` times wider than itself, more at its rim).
 */
export const lensShift = (reach: number, k: number, refraction: number, zFrom: number, zTo: number) => (reach * k * Math.abs(zTo - zFrom)) / (zTo * Math.max(1, refraction));

/** The droplets are painted again once their pictures would have moved this far (layer px): steps too small to see. */
export const LENS_STEP = 0.5;

/** The refraction worker's state and work (refraction-worker.ts): a pane's lenses, painted for each push-in asked for. */
export function refractionCore() {
  let pane: { paint: Painter; drops: readonly LensDrop[]; box: Box } | null = null;
  return {
    /** The pane to paint from: its cover in fog px (`src`, `size` a side), the look, the droplets' layer, and its lenses. */
    pane(p: { src: Uint8ClampedArray; size: number; params: Pick<FogParams, "refraction" | "brightness">; box: Box; drops: readonly LensDrop[] }) {
      pane = { paint: dropPainter(p.src, p.size, p.params, p.box.k), drops: p.drops, box: p.box };
    },
    paint(hide: number, push: Push): LensAtlas | null {
      return pane ? paintLenses(pane.paint, pane.drops, pane.box, hide, push) : null;
    },
    clear() {
      pane = null;
    },
  };
}

/** What the page sends the refraction worker: the pane to paint from (`pane`: its id), a push-in to paint for, or none. */
export type RefractionMsg =
  | ({ type: "pane"; pane: number } & Parameters<ReturnType<typeof refractionCore>["pane"]>[0])
  | { type: "paint"; id: number; pane: number; hide: number; push: Push }
  | { type: "clear" };
/** What it sends back for a paint: the atlas (null if that pane isn't the one it has), and what it was painted for. */
export type RefractionReply = { id: number; pane: number; hide: number; push: Push; atlas: LensAtlas | null };

/** The worker's side (refraction-worker.ts; refraction-client.ts mainPort without one): each message, and the reply to a paint. */
export function refractionHandler() {
  const core = refractionCore();
  let current = 0;
  return (m: RefractionMsg): RefractionReply | null => {
    if (m.type === "pane") {
      current = m.pane;
      core.pane(m);
      return null;
    }
    if (m.type === "clear") {
      current = 0;
      core.clear();
      return null;
    }
    return { id: m.id, pane: m.pane, hide: m.hide, push: m.push, atlas: m.pane === current ? core.paint(m.hide, m.push) : null };
  };
}
