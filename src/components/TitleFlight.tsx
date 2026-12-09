"use client";

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { rowFit } from "./landing/wheel";
import { matches, PHONE_LAYOUT_QUERY } from "./env";
import { flightDuration as held, flightPath, flightTuneFor, pairTokens, pieceBox, shownShare, spring, springFrames, springSettle, titleTokens, type FlightTune, type Rect } from "./title-flight";
import { savedFlightTune } from "./useTitleFlightTune";
import { appendTitleWords } from "./TitleWords";

/**
 * The song title's flight from the landing wheel to the song page (title-flight.ts; Tune → Title move). The two
 * pages are two routes, so the title flies on a layer of the site's own (TitleFlightLayer, in the root layout), as the
 * cover moves on the backdrop stage. The landing page knows where it's going the moment a song is opened: it keeps the
 * song page's title laid out unseen (SongTitle.tsx SongTitleProbe), so the title leaves the wheel at once
 * (startTitleFlight), on a soft spring, as one, each piece (a word, or a Chinese character) keeping its place in it or
 * bowing onto its new line. The song page, once it has laid its own title out, hides it and hands it over
 * (landTitleFlight), hearing when the title is nearly there (for its artist line) and getting it back as the copy
 * settles on it (should it be a little elsewhere, the copy glides the rest of the way first): its own comes up under
 * the copy, which then goes (handOver). Leaving the song page
 * for the wheel, it flies back the same way (flyBackToWheel): to where the wheel will show it, which the song page
 * works out itself, the landing page holding its own title back until it's handed over (titleFlying, "close"). Each
 * piece is drawn twice, in the type it leaves and the type it arrives in, flying together and crossing over early, so
 * it grows (or shrinks) crisp into its new type and lands on it exactly. It runs in the browser's compositor: the next
 * page loading meanwhile can't make it stutter.
 */

type Font = { family: string; size: string; weight: string; spacing: string };
/** A piece of text as laid out; `virtual`: not on the page, a place made up for one with nowhere to come from or go
 * (the artist, which the wheel doesn't show; a song turn's words before they rise into place or after they've gone);
 * `solo`: a whole line that moves as one with the title, not word by word (the artist). */
type Piece = { text: string; rect: Rect; font: Font; shown: number; virtual?: true; solo?: true };
/** A line of a page's text: the element it's laid out in and the text (a song's title, its artist); `whole`: it moves
 * as one, not word by word (the artist: the user's, 2026-12-03). */
export type Line = { el: Element; text: string; whole?: true };
type Flight = {
  id: number;
  slug: string;
  /** To the song page (opening it from the wheel), back to the wheel, or song to song (startTurnFlight). */
  kind: "open" | "close" | "turn";
  from: Piece[];
  to: Piece[];
  pairs: (number | null)[];
  /** Its springs have run their course (the copy rests on where the title goes, its animations held there). */
  settled: boolean;
  /** The page's own lines (`els`), handed over: shown again as the copy lands (`done`); `at`, where their pieces really
   * are (the copy's pieces that are on the page, which come first). */
  handed?: { done: () => void; at: Rect[]; els: Element[] };
  /** Over as it comes to rest, nothing to hand over to (a song turn's words leaving). */
  ends?: true;
  /** The copy's page-type pieces, for the last glide, and the layer they're on (TitleFlightLayer's). */
  els?: HTMLElement[];
  host?: HTMLElement;
  /** When it left (performance.now() ms). */
  at: number;
  /** When its springs set off (performance.now() ms): once its animations had started, a moment after `at`. */
  flownAt?: number;
  /** When it's nearly there (performance.now() ms): NEAR of the way. */
  nearAt: number;
  /** How it flies (Tune → Title move), as set when it left. */
  tune: FlightTune;
  gone?: boolean;
};

