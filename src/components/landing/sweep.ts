/**
 * The landing wheel's other rows leaving the window as a song opens, its title flying to the song page (Tune → Title
 * move), and coming back as it closes (SongWheel's sweep): those above the centred title up, those below down, from the
 * inside out (the user's, 2026-12-03: the nearest first, the next a moment after), each speeding up out of the window,
 * as they are (not fading: the user's, 2026-12-03). The rows the title flies through (those above it) keep pace with it rather than it running
 * over them (the user saw it cross them, 2026-12-03): it pushes them ahead of it, each never closer than half its gap
 * (SQUEEZE) to the title or to the row nearer it, pushing the next one out in turn, and a row pushed keeps going at
 * least as fast, speeding on out, so they don't pile up where the title stops. As the title leaves at once, at speed,
 * and those rows are close, they go nearly together, the nearest a frame or so first; those below, out of its way, go
 * one by one. Coming back, they slide in from beyond the window's edges and slow into place, each further one taking
 * longer, the furthest couple settling slowly (the user's, 2026-12-03), the nearest
 * first, the rest settling after. In a new order (the sort menu's) they come in the same way but only from a little way
 * out, fading in as they come (the user's, 2026-12-03: from beyond the edges was too far). Pure, so it's tested in Node.
 */

/** A row beside the centred one, where it is (its box's top and bottom, px in the window): above it (-1) or below. */
export type SweepRow = { top: number; bottom: number; side: -1 | 1 };
/** Where the flying title is (its top and bottom, px in the window) `ms` after the sweep starts. */
export type TitleTrack = (ms: number) => { top: number; bottom: number };
/** Tune → Title move: each row's time (ms), how long after the row nearer the centre it goes (ms), and, coming back,
 * the furthest row's time (ms: the rest between it and the nearest's, the furthest ones taking the longest). */
export type SweepTune = { sweepTime: number; sweepPeel: number; sweepBack: number };

/** Frames per second. */
export const SWEEP_FPS = 60;
/** How close a row comes to the title or to the row nearer it, at the closest: this share of the gap between them. */
export const SQUEEZE = 0.5;
/** How far beyond the window's edge a row goes (px). */
const MARGIN = 8;

/** CSS's cubic-bezier(x1, y1, x2, y2) easing. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let [lo, hi] = [0, 1];
    for (let n = 0; n < 40; n++) {
      const t = (lo + hi) / 2;
      if (at(x1, x2, t) < x) lo = t;
      else hi = t;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}

/** Slowing into place (coming back; going, a row speeds up evenly). */
const slowing = cubicBezier(0.25, 1, 0.5, 1);

/**
 * The sweep (`way` "out", opening a song; "in", back from one) of `rows` in a window `height` tall, as set (`tune`), the
 * rows keeping pace with the title flying (`title`, opening; ignored coming back, by when it's there): how long it
 * lasts (`ms`), each row's offset (px, + down) at each frame, SWEEP_FPS a second from 0 to `ms` (`at`, in `rows`' order),
 * how far each goes to be out of the window (`travel`), and how much of it is seen at each frame (`shown`, 0 to 1).
 * Coming in from `reach` px out (a new order), rather than from beyond the window's edges: each the same way out,
 * unseen at first and seen more as it comes in (as far in as it's come); otherwise seen throughout.
 */
