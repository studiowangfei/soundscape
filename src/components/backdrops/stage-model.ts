/**
 * The backdrop stage's rules (Stage.tsx draws them): one backdrop above every page, which each page tells what to show
 * (a scene). Each scene key gets a pane of its own (the landing page one for its whole visit, a song page one per song);
 * a new pane builds unseen under the one on screen, and takes over only once it has drawn, so the window never goes
 * dark between pages. Going between the landing page and a song moves the cover itself, as seen through the mist,
 * from one frame to the other; the landing page's fog starts as thick as the song's was (a song's starts clear). Pure, so it's tested in Node.
 */
import type { Box } from "../cards/morph";
import { STACK, type coverFrame, type Layout, type Song } from "./art";
import type { VariantKey } from "./Backdrop";
import type { Params } from "./params";

export type Mode = "landing" | "song";

/** What a page shows: `key` names its pane (the same key keeps the pane, with these props; a new one starts afresh). */
export type Scene = { mode: Mode; key: string; song: Song; variant: VariantKey; params: Params; layout: Layout; seed?: number; hold?: boolean };

/** hidden: building unseen; entering: fading in; shown: on screen; leaving: fading out, then gone. */
export type Phase = "hidden" | "entering" | "shown" | "leaving";
/**
 * `drift`: how far (px) the pane moves as it fades, for a turn to another song (driftPath): positive for the next song
 * (one coming in rises from below, one going rises away), negative for the previous (both move down), 0 in place.
 */
export type Pane = { id: number; scene: Scene; ready: boolean; phase: Phase; drift: number };
/** Panes bottom to top; `moving`: the cover is moving between frames and a new pane waits (until it has landed, to mist
 * over it at rest: enterHow). */
export type StageState = { panes: Pane[]; moving: boolean; nextId: number };
export type StageAction =
  | { type: "show"; scene: Scene; drift?: number }
  | { type: "ready"; id: number }
  | { type: "entered"; id: number }
  | { type: "gone"; id: number }
  | { type: "moveStart" }
  | { type: "moveDone" };

export const EMPTY_STAGE: StageState = { panes: [], moving: false, nextId: 1 };

/** The transitions' timings (ms), in one place to tune by eye. */
export const TIMING = {
  /** The landing page's wheel and buttons fade out before a song opens. */
  landingExit: 200,
  /** A song page's title and cards fade out before the next page. */
  songExit: 180,
  /** The outgoing pane fades off the moving (misted) cover as it starts: its droplets, writing and wipes go. */
  dropsOut: 200,
  move: 500,
  moveEase: "cubic-bezier(0.65, 0, 0.35, 1)",
  /** The incoming fog over the moving (misted) cover, once it has landed (or once drawn, if later): over this long. */
  mistOver: 300,
  /** One pane over another in place (song to song, a backdrop style switched), and a fresh page's fade-in. */
  handover: 400,
  /** The incoming page's own text and controls fade up… */
  entrance: 400,
  /** …from this far into the move. */
  entranceAt: 0.6,
} as const;

/** A pane that hasn't drawn by now takes over anyway (its cover never loaded): the page shows its dark base. */
export const READY_TIMEOUT_MS = 4000;

