/**
 * The landing page's song wheel, as pure functions (no DOM, so they're tested in Node): its measurements, how a row
 * looks at a given offset from the centre (on a drum, like the iOS inline picker), the loop, and how a release
 * settles. Positions and offsets are in rows; velocities in rows per second.
 */
import { SidewaysWheel } from "../cards/switch";

/** Tunable in the landing Tune panel's Wheel group (params.ts WHEEL_PARAMS uses the same keys). */
export type WheelSettings = {
  /** Drum diameter, as a multiple of the window height. */
  drum: number;
  /** Row spacing, as a multiple of the text size. */
  spacing: number;
  /** Extra room above and below the focused song, as a multiple of the text size (see focusGap). */
  focusGap: number;
  /** How much smaller each row away from the centre is. */
  falloff: number;
  /** How much of the window's width the longest title spans at the centre. */
  longest: number;
  /** Opacity of the songs right next to the centred one (further ones fade further). */
  dim: number;
  /** The titles' size, as a multiple of the size that fits (`longest`); 1 when not given. The bar and icons keep theirs. */
  titleSize?: number;
  /** The largest the centre size gets, px (wide screens); no cap when not given. */
  maxSize?: number;
  /** The largest the titles get, px (wide screens), on their own: past `maxSize` they keep growing to this; no cap when not given. */
  maxTitle?: number;
};

/** Rows further than this from the centre are never drawn. */
const MAX_OFFSET = 12;

/**
 * The wheel's measurements for this window: the centre text size (so the longest title, `longestAt100` px wide at
 * 100 px, plus the bar round it, `barEm` em and `barPx` px wider, spans `longest` of the width; every title uses it),
 * but never over `maxSize` (wide screens: it grew with the window's width, the titles, the search bar and its circles,
 * and the emoji with it, the user's, 2026-12-04) nor under `minSize` (see centreFloor, which wins); the row spacing; the drum's radius and the angle between rows on it;
 * and `maxText`, the widest a title may be inside the bar (where the floor wins, longer titles are fitted by rowFit).
 * `textSize` is what the titles are set at (Title size × the size that fits, never under the floor's), and the rows are
 * spaced by it; it has a cap of its own, `maxTitle` (the user's, 2026-12-04: titles to 64 px, the bar and icons staying
 * at 48), so on wide screens it keeps growing after the centre size stops. The bar, and every icon on the site, are
 * sized from `centerSize`, so they keep their size as the titles grow or shrink.
 */
export function wheelGeometry(s: WheelSettings, view: { w: number; h: number }, longestAt100: number, barEm = 0, barPx = 0, minSize = 0, textBar?: { em: number; px: number }) {
  const fit = Math.max(1, s.longest * view.w - barPx) / Math.max(1e-6, longestAt100 / 100 + barEm);
  const centerSize = Math.max(minSize, Math.min(fit, s.maxSize ?? Infinity));
  const k = s.titleSize ?? 1;
  const textSize = Math.max(minSize * k, Math.min(fit * k, s.maxTitle ?? Infinity));
  const pitch = s.spacing * textSize;
  const radius = (s.drum * view.h) / 2;
  // `textBar`: a bar wider than the one the size is set for (Tune → Icons' circles) takes its room from the longest
  // titles only, so the text size, and every icon on the site sized from it, stays put.
  const bar = textBar ?? { em: barEm, px: barPx };
  const maxText = Math.max(1, Math.max(s.longest, 0.92) * view.w - bar.px - bar.em * centerSize);
  return { centerSize, textSize, pitch, radius, stepDeg: (pitch / radius) * (180 / Math.PI), maxText };
}

/**
 * What the bar's height round the title (its line, Padding top and bottom) and the room round the focused song are in em
 * of, px, so they keep their proportion to the titles: the centre size, but past Largest size, where the titles grow on
 * by themselves, theirs over Title size (the user's, 2026-12-04: the padding had looked cramped round them).
 */
export const barText = (geo: { textSize: number }, s: Pick<WheelSettings, "titleSize">) => geo.textSize / (s.titleSize ?? 1);

/**
 * The smallest the centred title may be: sizing every title to fit the longest across the width makes them tiny on
 * phones (12 px on an iPhone), so ~30 px there, a little more on tablets, at most 40 px. Desktop windows size their
 * titles bigger than this anyway, so it changes nothing there.
 */
export function centreFloor(view: { w: number; h: number }) {
  return Math.min(40, Math.max(30, 0.045 * Math.min(view.w, view.h)));
}