let flight: Flight | null = null;
let nextId = 1;
let timer = 0;
const listeners = new Set<() => void>();
const set = (f: Flight | null) => {
  flight = f;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** With Tune → Title move's stagger, the pieces after the eighth leave with it. */
const STAGGERED = 8;
/** How long (ms) piece `j` waits before it leaves. */
const waits = (j: number, tune: FlightTune) => Math.min(j, STAGGERED) * tune.stagger;
/** How far along "nearly there" is. */
const NEAR = 0.97;
/** How long (s) the spring takes to come `share` of the way. */
const reach = (share: number, tune: FlightTune) => {
  let t = 0;
  while (spring(t, tune) < share && t < 4) t += 1 / 240;
  return t;
};
/** The hand-over (ms): the page's own title comes up under the copy, then the copy goes (handOver). */
const HANDOVER = 240;

/**
 * A flight's lead (its first paired piece: the rest keep their places by it), how long its springs run (s), and how long
 * (ms) piece `j` of `to` waits before it leaves: each of the title's a moment after the one before (Tune → Title move's
 * stagger); the artist (solo) as one, with the title (the user's, 2026-12-03: together, not after it), in its sequence:
 * as the title goes up, with its last word, so no word runs into it (it's under the title); as it goes down, with its
 * first, ahead of them all (the user saw them overlap going back to the wheel, 2026-12-03).
 */
function course(fl: Flight) {
  const first = fl.pairs.findIndex((i) => i !== null);
  const lead = first < 0 ? null : { s: fl.from[fl.pairs[first]!].rect, t: fl.to[first].rect };
  const solo = (j: number) => !!fl.to[j].solo || (fl.pairs[j] !== null && !!fl.from[fl.pairs[j]!].solo);
  const far = Math.max(1, ...fl.pairs.map((i, j) => (i === null || solo(j) ? 0 : Math.hypot(fl.to[j].rect.x - fl.from[i].rect.x, fl.to[j].rect.y - fl.from[i].rect.y))));
  const last = fl.to.filter((p) => !p.solo).length - 1;
  const artist = lead && lead.t.y > lead.s.y ? 0 : waits(last, fl.tune);
  return { lead, secs: springSettle(far, 0.25, fl.tune), delay: (j: number) => (solo(j) ? artist : waits(j, fl.tune)) };
}

/**
 * Where the flying title is (its words' top and bottom, px in the window: not the artist's) `ms` from now, as it flies
 * (its keyframes sample the same spring), for the landing wheel's other rows to keep clear of as they sweep out
 * (landing/sweep.ts). Null if no title is flying.
 */
export function titleTrack(): ((ms: number) => { top: number; bottom: number }) | null {
  const fl = flight;
  if (!fl || fl.gone || fl.kind === "turn") return null;
  const { lead, secs } = course(fl);
  if (!lead) return null;
  const words = fl.pairs.flatMap((i, j) => (i === null || fl.from[i].virtual || fl.to[j].virtual || fl.to[j].solo ? [] : [{ j, path: flightPath(fl.from[i].rect, fl.to[j].rect, lead, fl.tune) }]));
  const since = performance.now() - fl.at;
  return (ms) => {
    let [top, bottom] = [Infinity, -Infinity];
    for (const { j, path } of words) {
      const e = (since + ms - waits(j, fl.tune)) / 1000;
      const q = path(e <= 0 ? 0 : e >= secs ? 1 : spring(e, fl.tune));
      [top, bottom] = [Math.min(top, q.y), Math.max(bottom, q.y + q.h)];
    }
    return { top, bottom };
  };
}

/** The song page never handed its title over (gone back, or it failed): the copy fades away. */
function abandon(id: number) {
  if (flight?.id !== id) return;
  window.removeEventListener("popstate", back);
  set({ ...flight, gone: true });
  window.setTimeout(() => flight?.id === id && set(null), 250);
}
const back = () => flight && abandon(flight.id);

/** A piece of `text` laid out in the box `b`, in the type of the element `typed` (its text's own). */
function piece(text: string, b: DOMRect, typed: Element, whole: boolean): Piece {
  const cs = getComputedStyle(typed);
  const font = { family: cs.fontFamily, size: cs.fontSize, weight: cs.fontWeight, spacing: cs.letterSpacing };
  return { text, rect: { x: b.left, y: b.top, w: b.width, h: b.height }, font, shown: 1, ...(whole ? { solo: true as const } : {}) };
}

/**
 * `text` as laid out in `el`: each piece's box on screen and its type. By each piece's own span where the page sets it so
 * (TitleWords: exactly where it is, in Safari too; a whole line, by `el` itself if it's an inline element holding just
 * the line), else by DOM Ranges round its text.
 */
function measure(el: Element, text: string, whole = false): Piece[] | null {
  const tokens = whole ? [{ text, start: 0, end: text.length }] : titleTokens(text);
  const own = whole ? (el.textContent === text && !el.childElementCount && getComputedStyle(el).display === "inline" ? [el] : []) : [...el.querySelectorAll("[data-word]")];
  if (own.length === tokens.length && own.every((w, i) => w.textContent === tokens[i].text)) {
    return tokens.map((t, i) => {
      const typed = document.createTreeWalker(own[i], NodeFilter.SHOW_TEXT).nextNode()?.parentElement ?? own[i];
      return piece(t.text, own[i].getBoundingClientRect(), typed, whole);
    });
  }
  const nodes: { node: Text; start: number }[] = [];
  let full = "";
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    nodes.push({ node: n as Text, start: full.length });
    full += n.nodeValue ?? "";
  }
  const base = full.indexOf(text);
  if (base < 0) return null;
  // Where offset `i` of the whole text is: in the node it starts (`end`: ends) in.
  const at = (i: number, end: boolean) => {
    let n = nodes[0];
    for (const x of nodes) if (end ? x.start < i : x.start <= i) n = x;
    return [n.node, i - n.start] as const;
  };
  return tokens.map((t) => {
    const r = document.createRange();
    const [n0, o0] = at(base + t.start, false);
    r.setStart(n0, o0);
    r.setEnd(...at(base + t.end, true));
    return piece(t.text, r.getBoundingClientRect(), n0.parentElement!, whole);
  });
}