export function sweepFrames(rows: SweepRow[], way: "out" | "in", height: number, tune: SweepTune, title: TitleTrack | null, reach?: number) {
  if (!rows.length) return { ms: 0, at: [] as number[][], travel: [] as number[], shown: [] as number[][] };
  const fades = way === "in" && reach !== undefined;
  // Each side's, the nearest the centre first.
  const sides = ([-1, 1] as const).map((side) =>
    rows
      .map((r, i) => ({ r, i }))
      .filter((x) => x.r.side === side)
      .sort((a, b) => (side < 0 ? b.r.bottom - a.r.bottom : a.r.top - b.r.top)),
  );
  const travel = rows.map((r) => (fades ? reach : r.side < 0 ? r.bottom + MARGIN : height - r.top + MARGIN));
  // When each sets off by itself: the nearest at once, each further one a moment after; going, each in the same time, so
  // they're gone in turn; coming back, each further one taking longer, the furthest most of all (as the square of how
  // far out it is), so they settle in turn and the last ones slowly.
  const start = rows.map(() => 0);
  const takes = rows.map(() => tune.sweepTime);
  const furthest = Math.max(1, ...sides.map((s) => s.length - 1));
  for (const s of sides)
    s.forEach((x, k) => {
      start[x.i] = k * tune.sweepPeel;
      if (way === "in") takes[x.i] = tune.sweepTime + (tune.sweepBack - tune.sweepTime) * (k / furthest) ** 2;
    });
  const time = tune.sweepTime;
  const longest = Math.max(...rows.map((_, i) => start[i] + takes[i]));
  const at = rows.map(() => [] as number[]);
  if (way === "in") {
    const shown = rows.map(() => [] as number[]);
    // Coming back: each slides in from beyond the edge and slows into place, a row never past the one nearer the centre.
    const count = Math.max(1, Math.ceil((longest * SWEEP_FPS) / 1000));
    for (let f = 0; f <= count; f++) {
      const t = (f / count) * longest;
      for (const s of sides) {
        let edge: number | null = null;
        for (const { r, i } of s) {
          const k = Math.min(1, Math.max(0, (t - start[i]) / takes[i]));
          let o = r.side * travel[i] * (1 - slowing(k));
          if (edge !== null) o = r.side < 0 ? Math.min(o, edge - r.bottom) : Math.max(o, edge - r.top);
          at[i].push(o + 0); // (not -0)
          shown[i].push(fades ? slowing(k) : 1);
          edge = r.side < 0 ? r.top + o : r.bottom + o;
        }
      }
    }
    return { ms: longest, at, travel, shown };
  }
  // Going: how far out (`x`, px from where it was) and how fast (`v`, px/ms) each row is, frame by frame.
  const t0 = title?.(0);
  // The closest each comes to what's nearer the centre than it (the row, or the title): SQUEEZE of the gap there now.
  const closest = rows.map(() => 0);
  for (const s of sides)
    s.forEach(({ r, i }, k) => {
      const inner = k ? s[k - 1].r : t0;
      if (!inner) return;
      const gap = r.side < 0 ? inner.top - r.bottom : r.top - inner.bottom;
      closest[i] = gap > 0 ? gap * SQUEEZE : gap;
    });
  // The title's edges as it flies: its top (for the rows above), its bottom (below).
  const edges = (t: number): [number, number] | null => {
    if (!title) return null;
    const now = title(t);
    return [now.top, now.bottom];
  };
  // By itself, a row speeds up evenly from rest, out of the window in its time.
  const accel = travel.map((d) => (2 * d) / time ** 2);
  const x = rows.map(() => 0);
  const v = rows.map(() => 0);
  const dt = 1000 / SWEEP_FPS;
  const last = Math.ceil(longest / dt);
  let before = edges(0);
  let count = last;
  for (let f = 0; f <= last; f++) {
    const t = f * dt;
    const now = edges(t);
    sides.forEach((s, si) => {
      // What's nearer the centre: where its edge is and how fast it's going out.
      let pusher = now && before ? { at: now[si], v: Math.max(0, f ? ((now[si] - before[si]) * (si ? 1 : -1)) / dt : 0) } : null;
      for (const { r, i } of s) {
        if (f) {
          // Going on as it was till its time to set off by itself, then speeding up.
          const coast = Math.min(dt, Math.max(0, start[i] - (t - dt)));
          const h = dt - coast;
          x[i] += v[i] * dt + 0.5 * accel[i] * h * h;
          v[i] += accel[i] * h;
        }
        if (pusher) {
          const need = r.side < 0 ? r.bottom - (pusher.at - closest[i]) : pusher.at + closest[i] - r.top;
          if (need > x[i]) [x[i], v[i]] = [need, Math.max(v[i], pusher.v)];
        }
        at[i].push(r.side * x[i] + 0); // (not -0)
        pusher = { at: r.side < 0 ? r.top - x[i] : r.bottom + x[i], v: v[i] };
      }
    });
    before = now;
    if (rows.every((_, i) => x[i] >= travel[i])) {
      count = f;
      break;
    }
  }
  return { ms: count * dt, at, travel, shown: at.map((f) => f.map(() => 1)) };
}

/**
 * A row's keyframes for an animation `delay` + `ms` long: held at its first offset (`at`'s, px) and how much of it is
 * seen (`shown`'s, 0 to 1; all of it if not given) for `delay` ms, then its frames evenly over `ms`. The wait is in the
 * keyframes, not the animation's delay: Safari starts a delayed animation only once the page's own thread sees the delay
 * is up, late with the page busy (title-flight.ts springFrames).
 */
export function sweepKeyframes(at: number[], ms: number, delay: number, shown?: number[]) {
  const total = delay + ms;
  const frames = at.map((o, f) => ({ o, s: shown?.[f] ?? 1, offset: (delay + (f / (at.length - 1)) * ms) / total }));
  return delay > 0 ? [{ ...frames[0], offset: 0 }, ...frames] : frames;
}

/**
 * A row's sweep (sweepKeyframes) as two animations' keyframes: `move`, its translate (the compositor runs it), and
 * `seen`: the page's fade set aside while it sweeps (--sweep-page) and how much of it is seen (--sweep-o), variables its
 * opacity is worked out from (SongWheel; globals.css). Never its opacity itself: written into the keyframes, the grey it
 * set off with stayed till the sweep was over, seconds after the wheel had turned it to the centre (2026-12-04).
 */
export function sweepAnimation(at: number[], ms: number, delay: number, shown?: number[]) {
  const frames = sweepKeyframes(at, ms, delay, shown);
  return {
    move: frames.map(({ o, offset }) => ({ translate: `0 ${o}px`, offset })),
    seen: frames.map(({ s, offset }) => ({ "--sweep-page": 1, "--sweep-o": s, offset })),
  };
}
