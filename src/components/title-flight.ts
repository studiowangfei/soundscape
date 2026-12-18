/**
 * Opening a song from the landing wheel, its title flies to the song page (Tune → Title move; the user's trial,
 * 2026-12-02): the wheel's centred title holds while the wheel fades, then moves and grows into the song page's title,
 * each word to its place there, so a title that breaks into lines there reorganises on the way (TitleFlight.tsx flies
 * it). Pure, so it's tested in Node.
 */

import type { Param } from "./backdrops/params";
import { TITLE_MOVE_PARAM } from "./song-top";

/**
 * Tune → Title move: how the title flies (the user's to tweak, 2026-12-02), remembered in this browser (TITLE_FLIGHT_STORE)
 * and read as each flight starts. The spring: how long it takes (`response`, s: its natural period), how much it's held
 * back (`damping`: 1 comes to rest without passing its end; less overshoots and comes back; more creeps in) and how fast
 * it leaves (`launch`, a share of its natural speed). The path: bowed to one side (`arc`, a share of the way, + to the
 * right of its course), the title growing before or after it moves (`sizeTiming`, −1 to 1), a word going to another
 * line straight there (`lineChange` 0) or falling onto it first (1), and each word a moment after the one before
 * (`stagger`, ms). The defaults: the user's (2026-12-03; on 2026-12-02 0.6 s, 0.8, 0.6, 16 ms, and the wheel's sweep
 * back 1.2 s): a 0.75 s response, damped 0.85 (a slight bounce), launched at 0.5, straight to a new line, 14 ms between
 * words; the wheel's furthest rows 3 s sweeping back. Shown while the title flies (Title move's switch); on phones
 * the flight is half as strong in Damping and Word stagger (flightTuneFor).
 */
export const TITLE_FLIGHT_STORE = "soundscape.titleFlight";
export const TITLE_FLIGHT_PARAMS: Param[] = (
  [
    { key: "response", label: "Response", min: 0.2, max: 1.6, step: 0.05, value: 0.75, unit: "s" },
    { key: "damping", label: "Damping (1 = no bounce; phones: half)", min: 0.4, max: 2.5, step: 0.05, value: 0.85 },
    { key: "launch", label: "Launch speed", min: 0, max: 1.5, step: 0.05, value: 0.5 },
    { key: "arc", label: "Arc", min: -0.5, max: 0.5, step: 0.02, value: 0 },
    { key: "sizeTiming", label: "Size timing (− first, + last)", min: -1, max: 1, step: 0.05, value: 0 },
    { key: "lineChange", label: "Line change (0 straight, 1 drop first)", min: 0, max: 1, step: 0.05, value: 0 },
    { key: "stagger", label: "Word stagger (phones: half)", min: 0, max: 60, step: 2, value: 16, unit: "ms" }, // the user's (2026-12-04; was 14)
    // Song to song (the user's, 2026-12-03): how far the title and artist rise or drop, word by word, in heights of the
    // title's text; and the landing wheel's other rows sweeping out of the window and back (landing/sweep.ts), from the
    // inside out: each row's time, how long after the row nearer the centre each goes, and, coming back, the furthest
    // row's time (each further one taking longer, the furthest couple settling slowly).
    { key: "turnRise", label: "Song turn: rise (× title height)", min: 0.2, max: 3, step: 0.1, value: 1 },
    { key: "sweepTime", label: "Wheel sweep: each row's time", min: 100, max: 1500, step: 20, value: 300, unit: "ms" }, // the user's (2026-12-18; was 400)
    { key: "sweepPeel", label: "Wheel sweep: next row out after", min: 0, max: 200, step: 5, value: 40, unit: "ms" },
    { key: "sweepBack", label: "Wheel sweep back: furthest row's time", min: 100, max: 5000, step: 50, value: 2500, unit: "ms" }, // the user's (2026-12-18; was 3000); up to 5 s (the user's, 2026-12-03; was 3 s)
    // A new order (the sort menu's): the rows sweep in the same way, but only from this far out, fading in as they come
    // (the user's, 2026-12-03: from beyond the window's edges was too far); 0, fading in where they are.
    { key: "sortReach", label: "Sort: rows come in from", min: 0, max: 400, step: 4, value: 48, unit: "px" },
  ] satisfies Param[]
).map((p) => ({ ...p, when: TITLE_MOVE_PARAM.key }));
export type FlightTune = { response: number; damping: number; launch: number; arc: number; sizeTiming: number; lineChange: number; stagger: number; turnRise: number; sweepTime: number; sweepPeel: number; sweepBack: number; sortReach: number };
export const FLIGHT_DEFAULTS = Object.fromEntries(TITLE_FLIGHT_PARAMS.map((p) => [p.key, p.value])) as FlightTune;