function sameParams(a: Params, b: Params) {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

/** The same scene, though maybe new objects (pages pass fresh ones every render). */
export function sameScene(a: Scene, b: Scene): boolean {
  return (
    a.mode === b.mode &&
    a.key === b.key &&
    a.variant === b.variant &&
    a.layout === b.layout &&
    a.seed === b.seed &&
    a.hold === b.hold &&
    a.song.cover === b.song.cover &&
    a.song.title === b.song.title &&
    a.song.artist === b.song.artist &&
    a.song.coverKind === b.song.coverKind &&
    sameParams(a.params, b.params)
  );
}

const visible = (p: Pane) => p.phase === "shown" || p.phase === "entering";

/** The top pane takes over once it has drawn and no move is under way; the others fade out, drifting as it does. */
function promote(s: StageState): StageState {
  const top = s.panes[s.panes.length - 1];
  if (!top || top.phase !== "hidden" || !top.ready || s.moving) return s;
  return { ...s, panes: s.panes.map((p) => (p === top ? { ...p, phase: "entering" } : visible(p) ? { ...p, phase: "leaving", drift: top.drift } : p)) };
}

function step(s: StageState, a: StageAction): StageState {
  const set = (id: number, f: (p: Pane) => Pane) => ({ ...s, panes: s.panes.map((p) => (p.id === id ? f(p) : p)) });
  switch (a.type) {
    case "show": {
      const same = s.panes.find((p) => p.scene.key === a.scene.key && p.phase !== "leaving");
      if (same) return sameScene(same.scene, a.scene) ? s : set(same.id, (p) => ({ ...p, scene: a.scene }));
      // Newest wins: a pane that never got on screen is dropped for this one.
      const kept = s.panes.filter((p) => p.phase !== "hidden");
      return { ...s, panes: [...kept, { id: s.nextId, scene: a.scene, ready: false, phase: "hidden", drift: a.drift ?? 0 }], nextId: s.nextId + 1 };
    }
    case "ready":
      return set(a.id, (p) => (p.ready ? p : { ...p, ready: true }));
    case "entered":
      return set(a.id, (p) => (p.phase === "entering" ? { ...p, phase: "shown" } : p));
    case "gone":
      return { ...s, panes: s.panes.filter((p) => p.id !== a.id) };
    case "moveStart":
      return { ...s, moving: true, panes: s.panes.map((p) => (visible(p) ? { ...p, phase: "leaving", drift: 0 } : p)) };
    case "moveDone":
      return { ...s, moving: false };
  }
}

/**
 * How thick a page's fog starts, given how thick the page left's had got (`carried`): a song page's starts clear, so it
 * thickens over its own time from when the song opens; the landing page's carries on from where the song's had got.
 */
export const startThickness = (mode: Mode, carried: number) => (mode === "song" ? 0 : carried);

/**
 * How an incoming pane fades in: with a move, over the cover once it has landed and is at rest, for TIMING.mistOver
 * however late the pane was drawn (fading in while the cover was still on its way, the incoming page, still and at the
 * cover's end, and clearer than the mist the cover carries, caught the eye first: the cover seemed to jump the last
 * stretch); otherwise a handover.
 */
export function enterHow(moving: boolean): { ms: number; easing: string } {
  return moving ? { ms: TIMING.mistOver, easing: "ease-in-out" } : { ms: TIMING.handover, easing: "ease" };
}

/**
 * Where a pane's drift takes it over its fade (px down the window; negative is up): one coming in from `drift` below
 * its place to its place, one going from its place to `drift` above it. For the previous song `drift` is negative, so
 * both move down.
 */
export const driftPath = (phase: "entering" | "leaving", drift: number): [number, number] => (phase === "entering" ? [drift, 0] : [0, -drift]);

/**
 * The song cover the backdrop has on screen, for the player's thumbnail (player/PlayerCover.tsx): the newest song pane
 * shown or fading in (null before one is, or over the landing page's). While it fades in over another song's, `turn`:
 * the thumbnail hands over with it, from `from`, drifting as it does (`id`: the incoming pane, whose handover it keeps
 * time with). A song still building leaves the one on screen in place.
 */
export function screenCover(panes: Pane[]): { cover: string | null; turn: { id: number; from: string; drift: number } | null } {
  const songs = panes.filter((p) => p.scene.mode === "song" && p.phase !== "hidden");
  const top = songs.findLast((p) => p.phase !== "leaving");
  if (!top) return { cover: null, turn: null };
  const cover = top.scene.song.cover;
  const from = top.phase === "entering" ? songs.findLast((p) => p.phase === "leaving" && p.id < top.id) : undefined;
  return { cover, turn: from && from.scene.song.cover !== cover ? { id: top.id, from: from.scene.song.cover, drift: top.drift } : null };
}

/**
 * When a pane's clocks start (its push-in and its fog thickening; performance.now() ms). One a move brings in (ids from
 * its `firstPane` on): as the cover lands (it lands on the push-in's start, so the two meet exactly), or now if that's
 * past (it waits there at that start); any other pane: now.
 */
export function paneClock(move: { firstPane: number; startedAt: number } | null, id: number, now: number): number {
  return move && id >= move.firstPane ? Math.max(now, move.startedAt + TIMING.move) : now;
}

/** The scene `key` is fully on screen: its pane has finished fading in (and isn't fading out). */
export const isShown = (s: StageState, key: string) => s.panes.some((p) => p.scene.key === key && p.phase === "shown");

export function stageReducer(s: StageState, a: StageAction): StageState {
  const next = step(s, a);
  return next === s ? s : promote(next);
}

/**
 * Where the scene canvas pushes in towards (its CSS transform-origin, globals.css .animate-subtle-zoom and zoomOrigin):
 * the window's centre where the cover fills it or is centred in it (.zoom-centred), the cover's centre where it sits
 * beside the content, and the centre of the band it covers on the stacked layout (50% 35%).
 */
export function sceneOrigin(f: ReturnType<typeof coverFrame>, W: number, H: number): { x: number; y: number } {
  if (f.fill || f.centred) return { x: W / 2, y: H / 2 };
  return f.wide ? { x: f.ox + f.side / 2, y: H / 2 } : { x: W / 2, y: (H * STACK) / 2 };
}

/** The cover's square as seen on screen, pushed in `z` about `origin`. */
export function visibleBox(f: { side: number; ox: number; oy: number }, z: number, origin: { x: number; y: number }): Box {
  return { left: origin.x + (f.ox - origin.x) * z, top: origin.y + (f.oy - origin.y) * z, width: f.side * z, height: f.side * z };
}

/** The cover sits somewhere else on the other page (the landing page and a song's), so it moves there. */
export function needsMove(a: { side: number; ox: number; oy: number }, b: { side: number; ox: number; oy: number }): boolean {
  return a.side !== b.side || a.ox !== b.ox || a.oy !== b.oy;
}

/** The moving cover's edge fade: where its fade starts and ends across (x) and down (y), in % of the moving picture. */
export type Edge = { x0: number; x1: number; x2: number; x3: number; y0: number; y1: number; y2: number; y3: number };

/** Which way a page lays its cover out, for its edge fade: filling the window, beside the content, centred in a wide
 * window, in the middle of an upright one (art.ts coverFrame's "middle"), or stacked above the content. */
export type Kind = "fill" | "wide" | "centred" | "middle" | "stacked";
export const kindOf = (f: { wide: boolean; fill: boolean; centred?: true }): Kind => (f.fill ? "fill" : f.centred ? (f.wide ? "centred" : "middle") : f.wide ? "wide" : "stacked");

/**
 * The edge fade a page's fog lays on its cover (variants.tsx fadeStops), for the moving cover: a picture of the cover
 * square with a margin `M` round it (as a fraction of the square's side), faded as a page whose own margin (its edge
 * bleed) is `m` ≤ M. Beside the content (wide): transparent at the margin's outer edge, opaque from 30% into the cover
 * from the left, and from the cover's edge top, bottom and right (with no margin: 10% in, top and bottom, and a hard
 * right edge). Stacked: opaque over the whole cover, fading across the margin on every side (with no margin: hard
 * edges, but for the cover's last 10% at the bottom). Centred: as stacked (with no margin: its last 10% at the left and
 * right, hard top and bottom, the window's edges). Middle: as centred, turned (with no margin: its last 10% at the top
 * and bottom, hard sides). Filling the window: no fade.
 */
export function edgeStops(kind: Kind, m: number, M: number): Edge {
  if (kind === "fill") return { x0: 0, x1: 0, x2: 100, x3: 100, y0: 0, y1: 0, y2: 100, y3: 100 };
  const T = 1 + 2 * M;
  const at = (v: number) => (v / T) * 100;
  if (kind === "centred" && !(m > 0)) return { x0: at(M), x1: at(M + 0.1), x2: at(M + 0.9), x3: at(M + 1), y0: at(M), y1: at(M), y2: at(M + 1), y3: at(M + 1) };
  if (kind === "middle" && !(m > 0)) return { x0: at(M), x1: at(M), x2: at(M + 1), x3: at(M + 1), y0: at(M), y1: at(M + 0.1), y2: at(M + 0.9), y3: at(M + 1) };
  if (kind === "centred" || kind === "middle") return { x0: at(M - m), x1: at(M), x2: at(M + 1), x3: at(M + 1 + m), y0: at(M - m), y1: at(M), y2: at(M + 1), y3: at(M + 1 + m) };
  if (kind === "stacked") return { x0: at(M - m), x1: at(M), x2: at(M + 1), x3: at(M + 1 + m), y0: at(M - m), y1: at(M), y2: at(M + 1 - (m > 0 ? 0 : 0.1)), y3: at(M + 1 + m) };
  const inner = m > 0 ? 0 : 0.1;
  return { x0: at(M - m), x1: at(M + 0.3), x2: at(M + 1), x3: at(M + 1 + m), y0: at(M - m), y1: at(M + inner), y2: at(M + 1 - inner), y3: at(M + 1 + m) };
}

/** How bright the moving cover is: on screen at its start and end (`fromDim`, `toDim`: the fogs' brightness), what its
 * picture is drawn at (`drawn`: the misted cover has the outgoing fog's brightness in it; the clear cover 1), and its
 * glow on each page (the fogs' `glow`). */
export type MoverLight = { fromDim: number; toDim: number; drawn: number; fromGlow: number; toGlow: number };

/**
 * The moving cover's brightness() filter and its glow's opacity, at the start and the end. The filter is the brightness
 * on screen over what the picture is drawn at. The glow is the picture drawn small and blurred, so it's dimmed with it
 * and lifted back by the same.
 */
export function moverLight(l: MoverLight): { dim: [number, number]; glow: [number, number] } {
  const d = l.drawn || 1;
  return { dim: [l.fromDim / d, l.toDim / d], glow: [Math.min(1, l.fromGlow / d), Math.min(1, l.toGlow / d)] };
}

/**
 * A move turned back mid-way (Close while a song opens, or a song opened while Close's move runs) starts from what's on
 * screen: `filter` is the moving cover's brightness() filter where it has got to, `glow` its glow's opacity. Its picture
 * is the one already moving (drawn at `drawn`), or the opened song's clear cover (`next`: drawn at 1, under the same
 * filter), so the filter and the glow carry on from where they were, and the move ends at the page's own brightness.
 */
export function turnedBackLight(filter: number, glow: number, drawn: number, next: boolean): Pick<MoverLight, "fromDim" | "drawn" | "fromGlow"> {
  const d = next ? 1 : drawn || 1;
  return { fromDim: filter * d, drawn: d, fromGlow: glow * d };
}