/**
 * How a title `widthAt100` px wide at 100 px type is set: at the centre size if it fits in `maxText`, else smaller to
 * fit, down to `floor` of the centre size; past that it's cut short (`clip`, shown with an ellipsis). `width` is how
 * wide it then is on screen at the centre.
 */
export function rowFit(widthAt100: number, centerSize: number, maxText: number, floor = 0.5) {
  const natural = (widthAt100 * centerSize) / 100;
  const scale = Math.min(1, Math.max(floor, maxText / Math.max(1e-6, natural)));
  return { size: centerSize * scale, width: Math.min(natural * scale, maxText), clip: natural * scale > maxText + 0.5 };
}

/**
 * A row `offset` rows from the centre: its tilt on the drum, its size (1 at the centre), its opacity, and whether it
 * shows. Opacity sets the focused song apart: full at the centre, `dim` one row out (smoothly in between, so a song
 * brightens as it turns in), and fading further towards the drum's edges.
 */
export function rowLook(offset: number, look: { stepDeg: number; falloff: number; dim: number }) {
  const angleDeg = offset * look.stepDeg;
  const near = Math.max(0, 1 - Math.abs(offset));
  return {
    angleDeg,
    scale: Math.max(0.35, 1 - look.falloff * Math.abs(offset)),
    opacity: Math.max(0, 1 - Math.abs(angleDeg) / 95) * (look.dim + (1 - look.dim) * near),
    visible: Math.abs(angleDeg) < 90 && Math.abs(offset) <= MAX_OFFSET,
  };
}

/**
 * How far a row `offset` rows from the centre is pushed away from it, in px, to give the focused song `px` more room
 * above and below: in full from one row out (so the rows beyond keep their spacing), easing to nothing at the centre
 * (so a song turning in closes the gap smoothly).
 */
export function focusGap(offset: number, px: number) {
  return px * Math.max(-1, Math.min(1, offset));
}

/** The song a wheel row shows: the list loops, so rows past either end are songs from the other end. */
export function wrap(i: number, n: number) {
  return ((i % n) + n) % n;
}

/** How many rows apart `a` and `b` are the short way round a loop of `n` (fractional rows allowed). */
function loopDistance(a: number, b: number, n: number) {
  const d = (((b - a) % n) + n) % n;
  return Math.min(d, n - d);
}

/**
 * Whether the wheel is travelling through several songs at once (the search bar fades meanwhile): it's headed two or
 * more songs from `from`, the row it set off from, or a drag has carried it more than a song and a half. A single step
 * never counts. `to` is where it's going, `pos` where it is; rows loop round `n` songs.
 */
export function travelling(from: number, to: number, pos: number, n: number, dragging: boolean) {
  return loopDistance(from, to, n) >= 2 || (dragging && loopDistance(from, pos, n) > 1.5);
}

/** The row showing song `i` that's nearest to `pos`: going to a song takes the short way round the loop. */
export function nearestEquivalent(pos: number, i: number, n: number) {
  const base = Math.round(pos);
  let d = wrap(i - base, n);
  if (d > n / 2) d -= n;
  return base + d;
}

/** Where a released drag settles, like turning a page: at most one row past where the finger left it (a mouse). */
export function flickTarget(pos: number, vel: number) {
  return Math.round(pos + Math.sign(vel) * Math.min(0.75, Math.abs(vel) * 0.1));
}

/**
 * A flick by finger glides on: as far as it would coast at the finger's speed for `tau` s (slowing down all the way),
 * at most `max` rows, so a gentle swipe moves about a song past where the finger left it and a hard one a few, never a
 * long run (the scrolling should feel like paging, not traversing, 2026-10-28; but a swipe has to carry, 2026-11-08).
 */
export const GLIDE = { tau: 0.3, max: 6 };

/**
 * A trackpad swipe, likewise: as far as its fastest push in the first `pushMs` (rows/s) would coast for `tau` s, from
 * one song to GLIDE.max. Shorter than a finger's: the trackpad's own acceleration already makes its deltas big.
 */
export const SWIPE = { tau: 0.18, pushMs: 200 };

/** How many songs a trackpad swipe whose fastest push was `vel` rows/s turns: at least one, at most GLIDE.max. */
export const swipeRows = (vel: number) => Math.min(GLIDE.max, Math.max(1, Math.round(Math.abs(vel) * SWIPE.tau)));

/** Where a flick by finger at `vel` rows/s, let go at `pos`, comes to rest (never short of where a mouse's would). */
export function glideTarget(pos: number, vel: number) {
  const page = flickTarget(pos, vel);
  const glide = Math.round(pos + Math.sign(vel) * Math.min(GLIDE.max, Math.abs(vel) * GLIDE.tau));
  return Math.sign(vel) * (glide - page) > 0 ? glide : page;
}