/** The settings as saved (JSON, or anything), each a number within its range, else its default. */
export function readFlightTune(saved: unknown): FlightTune {
  let o: Record<string, unknown> = {};
  try {
    const v = typeof saved === "string" ? JSON.parse(saved) : saved;
    if (v && typeof v === "object") o = v as Record<string, unknown>;
  } catch {
    // Not JSON: the defaults.
  }
  const out = { ...FLIGHT_DEFAULTS };
  for (const p of TITLE_FLIGHT_PARAMS) {
    const v = o[p.key];
    if (typeof v === "number" && Number.isFinite(v)) out[p.key as keyof FlightTune] = Math.min(p.max, Math.max(p.min, v));
  }
  return out;
}

/**
 * The settings a flight uses: on phones (`phone`) half as strong as set, as it feels, not half the numbers (the user's,
 * 2026-12-02): bouncing half as far past its end (halfDamping), and each word half as long after the one before. Its
 * Response and the rest as set.
 */
export const flightTuneFor = (tune: FlightTune, phone: boolean): FlightTune => (phone ? { ...tune, damping: halfDamping(tune), stagger: tune.stagger / 2 } : tune);

/** How far past its end the flight swings (a share of the way; 0, none) with this damping and launch: the same at any
 * Response, which only sets how long it takes. */
export function bounce(tune: Pick<FlightTune, "damping" | "launch">) {
  const at = { ...FLIGHT_DEFAULTS, ...tune, response: 1 };
  let peak = 0;
  for (let t = 0; t <= 4; t += 1 / 200) peak = Math.max(peak, spring(t, at) - 1);
  return peak;
}

/** Below this share of the way, it doesn't bounce. */
const NO_BOUNCE = 1e-4;

/**
 * The damping for half the bounce `tune`'s has (damped more: the less it's damped, the further it swings). One that
 * doesn't bounce creeps in, damped over 1: half as far over 1 then (should a hard launch make that bounce, just enough
 * more not to).
 */
export function halfDamping(tune: Pick<FlightTune, "damping" | "launch">) {
  const { damping, launch } = tune;
  const of = (z: number) => bounce({ damping: z, launch });
  // The least damping between `lo` and `hi` that bounces no further than `target`.
  const solve = (target: number, lo: number, hi: number) => {
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (of(mid) > target) lo = mid;
      else hi = mid;
    }
    return hi;
  };
  const full = of(damping);
  if (full > NO_BOUNCE) return solve(full / 2, damping, 4);
  const creep = damping > 1 ? 1 + (damping - 1) / 2 : damping;
  return of(creep) > NO_BOUNCE ? solve(NO_BOUNCE, creep, damping) : creep;
}

/** A piece of a title that flies by itself: a word, or a Chinese or Japanese character (lines break between them). */
export type Token = { text: string; start: number; end: number };
export type Rect = { x: number; y: number; w: number; h: number };

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** A title's pieces, in order, with where each is in it (UTF-16 offsets, as a DOM Range takes them). */
export function titleTokens(text: string): Token[] {
  const out: Token[] = [];
  let start = -1;
  const end = (i: number) => {
    if (start >= 0) out.push({ text: text.slice(start, i), start, end: i });
    start = -1;
  };
  for (let i = 0; i < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(i)!);
    if (/\s/u.test(ch)) end(i);
    else if (CJK.test(ch)) {
      end(i);
      out.push({ text: ch, start: i, end: i + ch.length });
    } else if (start < 0) start = i;
    i += ch.length;
  }
  end(text.length);
  return out;
}

/** For each of the song page's pieces, the wheel's piece it flies from (the next one along with the same text), or
 * null: it comes in where it is (and a wheel's piece none flies from goes where it is). */
