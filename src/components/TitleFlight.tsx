"use client";

import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { rowFit } from "./landing/wheel";
import { matches, PHONE_LAYOUT_QUERY } from "./env";
import { flightPath, flightTuneFor, pairTokens, shownShare, spring, springSettle, titleTokens, type FlightTune, type Rect } from "./title-flight";
import { savedFlightTune } from "./useTitleFlightTune";
import { cjkRuns } from "./typeface";

/**
 * The song title's flight from the landing wheel to the song page (title-flight.ts; Tune → Title move). The two
 * pages are two routes, so the title flies on a layer of the site's own (TitleFlightLayer, in the root layout), as the
 * cover moves on the backdrop stage. The landing page knows where it's going the moment a song is opened: it keeps the
 * song page's title laid out unseen (SongTitle.tsx SongTitleProbe), so the title leaves the wheel at once
 * (startTitleFlight), on a soft spring, as one, each piece (a word, or a Chinese character) keeping its place in it or
 * bowing onto its new line. The song page, once it has laid its own title out, hides it and hands it over
 * (landTitleFlight), hearing when the title is nearly there (for its artist line) and getting it back as the copy
 * settles on it (should it be a little elsewhere, the copy glides the rest of the way first). Leaving the song page
 * for the wheel, it flies back the same way (flyBackToWheel): to where the wheel will show it, which the song page
 * works out itself, the landing page holding its own title back until it's handed over (titleFlying, "close"). Each
 * piece is drawn twice, in the type it leaves and the type it arrives in, flying together and crossing over early, so
 * it grows (or shrinks) crisp into its new type and lands on it exactly. It runs in the browser's compositor: the next
 * page loading meanwhile can't make it stutter.
 */