/** Each line's pieces, as laid out (null if a line's text isn't there). */
function measureLines(lines: Line[]): Piece[][] | null {
  const out: Piece[][] = [];
  for (const l of lines) {
    const m = measure(l.el, l.text, l.whole);
    if (!m?.length) return null;
    out.push(m);
  }
  return out;
}

/** `r`, a box placed relative to `a`, placed as far from `b` (in heights of each). */
const relative = (r: Rect, a: Rect, b: Rect): Rect => {
  const k = b.h / a.h;
  return { x: b.x + (r.x - a.x) * k, y: b.y + (r.y - a.y) * k, w: r.w * k, h: r.h * k };
};

/**
 * The flight's pieces from the lines it leaves (`from`) to those it goes to (`to`): each line's pieces paired with the
 * same line's there, by text (pairTokens). A piece with none is given a place where it would be beside the title (its
 * first paired piece, the lead) in the other page's type, unseen: the artist (the wheel shows none), which comes and
 * goes by itself (the layer). The pieces on the page gone to come first in `to`.
 */
function pieces(from: Piece[][], to: Piece[][]) {
  const f = from.flat();
  const t = to.flat();
  const pairs: (number | null)[] = t.map(() => null);
  for (let i = 0, fi = 0, ti = 0; i < Math.max(from.length, to.length); i++) {
    const [a, b] = [from[i] ?? [], to[i] ?? []];
    pairTokens(a, b).forEach((k, j) => k !== null && (pairs[ti + j] = fi + k));
    [fi, ti] = [fi + a.length, ti + b.length];
  }
  const first = pairs.findIndex((i) => i !== null);
  if (first >= 0) {
    const lead = { s: f[pairs[first]!].rect, t: t[first].rect };
    const paired = new Set(pairs);
    f.forEach((p, i) => {
      if (paired.has(i)) return;
      t.push({ ...p, rect: relative(p.rect, lead.s, lead.t), shown: 0, virtual: true });
      pairs.push(i);
    });
    t.forEach((p, j) => {
      if (pairs[j] !== null) return;
      f.push({ ...p, rect: relative(p.rect, lead.t, lead.s), shown: 0, virtual: true });
      pairs[j] = f.length - 1;
    });
  }
  return { from: f, to: t, pairs };
}