/** One step of a critically damped spring towards `target` (`dt` in seconds). */
export function springStep(pos: number, vel: number, target: number, dt: number) {
  const v = vel + (170 * (target - pos) - 26 * vel) * dt;
  return { pos: pos + v * dt, vel: v };
}

/** How far a random spin (the 🎲) turns the wheel, in songs: at least four, so it reads as a spin, at most twelve. */
const ROLL = { min: 2, max: 15 };

/**
 * Where a random spin (the 🎲) sends the wheel from row `from` (of a loop of `count` songs): ROLL.min to
 * ROLL.max songs on down the list, each as likely (`rand` is Math.random's [0, 1)); never round to the song it's on.
 * With one song there's nowhere to go.
 */
export function rollTarget(from: number, count: number, rand: number) {
  if (count < 2) return from;
  const max = Math.min(ROLL.max, count - 1);
  const min = Math.min(ROLL.min, max);
  return from + min + Math.min(max - min, Math.floor(rand * (max - min + 1)));
}

/** How long a spin of `rows` rows takes, s: about a second, longer the further it goes. */
export const rollSecs = (rows: number) => Math.min(1.2, 0.5 + 0.06 * Math.abs(rows));

/** The rows whose covers to prefetch: two either side of the focused one, round the loop. */
export function prefetchRows(focused: number, count: number): number[] {
  return [...new Set([-2, -1, 1, 2].map((d) => wrap(focused + d, count)))].filter((i) => i !== focused);
}

/**
 * What a wheel event does: Ctrl+wheel and trackpad pinches zoom the page (ignored here); a trackpad scrolls (followed
 * continuously); a mouse wheel's notch steps one row. Chrome and Safari give trackpads a (non-standard) wheelDelta of
 * exactly −3 × the delta and mouse notches wheelDeltas in 120s; without that, small pixel deltas are a trackpad.
 */
export function wheelAction(e: { deltaMode: number; deltaY: number; ctrlKey: boolean; wheelDeltaY?: number }): "ignore" | "scroll" | "notch" {
  if (e.ctrlKey || e.deltaY === 0) return "ignore";
  if (e.deltaMode !== 0) return "notch";
  const w = e.wheelDeltaY;
  if (w && Math.abs(w + 3 * e.deltaY) <= 2) return "scroll";
  if (w && w % 120 === 0) return "notch";
  return Math.abs(e.deltaY) < 50 ? "scroll" : "notch";
}

/**
 * What a sideways swipe claims of a wheel event: "swipe", one mostly across (a trackpad's, or a mouse's sideways wheel);
 * "still", one that hasn't moved (a trackpad gesture's first can be), none of the page's but kept from the browser
 * all the same: in Chrome a gesture whose first event goes uncancelled can't be cancelled after, so its back or
 * forward swipe would have it. A pinch (Ctrl) is the browser's zoom. null: up or down, the page's own.
 */
export function sideClaim(e: { deltaX: number; deltaY: number; ctrlKey: boolean }): "swipe" | "still" | null {
  if (e.ctrlKey) return null;
  if (e.deltaX === 0 && e.deltaY === 0) return "still";
  return Math.abs(e.deltaX) > Math.abs(e.deltaY) ? "swipe" : null;
}

/**
 * A two-finger sideways swipe that goes somewhere, the page's own, not the browser's back and forward (which went to
 * whichever song page was next in the history: the user's, 2026-12-02): `dir` 1 the fingers going left (as Forward
 * goes on: on the landing page, into the song in the middle), -1 going right (as Back: from a song page back to the
 * wheel). It goes once it has gone as far as an open card's swipe must (cards/switch.ts), once a swipe; the other way,
 * nothing.
 */
export class SideSwipe {
  private sideways = new SidewaysWheel();
  constructor(private dir: -1 | 1) {}

  /** A sideways wheel event (sideClaim "swipe") at `now` ms: true to go. */
  wheel(e: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey: boolean; wheelDeltaX?: number }, now: number): boolean {
    const notch = wheelAction({ deltaMode: e.deltaMode, deltaY: e.deltaX, ctrlKey: e.ctrlKey, wheelDeltaY: e.wheelDeltaX }) === "notch";
    const out = this.sideways.wheel(e.deltaX, notch, now, 0, (d) => d === this.dir);
    return !!out && "go" in out;
  }
}