type Font = { family: string; size: string; weight: string; spacing: string };
type Piece = { text: string; rect: Rect; font: Font; shown: number };
type Flight = {
  id: number;
  slug: string;
  /** To the song page (opening it from the wheel), or back to the wheel. */
  kind: "open" | "close";
  from: Piece[];
  to: Piece[];
  pairs: (number | null)[];
  /** Its animations have run their course (the copy rests on where the title goes). */
  settled: boolean;
  /** The page's own title, handed over: shown again as the copy lands (`done`); `at`, where it really is. */
  handed?: { done: () => void; at: Rect[] };
  /** The copy's page-type pieces, for the last glide. */
  els?: HTMLElement[];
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

/** Keyframes per second, the spring sampled into them. */
const FPS = 60;
/** With Tune → Title move's stagger, the pieces after the eighth leave with it. */
const STAGGERED = 8;
/** How long (ms) piece `j` waits before it leaves. */
const waits = (j: number, tune: FlightTune) => Math.min(j, STAGGERED) * tune.stagger;
/** How far along "nearly there" is. */
const NEAR = 0.97;

/** The song page never handed its title over (gone back, or it failed): the copy fades away. */
function abandon(id: number) {
  if (flight?.id !== id) return;
  window.removeEventListener("popstate", back);
  set({ ...flight, gone: true });
  window.setTimeout(() => flight?.id === id && set(null), 250);
}
const back = () => flight && abandon(flight.id);

/** `text` as laid out in `el`: each piece's box on screen and its type (from its text nodes, by DOM Ranges). */
function measure(el: Element, text: string): Piece[] | null {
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
  return titleTokens(text).map((t) => {
    const r = document.createRange();
    const [n0, o0] = at(base + t.start, false);
    r.setStart(n0, o0);
    r.setEnd(...at(base + t.end, true));
    const b = r.getBoundingClientRect();
    const cs = getComputedStyle(n0.parentElement!);
    return { text: t.text, rect: { x: b.left, y: b.top, w: b.width, h: b.height }, font: { family: cs.fontFamily, size: cs.fontSize, weight: cs.fontWeight, spacing: cs.letterSpacing }, shown: 1 };
  });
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

/**
 * A song's title (`title`) leaves where it's shown (`row`: the wheel's centred row, opening the song `slug`; or the song
 * page's title, `kind` "close", going back) at once, flying to where it goes (`to`: SongTitleProbe's h1, or the wheel's
 * row as worked out by flyBackToWheel), and rests there until that page hands its own over. Where the wheel cuts a long
 * title short with an ellipsis, it shows as far as the ellipsis: the rest comes in on the way there, or goes on the way
 * back. False if it can't fly (reduced motion, or not found).
 */
export function startTitleFlight(slug: string, row: HTMLElement, title: string, to: HTMLElement, kind: Flight["kind"] = "open"): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const from = measure(row, title);
  const there = measure(to, title);
  if (!from?.length || !there?.length) return false;
  clipped(row, from);
  clipped(to, there);
  row.style.visibility = "hidden";
  clearTimeout(timer);
  const id = nextId++;
  // As set in Tune → Title move; on phones (their layout) half as bouncy and staggered.
  const tune = flightTuneFor(savedFlightTune(), matches(PHONE_LAYOUT_QUERY));
  let near = 0;
  while (spring(near, tune) < NEAR && near < 4) near += 1 / 240;
  const nearAt = performance.now() + near * 1000 + waits(there.length - 1, tune);
  set({ id, slug, kind, from, to: there, pairs: pairTokens(from, there), settled: false, nearAt, tune });
  // Given up on if the song page hasn't come by then (gone back, or it failed; a page the dev server compiles first can
  // take seconds: the built site's are fetched ahead).
  timer = window.setTimeout(() => abandon(id), 6000);
  window.addEventListener("popstate", back);
  return true;
}

/** Whether `slug`'s title is on its way from the wheel (`kind` "open": the song page then holds its own title back), or
 * back to it ("close": the landing page does). */
export const titleFlying = (slug: string, kind: Flight["kind"] = "open") => !!flight && flight.slug === slug && flight.kind === kind && !flight.handed && !flight.gone;

/** The song whose title is flying back to the wheel, if one is (the landing page holds its own back meanwhile). */
export const titleReturning = () => (flight && flight.kind === "close" && !flight.handed && !flight.gone ? flight.slug : null);

/**
 * Leaving the song page (`slug`) for the wheel: its title (`title`, laid out in `h1`) flies back to the wheel's centred
 * row, where the wheel will show it: in the middle of the window, in the wheel's type, as big as the wheel sets it
 * (`widthAt100`: its width at 100 px; `size`, `maxText`: the wheel's title size and widest title, landing/wheel.ts
 * rowFit), cut short with an ellipsis if it's too long even so. False if it can't fly.
 */
export function flyBackToWheel(slug: string, h1: HTMLElement, title: string, widthAt100: number, size: number, maxText: number): boolean {
  const fit = rowFit(widthAt100, size, maxText);
  // Set as the wheel sets its rows (SongWheel.tsx), unseen.
  const row = document.createElement("div");
  row.className = "font-serif whitespace-nowrap leading-none";
  Object.assign(row.style, { position: "fixed", left: "50%", top: "50%", translate: "-50% -50%", visibility: "hidden", pointerEvents: "none", fontSize: `${fit.size}px` });
  if (fit.clip) Object.assign(row.style, { maxWidth: `${maxText}px`, overflow: "hidden", textOverflow: "ellipsis", paddingBlock: "0.25em" });
  for (const r of cjkRuns(title)) {
    if (!r.cjk) row.append(r.text);
    else row.append(Object.assign(document.createElement("span"), { className: "font-medium", textContent: r.text }));
  }
  document.body.append(row);
  const flies = startTitleFlight(slug, h1, title, row, "close");
  row.remove();
  return flies;
}

/** The copy has settled and the page has handed its title over: a last glide if it's a little elsewhere, then over. */
function finish(f: Flight) {
  if (!f.settled || !f.handed || flight?.id !== f.id) return;
  const { done, at } = f.handed;
  const end = () => {
    if (flight?.id !== f.id) return;
    window.removeEventListener("popstate", back);
    done();
    set(null);
  };
  const off = at.map((r, j) => ({ dx: r.x - f.to[j].rect.x, dy: r.y - f.to[j].rect.y, k: r.h / f.to[j].rect.h }));
  if (!f.els || off.every((o) => Math.hypot(o.dx, o.dy) < 1 && Math.abs(o.k - 1) < 0.01)) return end();
  const secs = springSettle(Math.max(...off.map((o) => Math.hypot(o.dx, o.dy))), 0.25, f.tune);
  const count = Math.ceil(secs * FPS);
  const frames = (o: (typeof off)[number]) =>
    Array.from({ length: count + 1 }, (_, n) => {
      const p = spring((n / count) * secs, f.tune);
      return { transform: `translate(${o.dx * p}px, ${o.dy * p}px) scale(${1 + (o.k - 1) * p})` };
    });
  const glides = f.els.map((el, j) => el.animate(frames(off[j]), { duration: secs * 1000, easing: "linear", fill: "forwards" }));
  void Promise.all(glides.map((g) => g.finished)).then(end, () => {});
}

/**
 * The song page has laid out its title (`title` in `el`, hidden): the copy lands on it; `near` is called as it's nearly
 * there (at once if it is), and `done` as it lands (the page shows its own then). False if there's no flight for `slug`
 * (the page shows its title at once).
 */
export function landTitleFlight(slug: string, el: Element, title: string, near: () => void, done: () => void): boolean {
  const f = flight;
  if (!f || f.slug !== slug || f.handed || f.gone) return false;
  const at = measure(el, title);
  if (!at || at.length !== f.to.length) {
    abandon(f.id);
    return false;
  }
  clearTimeout(timer);
  f.handed = { done, at: at.map((p) => p.rect) };
  window.setTimeout(near, Math.max(0, f.nearAt - performance.now()));
  finish(f);
  return true;
}

const px = (r: Rect, f: Font): React.CSSProperties => ({
  position: "absolute",
  left: r.x,
  top: r.y,
  fontFamily: f.family,
  fontSize: f.size,
  fontWeight: f.weight,
  letterSpacing: f.spacing,
  // A line exactly the text's own height: the glyphs sit where they sat in the page.
  lineHeight: `${r.h}px`,
  whiteSpace: "pre",
  transformOrigin: "0 0",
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
    const first = fl.pairs.findIndex((i) => i !== null);
    const lead = first < 0 ? null : { s: fl.from[fl.pairs[first]!].rect, t: fl.to[first].rect };
    const far = Math.max(1, ...fl.pairs.map((i, j) => (i === null ? 0 : Math.hypot(fl.to[j].rect.x - fl.from[i].rect.x, fl.to[j].rect.y - fl.from[i].rect.y))));
    const { tune } = fl;
    const secs = springSettle(far, 0.25, tune);
    const count = Math.ceil(secs * FPS);
    const at = (n: number) => (n / count) * secs; // seconds into the flight at keyframe n
    // Each piece after the first a moment after the one before (Tune → Title move's stagger), held where it starts till then.
    const timing = (j = 0) => ({ duration: secs * 1000, delay: waits(j, tune), easing: "linear", fill: "both" as const });
    // Keyframes for a piece, from the flight's progress (the spring) at each.
    const frames = (frame: (p: number) => Keyframe) => Array.from({ length: count + 1 }, (_, n) => ({ ...frame(spring(at(n), tune)), offset: n / count }));
    const anims: Animation[] = [];
    const els: HTMLElement[] = [];
    const flownFrom = new Set<number>();
    fl.to.forEach((t, j) => {
      const b = host.querySelector<HTMLElement>(`[data-to="${j}"]`)!;
      els.push(b);
      const i = fl.pairs[j];
      if (i === null || !lead) {
        // Only on the page: it comes in where it is as the title arrives.
        anims.push(b.animate(frames((p) => ({ opacity: smooth(0.45, 0.95, p) })), timing(j)));
        return;
      }
      flownFrom.add(i);
      const a = host.querySelector<HTMLElement>(`[data-from="${i}"]`)!;
      const s = fl.from[i];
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
      anims.push(a.animate(frames((p) => ({ transform: move(s.rect, p), opacity: goes(p) })), timing(j)));
      anims.push(b.animate(frames((p) => ({ transform: move(t.rect, p), opacity: comes(p) })), timing(j)));
    });
    // Only on the wheel: it goes where it is.
    fl.from.forEach((_, i) => {
      if (flownFrom.has(i)) return;
      const a = host.querySelector<HTMLElement>(`[data-from="${i}"]`)!;
      anims.push(a.animate(frames((p) => ({ opacity: 1 - smooth(0, 0.35, p) })), timing()));
    });
    fl.els = els;
    let live = true;
    void Promise.all(anims.map((x) => x.finished)).then(
      () => {
        if (!live) return;
        fl.settled = true;
        finish(fl);
      },
      () => {},
    );
    return () => {
      live = false;
      for (const x of anims) x.cancel();
    };
  }, [id]);
  if (!f) return null;
  return (
    <div ref={root} aria-hidden className={`pointer-events-none fixed inset-0 z-[60] text-white transition-opacity duration-200 ${f.gone ? "opacity-0" : ""}`}>
      {f.from.map((p, i) => (
        <span
          key={`a${i}`}
          data-from={i}
          // As far as it showed on the wheel (a long title's ellipsis cut it short).
          style={{ ...px(p.rect, p.font), opacity: p.shown > 0 ? 1 : 0, clipPath: p.shown < 1 ? `inset(0 ${(1 - p.shown) * 100}% 0 0)` : undefined }}
        >
          {p.text}
        </span>
      ))}
      {f.to.map((p, j) => (
        <span key={`b${j}`} data-to={j} style={{ ...px(p.rect, p.font), opacity: 0, clipPath: p.shown < 1 ? `inset(0 ${(1 - p.shown) * 100}% 0 0)` : undefined }}>
          {p.text}
        </span>
      ))}
    </div>
  );
}