/** Where a title laid out in `el` and cut short with an ellipsis (the wheel's, when long) shows: how much of each piece. */
function clipped(el: HTMLElement, pieces: Piece[]) {
  const cs = getComputedStyle(el);
  if (cs.textOverflow !== "ellipsis" || el.scrollWidth <= el.clientWidth + 1) return;
  const g = document.createElement("canvas").getContext("2d")!;
  g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const clip = el.getBoundingClientRect().right - g.measureText("…").width;
  for (const p of pieces) p.shown = shownShare(p.rect, clip);
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** As set in Tune → Title move; on phones (their layout) half as bouncy and staggered. */
const flightTune = () => flightTuneFor(savedFlightTune(), matches(PHONE_LAYOUT_QUERY));

/**
 * A song's title leaves where it's shown (`from`: the wheel's centred row, opening the song `slug`; or the song page's
 * title and artist, `kind` "close", going back) at once, flying to where it goes (`to`: SongTitleProbe's title and
 * artist, or the wheel's row as worked out by flyBackToWheel), and rests there until that page hands its own over. Where
 * the wheel cuts a long title short with an ellipsis, it shows as far as the ellipsis: the rest comes in on the way
 * there, or goes on the way back. The artist, which the wheel doesn't show, comes as one with the title, straight up from
 * under it, fading in (or, going back, goes straight down with it, fading out: course). False if it can't fly (reduced
 * motion, or not found).
 */
export function startTitleFlight(slug: string, from: Line[], to: Line[], kind: Flight["kind"] = "open"): boolean {
  if (reducedMotion()) return false;
  const a = measureLines(from);
  const b = measureLines(to);
  if (!a || !b) return false;
  if (from[0].el instanceof HTMLElement) clipped(from[0].el, a[0]);
  if (to[0].el instanceof HTMLElement) clipped(to[0].el, b[0]);
  for (const l of from) if (l.el instanceof HTMLElement) l.el.style.visibility = "hidden";
  clearTimeout(timer);
  const id = nextId++;
  const tune = flightTune();
  const flown = pieces(a, b);
  const nearAt = performance.now() + reach(NEAR, tune) * 1000 + waits(flown.to.length - 1, tune);
  set({ id, slug, kind, ...flown, settled: false, at: performance.now(), nearAt, tune });
  // Given up on if the song page hasn't come by then (gone back, or it failed; a page the dev server compiles first can
  // take seconds: the built site's are fetched ahead).
  timer = window.setTimeout(() => abandon(id), 6000);
  window.addEventListener("popstate", back);
  return true;
}

/**
 * When the title flying to `slug`'s page (from the wheel, or song to song) comes to rest, performance.now() ms: its
 * last piece's wait and the spring's run (course). Null if none is flying there. The song page times Back and Share's
 * entrance to it (song-top.ts cornerEntrance).
 */
export function titleLandsAt(slug: string): number | null {
  const f = flight;
  if (!f || f.slug !== slug || f.gone || f.kind === "close") return null;
  const { secs, delay } = course(f);
  return (f.flownAt ?? f.at) + Math.max(0, ...f.to.map((_, j) => delay(j))) + secs * 1000;
}

/** Whether `slug`'s title is on its way from the wheel (`kind` "open": the song page then holds its own title back), or
 * back to it ("close": the landing page does). */
export const titleFlying = (slug: string, kind: Flight["kind"] = "open") => !!flight && flight.slug === slug && flight.kind === kind && !flight.handed && !flight.gone;

/** The song whose title is flying back to the wheel, if one is (the landing page holds its own back meanwhile). */
export const titleReturning = () => (flight && flight.kind === "close" && !flight.handed && !flight.gone ? flight.slug : null);

/**
 * Song to song (the user's, 2026-12-03): the song page's title (`lines`) goes word by word, on the title's spring and
 * stagger (Tune → Title move), and its artist as one with it, rising or dropping by Song turn's rise: `way` "out", the page left's, drifting
 * the way the songs turn (to the next song, `dir` 1: up) and fading as they go (its own hidden at once), over by
 * themselves; "in", the page arrived at's, coming from the other side (the next song's from below), fading in, and handed
 * over to the page as they come to rest (`done`: it shows its own then). False if they can't (reduced motion, or not
 * found).
 */
export function startTurnFlight(slug: string, lines: Line[], dir: 1 | -1, way: "in" | "out", done: () => void = () => {}): boolean {
  if (reducedMotion()) return false;
  const measured = measureLines(lines);
  if (!measured) return false;
  const page = measured.flat();
  const tune = flightTune();
  const dy = (way === "in" ? dir : -dir) * tune.turnRise * page[0].rect.h;
  const away = page.map((p): Piece => ({ ...p, rect: { ...p.rect, y: p.rect.y + dy }, shown: 0, virtual: true }));
  if (way === "out") for (const l of lines) if (l.el instanceof HTMLElement) l.el.style.visibility = "hidden";
  clearTimeout(timer);
  const [from, to] = way === "in" ? [away, page] : [page, away];
  const handed = way === "in" ? { done, at: page.map((p) => p.rect), els: lines.map((l) => l.el) } : undefined;
  set({ id: nextId++, slug, kind: "turn", from, to, pairs: to.map((_, j) => j), settled: false, at: performance.now(), nearAt: 0, tune, handed, ...(way === "out" ? { ends: true as const } : {}) });
  return true;
}

/**
 * Leaving the song page (`slug`) for the wheel: its title and artist (`lines`: the title first) fly back to the wheel's
 * centred row, where the wheel will show the title (`title`): in the middle of the window, in the wheel's type, as big as
 * the wheel sets it (`widthAt100`: its width at 100 px; `size`, `maxText`: the wheel's title size and widest title,
 * landing/wheel.ts rowFit), cut short with an ellipsis if it's too long even so; the artist going along and fading. False
 * if it can't fly.
 */
export function flyBackToWheel(slug: string, lines: Line[], title: string, widthAt100: number, size: number, maxText: number): boolean {
  const fit = rowFit(widthAt100, size, maxText);
  // Set as the wheel sets its rows (SongWheel.tsx), unseen.
  const row = document.createElement("div");
  row.className = "font-serif whitespace-nowrap leading-none";
  Object.assign(row.style, { position: "fixed", left: "50%", top: "50%", translate: "-50% -50%", visibility: "hidden", pointerEvents: "none", fontSize: `${fit.size}px` });
  if (fit.clip) Object.assign(row.style, { maxWidth: `${maxText}px`, overflow: "hidden", textOverflow: "ellipsis", paddingBlock: "0.25em" });
  appendTitleWords(row, title, true);
  document.body.append(row);
  const flies = startTitleFlight(slug, lines, [{ el: row, text: title }], "close");
  row.remove();
  return flies;
}

/** The copy has come to rest and the page has handed its title over: a last glide if it's a little elsewhere, then the
 * hand-over. */
function finish(f: Flight) {
  if (!f.settled || !f.handed || flight?.id !== f.id) return;
  const off = f.handed.at.map((r, j) => ({ dx: r.x - f.to[j].rect.x, dy: r.y - f.to[j].rect.y, k: r.h / f.to[j].rect.h }));
  if (!f.els || off.every((o) => Math.hypot(o.dx, o.dy) < 1 && Math.abs(o.k - 1) < 0.01)) return handOver(f);
  const secs = springSettle(Math.max(...off.map((o) => Math.hypot(o.dx, o.dy))), 0.25, f.tune);
  // (The copy's pieces on the page come first: the rest are gone by now.)
  const glides = f.els.slice(0, off.length).map((el, j) => {
    const o = off[j];
    return el.animate(
      springFrames(secs, f.tune, (p) => ({ transform: `translate(${o.dx * p}px, ${o.dy * p}px) scale(${1 + (o.k - 1) * p})` })),
      { duration: held(secs), easing: "linear", fill: "forwards" },
    );
  });
  void Promise.all(glides.map((g) => g.ready)).then(() => window.setTimeout(() => handOver(f), secs * 1000), () => {});
}

/**
 * The page's own title (handed over) comes up under the copy, then the copy goes, and it's over (HANDOVER): the copy's
 * animations still running, held where it rests (springFrames), so it's drawn as it was while moving till it's gone.
 * Swapped in one frame (as it was), the type changed just as the title stopped, a little heavier and set a hair
 * differently (the user's, 2026-12-03): browsers draw a layer that's moving and growing as a picture of its text, not
 * the text itself, and draw it again as text once it stops; the wheel's row is a layer of its own besides (on its drum),
 * with its ellipsis.
 */
function handOver(f: Flight) {
  if (flight?.id !== f.id || !f.handed) return;
  window.removeEventListener("popstate", back);
  const { done, els } = f.handed;
  done();
  // From unseen to as the page shows them (the page hides them with visibility, so that's their own opacity).
  for (const el of els) el.animate([{ opacity: 0, offset: 0 }], { duration: HANDOVER * 0.6, easing: "ease-in-out" });
  const over = () => void (flight?.id === f.id && set(null));
  // (Its wait in the keyframes, not a delay: springFrames.)
  const out = f.host?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.4, easing: "ease-in-out" }, { opacity: 0 }], { duration: HANDOVER, fill: "forwards" });
  if (out) void out.finished.then(over, over);
  else over();
}