export function pairTokens(from: { text: string }[], to: { text: string }[]): (number | null)[] {
  let next = 0;
  return to.map((t) => {
    for (let i = next; i < from.length; i++) {
      if (from[i].text === t.text) {
        next = i + 1;
        return i;
      }
    }
    return null;
  });
}

/**
 * How far along the flight is (0 → 1) `t` seconds in, on a spring set by `tune` (its response, damping and launch
 * speed): at damping 1 it slows all the way in and comes to rest without passing its end (no bounce).
 */
export function spring(t: number, tune: FlightTune = FLIGHT_DEFAULTS) {
  if (t <= 0) return 0;
  const w = (2 * Math.PI) / tune.response;
  const z = tune.damping;
  const v0 = tune.launch * w;
  // Its distance from the end: −1 at first, moving at v0.
  if (Math.abs(z - 1) < 1e-4) return 1 - (1 + (w - v0) * t) * Math.exp(-w * t);
  if (z < 1) {
    const wd = w * Math.sqrt(1 - z * z);
    return 1 + Math.exp(-z * w * t) * (-Math.cos(wd * t) + ((v0 - z * w) / wd) * Math.sin(wd * t));
  }
  const r = w * Math.sqrt(z * z - 1);
  const [r1, r2] = [-z * w + r, -z * w - r];
  const c1 = (v0 + r2) / (r1 - r2);
  return 1 + c1 * Math.exp(r1 * t) + (-1 - c1) * Math.exp(r2 * t);
}

/** How long (s) until the spring stays within `px` of its end over a flight of `dist` px. */
export function springSettle(dist: number, px = 0.25, tune: FlightTune = FLIGHT_DEFAULTS) {
  let last = 0;
  for (let t = 0; t <= 4; t += 1 / 240) if (Math.abs(1 - spring(t, tune)) * dist > px) last = t;
  return last + 1 / 240;
}

/** Keyframes per second, the spring sampled into them (springFrames). */
export const FLIGHT_FPS = 60;
/** How long (ms) a flying piece can rest where it goes, still moving as far as the browser's concerned (springFrames),
 * for the page to hand its own over (TitleFlight.tsx). */
export const FLIGHT_HOLD = 10_000;
/** How long (ms) an animation of springFrames(`secs`, …, `wait`) runs. */
export const flightDuration = (secs: number, wait = 0) => wait + secs * 1000 + FLIGHT_HOLD;

/**
 * Keyframes for `secs` of the spring (`tune`), FLIGHT_FPS a second, `frame` giving each its look at the spring's progress
 * then: held at the start for `wait` ms, then the spring, the last on the end exactly (not the hair short of it the
 * spring has got to), then held there till FLIGHT_HOLD's out (an animation of flightDuration). The animation runs on
 * through the hold, so a piece resting there is still drawn as it was while moving (TitleFlight.tsx handOver). The wait
 * is in the keyframes, not the animation's delay: Safari starts an animation that has a delay only when the page's own
 * thread sees the delay is up, and that thread is busy as a page changes (the next page's fog being drawn, its layout),
 * so each word set off late, several at once, and jumped to where it should have got to (the user saw the words judder,
 * leaving a song page, 2026-12-03). Keyframes run by themselves in its compositor once started.
 */
