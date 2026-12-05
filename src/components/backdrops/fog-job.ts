/**
 * One fog render, as the background worker runs it (fog-worker.ts) and as the main thread runs it when no worker is
 * available. Pure, so it's tested in Node.
 */
import { dropPainter, lensBox, renderFog, type FogParams, type LensDrop, type LensView, type Push } from "./fog-render";
import { paintLenses, type LensAtlas } from "./refraction";
import { paintSurround, surroundSides, tintColours } from "./side-tint";

/**
 * A cover centred in the window (art.ts coverFrame's `centred`), whose surround is painted with the pane: the cover's
 * square in the window (`frame`, CSS px), the window's size, and where the cover is in the pane (its px).
 */
export type SurroundJob = { frame: { side: number; ox: number; oy: number }; W: number; H: number; box: { x: number; y: number; w: number; h: number } };
/**
 * `view`: the droplets drawn sharper, for the part of the pane the window shows (renderFog; beads.ts). `lens`: the
 * lenses `from` px in radius and bigger (on the droplets' layer) left out of it, and `drops` (fog-render.ts lensDrops:
 * those of them on the glass) painted into an atlas of their own for the push-in `push` (refraction.ts), for the page to
 * paint again as the scene pushes in.
 */
export type FogJob = { id: number; src: Uint8ClampedArray; size: number; scale: number; params: FogParams; view?: LensView; surround?: SurroundJob; lens?: { drops: LensDrop[]; push: Push; from: number } };
type Px = Uint8ClampedArray<ArrayBuffer>;
/**
 * What the page needs (see renderFog): the scene through the mist, the droplets, the tiniest alone and the clear view;
 * with `surround`, the window round the cover in its edges' colours too (side-tint.ts paintSurround: null with none).
 */
export type FogResult = { id: number; scene: Px; lenses: Px; specks: Px; clear: Px; surround?: { data: Px; width: number; height: number } | null; atlas?: LensAtlas };

export function runFogJob(job: FogJob): FogResult {
  const { scene, lenses, specks, clear } = renderFog(job.src, job.size, job.scale, job.params, job.view, job.lens?.from);
  const atlas = job.lens && paintLenses(dropPainter(job.src, job.size, job.params, lensBox(job.size, job.view).k), job.lens.drops, lensBox(job.size, job.view), job.params.opacity * 0.92, job.lens.push);
  const r: FogResult = { id: job.id, scene, lenses, specks, clear, ...(atlas ? { atlas } : {}) };
  if (!job.surround) return r;
  // Here rather than on the page: it took the landing page 20 ms in Safari, in the way of its wheel (2026-12-04).
  const { frame, W, H, box } = job.surround;
  const cols = Object.fromEntries(surroundSides(frame, W, H).map((side) => [side, tintColours(clear, job.size, box, side, scene)]));
  return { ...r, surround: paintSurround(frame, cols, W, H) };
}