/**
 * The page gone to has laid out its own (`lines`, hidden: the song page's title and artist, or the wheel's row): the copy
 * lands on it; `near` is called as it's nearly there (at once if it is), and `done` as it lands (the page shows its own
 * then). False if there's no flight for `slug` (the page shows its own at once).
 */
export function landTitleFlight(slug: string, lines: Line[], near: () => void, done: () => void): boolean {
  const f = flight;
  if (!f || f.slug !== slug || f.handed || f.gone || f.kind === "turn") return false;
  const at = measureLines(lines)?.flat();
  if (!at || at.length !== f.to.filter((p) => !p.virtual).length) {
    abandon(f.id);
    return false;
  }
  clearTimeout(timer);
  f.handed = { done, at: at.map((p) => p.rect), els: lines.map((l) => l.el) };
  window.setTimeout(near, Math.max(0, f.nearAt - performance.now()));
  finish(f);
  return true;
}

// With room round its text for ink past its box (pieceBox: Safari cut the J's tail and the f's hook off), the text where
// it was, scaled about its corner; as far as it showed on the wheel (a long title's ellipsis cut it short).
const px = (r: Rect, f: Font, shown: number): React.CSSProperties => ({
  position: "absolute",
  ...pieceBox(r, shown),
  fontFamily: f.family,
  fontSize: f.size,
  fontWeight: f.weight,
  letterSpacing: f.spacing,
  // A line exactly the text's own height: the glyphs sit where they sat in the page.
  lineHeight: `${r.h}px`,
  whiteSpace: "pre",
});