export function springFrames<K extends object>(secs: number, tune: FlightTune, frame: (p: number) => K, wait = 0): (K & { offset: number })[] {
  const count = Math.ceil(secs * FLIGHT_FPS);
  const total = flightDuration(secs, wait);
  const frames = Array.from({ length: count + 1 }, (_, n) => ({ ...frame(n === count ? 1 : spring((n / count) * secs, tune)), offset: (wait + (n / count) * secs * 1000) / total }));
  return [...(wait > 0 ? [{ ...frame(0), offset: 0 }] : []), ...frames, { ...frame(1), offset: 1 }];
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * Where a piece is as it flies (its top left corner and height, px) at progress `p` (0 → 1, a little past 1 as the
 * spring settles), from its box on the wheel (`s`) to its box on the page (`t`). The title moves and grows as one,
 * after its first piece (`lead`); each piece keeps its place in it, in heights of its text (so the gaps grow with the
 * text), its place going from one to the other along one smooth curve: straight along the line; to another line,
 * falling onto it first and sweeping across after (or, back to the one line, sweeping along first and rising after),
 * so it doesn't run through the pieces before it.
 */
export function flightPath(s: Rect, t: Rect, lead: { s: Rect; t: Rect }, tune: Pick<FlightTune, "arc" | "sizeTiming" | "lineChange"> = FLIGHT_DEFAULTS) {
  const from = { x: (s.x - lead.s.x) / s.h, y: (s.y - lead.s.y) / s.h };
  const to = { x: (t.x - lead.t.x) / t.h, y: (t.y - lead.t.y) / t.h };
  // A cubic curve: to a line further from the first, its pulls both straight down from where it was, on the new line
  // (so it falls first, then sweeps across, in one movement); to one nearer (flying back to the wheel), the other way
  // round: along its own line first, then up, the same curve backwards; as far towards a straight line as Line change
  // says. On the same line, a straight one.
  const newLine = Math.abs(to.y - from.y) > 0.5;
  const pull = Math.abs(from.y) <= Math.abs(to.y) ? { x: from.x, y: to.y } : { x: to.x, y: from.y };
  const third = (k: number) => ({ x: lerp(from.x, to.x, k), y: lerp(from.y, to.y, k) });
  const bend = newLine ? tune.lineChange : 0;
  const [c1, c2] = [third(1 / 3), third(2 / 3)].map((c) => ({ x: lerp(c.x, pull.x, bend), y: lerp(c.y, pull.y, bend) }));
  // The arc: bowed off the title's course to its right (as it travels), most halfway.
  const [dx, dy] = [lead.t.x - lead.s.x, lead.t.y - lead.s.y];
  const len = Math.hypot(dx, dy) || 1;
  const side = { x: -dy / len, y: dx / len };
  // Size timing: the title's size along the way, eased to come before (−) or after (+) its move.
  const k = 1 + 2 * Math.abs(tune.sizeTiming);
  const grown = (p: number) => (p <= 0 || p >= 1 || !tune.sizeTiming ? p : tune.sizeTiming > 0 ? p ** k : 1 - (1 - p) ** k);
  return (p: number) => {
    const h = lerp(s.h, t.h, grown(p));
    const q = 1 - p;
    const [a, b, c, d] = [q * q * q, 3 * q * q * p, 3 * q * p * p, p * p * p];
    const x = a * from.x + b * c1.x + c * c2.x + d * to.x;
    const y = a * from.y + b * c1.y + c * c2.y + d * to.y;
    const bow = tune.arc * len * 4 * p * q;
    return { x: lerp(lead.s.x, lead.t.x, p) + x * h + bow * side.x, y: lerp(lead.s.y, lead.t.y, p) + y * h + bow * side.y, h };
  };
}

/**
 * Room round each flying piece's text, in ems of its type: Safari draws a moving piece (a layer of its own) only within
 * its box, and some letters' ink runs past theirs: the J's tail, 0.14em to the left of "Jackson"; the f's hook, 0.1em to
 * the right of "of" (Libre Baskerville). The user saw them cut off as the title flew (2026-12-05).
 */
export const INK_ROOM = 0.3;

/**
 * A flying piece's box (TitleFlight.tsx): its text at `r` (px), with INK_ROOM round it, scaled about the text's top
 * left corner (where the flight's transforms take it from); shown as far as `shown` of the way across (a long title cut
 * short by the wheel's ellipsis), the room above, below and before it kept.
 */
export function pieceBox(r: Rect, shown: number) {
  const room = `${INK_ROOM}em`;
  return {
    left: `calc(${r.x}px - ${room})`,
    top: `calc(${r.y}px - ${room})`,
    padding: room,
    transformOrigin: `${room} ${room}`,
    clipPath: shown < 1 ? `inset(0 calc(${room} + ${(1 - shown) * r.w}px) 0 0)` : undefined,
  };
}

/** How much of a piece shows across on the wheel, 0–1, where a long title is cut short at `clip` (px; null: whole). */
export function shownShare(r: Rect, clip: number | null) {
  if (clip === null) return 1;
  return Math.max(0, Math.min(1, (clip - r.x) / r.w));
}