/** 0 below `a`, 1 above `b`, smoothly between. */
const smooth = (a: number, b: number, v: number) => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** The layer the title flies on, over every page. */
export function TitleFlightLayer() {
  const f = useSyncExternalStore(subscribe, () => flight, () => null);
  const root = useRef<HTMLDivElement>(null);
  const id = f?.id;
  useLayoutEffect(() => {
    const host = root.current;
    const fl = flight;
    if (!host || !fl || fl.id !== id) return;
    const { lead, secs, delay } = course(fl);
    const { tune } = fl;
    // Piece `j` of `to` (or one only on the wheel, 0) on its way, its look at each moment from the flight's progress (the
    // spring): each after the first a moment after the one before (Tune → Title move's stagger), the artist in their
    // sequence (course), held where it starts till then; and where it ends till it's handed over (springFrames).
    const fly = (el: HTMLElement, frame: (p: number) => Keyframe, j = 0) =>
      el.animate(springFrames(secs, tune, frame, delay(j)), { duration: held(secs, delay(j)), easing: "linear", fill: "both" });
    const anims: Animation[] = [];
    const els: HTMLElement[] = [];
    const flownFrom = new Set<number>();
    fl.to.forEach((t, j) => {
      const b = host.querySelector<HTMLElement>(`[data-to="${j}"]`)!;
      els.push(b);
      const i = fl.pairs[j];
      if (i === null || !lead) {
        // Only on the page: it comes in where it is as the title arrives.
        anims.push(fly(b, (p) => ({ opacity: smooth(0.45, 0.95, p) }), j));
        return;
      }
      flownFrom.add(i);
      const a = host.querySelector<HTMLElement>(`[data-from="${i}"]`)!;
      const s = fl.from[i];
      if ((t.solo && s.virtual && fl.kind === "open") || (s.solo && t.virtual && fl.kind === "close")) {
        // The artist, which the wheel doesn't show: straight up or down with the title, as far as the foot of its first
        // word goes (so the title, growing or shrinking on the way, keeps clear of it), fading in as it comes up from
        // under it, or out as it goes down.
        const path = flightPath(lead.s, lead.t, lead, tune);
        const rest = fl.kind === "open" ? lead.t : lead.s;
        const foot = (p: number) => {
          const q = path(p);
          return q.y + q.h - (rest.y + rest.h);
        };
        if (fl.kind === "open") anims.push(fly(b, (p) => ({ transform: `translate(0px, ${foot(p)}px)`, opacity: smooth(0, 0.6, p) }), j));
        else anims.push(fly(a, (p) => ({ transform: `translate(0px, ${foot(p)}px)`, opacity: 1 - smooth(0.1, 0.45, p) }), j));
        return;
      }
      const path = flightPath(s.rect, t.rect, lead, tune);
      // Both copies along the piece's path, each scaled from its own box; the page's type comes up over the wheel's
      // early (one that was behind the ellipsis a little later), then the wheel's goes: never both half-there.
      const move = (box: Rect, p: number) => {
        const q = path(p);
        return `translate(${q.x - box.x}px, ${q.y - box.y}px) scale(${q.h / box.h})`;
      };
      // A piece the wheel's ellipsis hides where it arrives goes on the way (its new type never comes up).
      const comes = t.shown > 0 ? (s.shown > 0 ? (p: number) => smooth(0.02, 0.32, p) : (p: number) => smooth(0.15, 0.6, p)) : () => 0;
      const goes = s.shown > 0 ? (t.shown > 0 ? (p: number) => 1 - smooth(0.3, 0.55, p) : (p: number) => 1 - smooth(0.1, 0.5, p)) : () => 0;
      anims.push(fly(a, (p) => ({ transform: move(s.rect, p), opacity: goes(p) }), j));
      anims.push(fly(b, (p) => ({ transform: move(t.rect, p), opacity: comes(p) }), j));
    });
    // Only on the wheel: it goes where it is.
    fl.from.forEach((_, i) => {
      if (flownFrom.has(i)) return;
      const a = host.querySelector<HTMLElement>(`[data-from="${i}"]`)!;
      anims.push(fly(a, (p) => ({ opacity: 1 - smooth(0, 0.35, p) })));
    });
    fl.els = els;
    fl.host = host;
    // At rest once the last piece's spring has run.
    let live = true;
    let rests = 0;
    void Promise.all(anims.map((x) => x.ready)).then(
      () => {
        if (!live) return;
        fl.flownAt = performance.now();
        rests = window.setTimeout(
          () => {
            fl.settled = true;
            // A song turn's words leaving are gone by now: over.
            if (fl.ends) return void (flight?.id === fl.id && set(null));
            finish(fl);
          },
          secs * 1000 + Math.max(...fl.to.map((_, j) => delay(j))),
        );
      },
      () => {},
    );
    return () => {
      live = false;
      clearTimeout(rests);
      for (const x of anims) x.cancel();
    };
  }, [id]);
  if (!f) return null;
  return (
    // A layer of its own for each flight (the hand-over fades it out).
    <div key={f.id} ref={root} aria-hidden className={`pointer-events-none fixed inset-0 z-[60] text-white transition-opacity duration-200 ${f.gone ? "opacity-0" : ""}`}>
      {f.from.map((p, i) => (
        <span
          key={`a${i}`}
          data-from={i}
          style={{ ...px(p.rect, p.font, p.shown), opacity: p.shown > 0 ? 1 : 0 }}
        >
          {p.text}
        </span>
      ))}
      {f.to.map((p, j) => (
        <span key={`b${j}`} data-to={j} style={{ ...px(p.rect, p.font, p.shown), opacity: 0 }}>
          {p.text}
        </span>
      ))}
    </div>
  );
}
