"use client";

import { usePathname } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Box } from "../cards/morph";
import { coverAt } from "../cover";
import { wideNow } from "../env";
import { landingFogDefaults } from "../landing/settings";
import { coverFrame, edgeBleed, freeWhenGone, useArtwork, zoomAt, type Layout, type Song } from "./art";
import { LANDING_SOFT, landingLayout, landingSides, readCoverMiddle, readCoverSwap } from "./cover-swap-trial";
import { VARIANTS } from "./Backdrop";
import { defaults, PARAMS } from "./params";
import { brighter, paintSurround, paintTint, pictureTintColours, surroundSides, tintCanvas, tintGeometry, TINT_STEP } from "./side-tint";
import { driftPath, EMPTY_STAGE, edgeStops, enterHow, isShown, kindOf, moverLight, needsMove, paneClock, READY_TIMEOUT_MS, sceneOrigin, screenCover, stageReducer, startThickness, TIMING, turnedBackLight, visibleBox, type Edge, type Kind, type Mode, type Pane, type Scene, type StageAction } from "./stage-model";
import { Fog, padSquare, type FogHandle } from "./variants";

/**
 * The backdrop behind every page (stage-model.ts has the rules): in the root layout, so it stays as pages come and go.
 * Pages say what to show (useStageScene); each scene key gets a pane of its own, built unseen under the one on screen
 * and faded in once it has drawn, so the window never goes dark between pages.
 */

export type StageActions = {
  /**
   * Shows a scene: the same key keeps its pane (with these props), a new key builds a new pane to take over. `drift`: a
   * turn to another song (px; positive for the next song: the new pane rises into place as the old one rises away,
   * negative for the previous: both move down; stage-model.ts driftPath).
   */
  show: (scene: Scene, how?: { drift?: number }) => void;
  /** Which way the pane of the scene `key` came in: 1 turned to as the next song, -1 as the previous, 0 otherwise. */
  turnOf: (key: string) => number;
  /**
   * About to go to `next` (called on the click): starts the cover's move at once rather than when the page arrives.
   * Resolves once the move is running on screen (at once if there's no move): change the page then, so its rendering
   * doesn't hold up the move's first frames. With the `scene` that page will show, its pane starts building now too,
   * under the moving cover, so it's ready to mist over as the cover lands (the page then shows the very same scene).
   */
  leave: (next: { mode: Mode; song: Song; scene?: Scene }) => Promise<void>;
  /** How long (ms) a page arriving now should wait before its own entrance: partway into a move, else 0. */
  entranceDelay: () => number;
  /** The page the last scene came from (asked by a page as it arrives, before it shows its own): null at first. */
  lastMode: () => Mode | null;
  /**
   * Calls `fn` once the scene `key` is fully on screen (its pane faded in: song to song, once the crossfade is over), or
   * soon if it already is. Returns a function that cancels it.
   */
  afterShown: (key: string, fn: () => void) => () => void;
  /** Lets one of the big droplets on the scene `key`'s fog fall down the glass now (FogHandle.drip); false if none could. */
  drip: (key: string) => boolean;
  /** Sends the splash down the scene `key`'s glass now (FogHandle.splash); false if it couldn't (one's water still on it). */
  splash: (key: string) => boolean;
  /** Whether a splash's water is on the scene `key`'s glass now (FogHandle.busy). */
  splashing: (key: string) => boolean;
};

const Actions = createContext<StageActions | null>(null);
// The top of the backdrop, over its panes and calm shade (see OnBackdrop).
const Overlay = createContext<HTMLElement | null>(null);

/**
 * The song cover on screen, for the player's thumbnail (stage-model.ts screenCover); `handover(id)`: that pane's fade
 * in, while it runs, for the thumbnail to keep time with.
 */
export type ScreenCover = ReturnType<typeof screenCover> & { handover: (id: number) => Animation | null };
const Screen = createContext<ScreenCover>({ cover: null, turn: null, handover: () => null });

/** The song cover the backdrop has on screen, and its handover to the next song's while that runs (see ScreenCover). */
export function useScreenCover(): ScreenCover {
  return useContext(Screen);
}

/**
 * Draws its children on the backdrop itself, over the scene, rather than in the page: for text blended with what's
 * behind it (mix-blend-mode). The backdrop is a layer of its own, so blending there leaves the page alone: blend modes
 * in the page upset Chrome's glass (glass/Glass.tsx), and the cards flashed white as a page came in. Positioned in the
 * window (the backdrop is fixed): follow a placeholder in the page. Nothing until the backdrop is up.
 */
export function OnBackdrop({ children }: { children: ReactNode }) {
  const el = useContext(Overlay);
  return el ? createPortal(children, el) : null;
}

/** The stage's actions; the same object for the provider's whole life, so calling them never re-renders a page. */
export function useStage(): StageActions {
  const a = useContext(Actions);
  if (!a) throw new Error("useStage needs a StageProvider (app/layout.tsx)");
  return a;
}

/** Shows `scene` on the stage whenever it changes (a scene equal to the last is ignored, so fresh objects are fine). */
export function useStageScene(scene: Scene | null) {
  const { show } = useStage();
  useEffect(() => {
    if (scene) show(scene);
  });
}

/**
 * A page's own text or controls, faded up as the page arrives: partway into the cover's move when coming from another
 * page, at once otherwise (the delay is taken when it mounts: key it by song to replay it for each song). `as`: the
 * element it is (a div by default), so text blended with the backdrop can fade up itself: a wrapper fading up would
 * isolate it from what's behind. `holdsGlass`: it fades up --page-fade rather than its own opacity, and what's in it
 * applies that to itself (globals.css .page-enter-var): a wrapper fading up would cut glass in it off from the page.
 * `now`: at once, even partway into a move (the landing page with a song's title flying back into its wheel, so its
 * wheel and buttons come in as the title arrives: the user's, 2026-12-03).
 */
export function Entrance({ children, className = "", stayFrom, still = false, now = false, as: Tag = "div", holdsGlass = false }: { children: ReactNode; className?: string; stayFrom?: Mode; still?: boolean; now?: boolean; as?: "div" | "p" | "span"; holdsGlass?: boolean }) {
  const { entranceDelay, lastMode } = useStage();
  // `stayFrom`: coming from that kind of page, it's already there (a song page's player, song to song): no entrance.
  // `still`: none either (a song's title flown in from the landing wheel: TitleFlight.tsx).
  const [delay] = useState(() => (still || (stayFrom && lastMode() === stayFrom) ? null : now ? 0 : entranceDelay()));
  return (
    <Tag className={`${delay === null ? "" : holdsGlass ? "page-enter-var" : "page-enter"} ${className}`} style={{ "--enter-delay": `${Math.round(delay ?? 0)}ms` } as React.CSSProperties}>
      {children}
    </Tag>
  );
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// What keeps the content side calm, per page: a soft dim behind the landing wheel; on song pages a shade under the
// content (the bottom on portrait screens, the left on wide ones; the bottom on wide ones too where the cover is
// centred, Tune → Song page → Cover: a shade down the left would darken half the cover, and the cards are along the
// bottom).
type Calm = Mode | "centred";
const CALM: Record<Calm, string> = {
  landing: "bg-[radial-gradient(ellipse_70%_45%_at_center,rgba(13,11,10,0.5),transparent)]",
  song: "bg-[linear-gradient(to_bottom,transparent_35%,rgba(13,11,10,0.55))] wide:bg-[linear-gradient(to_right,rgba(13,11,10,0.5),transparent_55%)]",
  centred: "bg-[linear-gradient(to_bottom,transparent_35%,rgba(13,11,10,0.55))]",
};

type Move = {
  id: number;
  /** Where the cover is going: the page it belongs to, and how that page lays it out. */
  target: Mode;
  layout: Layout;
  /** That page has shown its scene (until then, the page being left may still re-render: its scenes are ignored). */
  arrived: boolean;
  done: boolean;
  /** The cover's square on screen at the start and at the end. */
  from: Box;
  to: Box;
  src: string;
  /** The cover as seen through the outgoing fog's mist (FogHandle.misted), carried instead of the clear cover so the
   * fog travels with it: no clear frame between the two fogs. Null for the other styles: the clear cover then. */
  snap: HTMLCanvasElement | null;
  /** How thick the outgoing fog had got; the incoming pane (ids from `firstPane` on) starts there if it's the landing
   * page's (startThickness: a song's starts clear). */
  thickness: number;
  firstPane: number;
  /** The opened song's cover, when it isn't the one on screen (the search bar can open a song before its cover is up). */
  next: string | null;
  /** How the page left and the page arrived at lay out their cover (their edge fade's shape). */
  fromKind: Kind;
  toKind: Kind;
  /** The margin round the cover square in the moving picture (a fraction of its side: the wider page's edge bleed),
   * and the edge fade at the start and at the end (edgeStops): the page left's, then exactly the fog's arriving. */
  margin: number;
  fromEdge: Edge;
  toEdge: Edge;
  /** The brightness on screen at the start (the page left's fog's, or where a move turned back had got to) and at the
   * end (the page arrived at's fog's), and what the picture is drawn at (moverLight). */
  fromDim: number;
  toDim: number;
  drawn: number;
  /** The fog's ambient glow round the cover (its `glow`), on each page. */
  fromGlow: number;
  toGlow: number;
  /** The side tint (side-tint.ts) of the song page left or arrived at, over the whole window (one px every TINT_STEP CSS
   * px), fading out or in as the cover moves (`from`, `to`: its opacity), as the scene had it pushed in (`z` about
   * `origin`). Null where neither page has one. */
  tint: { canvas: HTMLCanvasElement; from: number; to: number; z: number; origin: { x: number; y: number } } | null;
  startedAt: number;
};

/** The stage's own side of its actions (for the Mover and the provider). */
type Internal = { moveDone: (id: number) => void; clearMove: () => void; started: (id: number) => void };

/** A CSS transform's scale (the scene's push-in): matrix(a, …) → a; none → 1. */
const scaleOf = (transform: string) => (transform.startsWith("matrix(") ? parseFloat(transform.slice(7)) || 1 : 1);

export function StageProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(stageReducer, EMPTY_STAGE);
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const [move, setMove] = useState<Move | null>(null);
  const stateRef = useRef(state);
  const moveRef = useRef<Move | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const moverRef = useRef<HTMLDivElement>(null);
  const tintRef = useRef<HTMLCanvasElement>(null); // the moving cover's side tint
  const lastScene = useRef<Partial<Record<Mode, Pick<Scene, "params" | "layout">>>>({});
  const lastMode = useRef<Mode | null>(null);
  const handles = useRef(new Map<number, { current: FogHandle | null }>());
  const waiters = useRef(new Map<number, () => void>()); // leave()s waiting for their move to be running
  const shownWaiters = useRef(new Set<{ key: string; fn: () => void }>()); // afterShown()s
  const anims = useRef(new Map<number, Animation>()); // each pane's fade in or out, while it runs (ScreenCover.handover)
  // Before the pages' own effects (which call show) see it.
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    for (const w of shownWaiters.current) {
      if (!isShown(state, w.key)) continue;
      shownWaiters.current.delete(w);
      w.fn();
    }
  }, [state]);
  // A move waits for its page's scene, ignoring the page being left; once the address changes, the page being left is
  // gone, so whatever shows next counts (the target page, or another one Back went to before the target showed).
  const pathname = usePathname();
  useEffect(() => {
    if (moveRef.current) moveRef.current.arrived = true;
  }, [pathname]);

  const actions = useMemo<StageActions>(() => {
    let ids = 0;
    // The fog of the scene `key`'s pane showing (not one on its way out).
    const fogOf = (key: string) => {
      const pane = [...stateRef.current.panes].reverse().find((p) => p.scene.key === key && p.phase !== "leaving");
      return pane ? handles.current.get(pane.id)?.current : null;
    };
    const setBoth = (m: Move | null) => {
      moveRef.current = m;
      setMove(m);
    };
    // The cover moves to where `target`'s page has it, if that's somewhere else (between the landing page and a song):
    // from where it is on screen now (mid-move, wherever the moving cover has got to). `scene`: what that page will
    // show (its fog's settings and its layout), else what it last showed.
    const startMove = (target: Mode, song: Song, arrived: boolean, scene?: Pick<Scene, "params" | "layout">): number | null => {
      const box = boxRef.current;
      const m = moveRef.current;
      if (!box || reducedMotion() || m?.target === target) return null;
      const W = box.clientWidth;
      const H = box.clientHeight;
      const wide = wideNow();
      const layout: Layout = target === "song" ? (scene ?? lastScene.current.song)?.layout ?? "beside" : landingLayout(readCoverSwap(), readCoverMiddle()); // cover swap trial (was "fill")
      const tf = coverFrame(W, H, layout, wide);
      let from: Box;
      let src: string;
      let fromKind: Kind;
      let fromDim: number;
      let fromGlow: number;
      let drawn = 1;
      let snap: HTMLCanvasElement | null = null;
      let thickness = 0;
      let srcMargin = 0; // the page left's edge bleed, as a fraction of the cover's side
      let fromEdge: Edge | null = null;
      let tint: Move["tint"] = null;
      if (m && moverRef.current) {
        // The moving cover's box is the cover square (its margin overflows it).
        const r = moverRef.current.getBoundingClientRect();
        from = { left: r.left, top: r.top, width: r.width, height: r.height };
        [src, fromKind, snap, thickness] = [m.next ?? m.src, m.toKind, m.next ? null : m.snap, m.thickness];
        [srcMargin, fromEdge] = [m.next ? 0 : m.margin, m.next ? null : m.toEdge];
        // Its brightness and glow carry on from where they've got to (until 2026-11-24 they restarted from the old
        // move's end, as if the picture had the page arrived at's brightness: Close mid-open ended a quarter too dark).
        const lit = moverLight(m);
        const filter = parseFloat(/brightness\(([\d.]+)\)/.exec(getComputedStyle(moverRef.current).filter)?.[1] ?? "");
        const glowEl = moverRef.current.querySelector<HTMLElement>(".glow-fade");
        const glowNow = glowEl ? parseFloat(getComputedStyle(glowEl).opacity) : NaN;
        ({ fromDim, drawn, fromGlow } = turnedBackLight(Number.isFinite(filter) ? filter : lit.dim[1], Number.isFinite(glowNow) ? glowNow : lit.glow[1], m.drawn, !!m.next));
        // Turned back mid-move: the side tint goes the other way from where it's got to.
        const now = tintRef.current ? parseFloat(getComputedStyle(tintRef.current).opacity) : NaN;
        if (m.tint) tint = { ...m.tint, from: Number.isFinite(now) ? now : m.tint.to, to: !tf.fill ? 1 : 0 }; // cover swap trial (was target === "song")
      } else {
        const out = [...stateRef.current.panes].reverse().find((p) => p.phase === "shown" || p.phase === "entering");
        if (!out || out.scene.mode === target) return null;
        const f = coverFrame(W, H, out.scene.layout, wide);
        if (!needsMove(f, tf)) return null;
        const scene = box.querySelector(`[data-pane="${out.id}"] [data-stage-scene]`);
        const z = scene ? scaleOf(getComputedStyle(scene).transform) : 1;
        from = visibleBox(f, z, sceneOrigin(f, W, H));
        [src, fromKind, fromDim, fromGlow] = [out.scene.song.cover, kindOf(f), out.scene.params.brightness ?? 1, out.scene.params.glow ?? 0];
        const handle = handles.current.get(out.id)?.current;
        const misted = handle?.misted() ?? null;
        if (misted) [snap, thickness, srcMargin, drawn] = [misted.canvas, misted.thickness, misted.pad / misted.cover, fromDim];
        // Leaving a song page: its own side tint, just as it is on screen, fades as the cover grows over the window.
        const own = handle?.tint() ?? null;
        if (own) tint = { canvas: own, from: 1, to: 0, z, origin: sceneOrigin(f, W, H) };
      }
      const p = scene?.params ?? lastScene.current[target]?.params ?? (target === "song" ? defaults(PARAMS.fog) : landingFogDefaults());
      const to = visibleBox(tf, zoomAt(0, p.zoom, p.zoomSecs), sceneOrigin(tf, W, H));
      // The page arrived at bleeds its cover past the square (a song page: Edge bleed), so the moving
      // cover grows the same margin on the way, built as the fog builds its own (padSquare) where the page left has a
      // narrower one; its edge fade goes from the page left's to exactly the fog's arriving, so nothing jumps when it
      // mists over.
      const tgtMargin = !tf.fill ? edgeBleed(tf, H, p.bleed ?? 0) / tf.side : 0; // cover swap trial (was target === "song")
      let margin = srcMargin;
      if (snap && tgtMargin > srcMargin) {
        const cover = Math.round(snap.width / (1 + 2 * srcMargin));
        const inner = Math.round(srcMargin * cover);
        const square = Object.assign(document.createElement("canvas"), { width: cover, height: cover });
        square.getContext("2d")!.drawImage(snap, inner, inner, cover, cover, 0, 0, cover, cover);
        const sides = target === "landing" ? landingSides(tf) : null; // cover swap trial
        snap = padSquare(square, Math.round(tgtMargin * cover), sides ? LANDING_SOFT * cover : ((p.edgeSoft ?? 0) / tf.side) * cover, sides);
        margin = tgtMargin;
      }
      if (!snap) margin = 0;
      const next = song.cover !== src ? song.cover : null;
      // Going to a song page: its side tint, made as its fog will make it but from the misted cover on its way there,
      // fades in as the cover settles beside it (the page's own mists over it). Not for another cover than this one.
      // Round a centred cover, its edges' colours in full out to the window's edges, likewise.
      if (!tint && !tf.fill && snap && !next) { // cover swap trial (was target === "song")
        const cover = Math.round(snap.width / (1 + 2 * margin));
        const cols = (side: Parameters<typeof pictureTintColours>[3]) => brighter(pictureTintColours(snap!, cover, Math.round(margin * cover), side), (p.brightness ?? 1) / (drawn || 1));
        const tg = tf.centred ? null : tintGeometry(tf, W, H, edgeBleed(tf, H, p.bleed ?? 0));
        const painted = tf.centred
          ? paintSurround(tf, Object.fromEntries(surroundSides(tf, W, H).map((side) => [side, cols(side)])), W, H)
          : tg && (p.tint ?? 0) > 0
            ? paintTint(tg, cols(tg.side), W, H, p.tint, p.tintFar ?? 0.25)
            : null;
        if (painted) tint = { canvas: tintCanvas(painted), from: 0, to: 1, z: 1, origin: { x: 0, y: 0 } };
      }
      const id = ++ids;
      const firstPane = stateRef.current.nextId;
      // The moving cover goes up first, still, under the outgoing pane (so nothing changes on screen), and starts moving
      // a frame later (Mover → started): the frame it goes up in is a heavy one (a big new layer to paint, the page's own
      // response to the click), and an animation is timed from the frame it starts in, so starting it there would skip
      // its first part, a visible stop and jump. The outgoing pane fades as it starts.
      const edges = { margin, fromEdge: fromEdge ?? edgeStops(fromKind, srcMargin, margin), toEdge: edgeStops(kindOf(tf), Math.min(tgtMargin, margin), margin) };
      setBoth({ id, target, layout, arrived, done: false, from, to, src, snap, thickness, firstPane, next, fromKind, toKind: kindOf(tf), ...edges, fromDim, toDim: p.brightness ?? 1, drawn, fromGlow, toGlow: p.glow ?? 0, tint, startedAt: performance.now() });
      // Whatever happens (the page never shows a scene: Back before it did, a cover that never loads), the move ends: the
      // moving cover never stays on screen.
      window.setTimeout(() => {
        if (moveRef.current?.id !== id) return;
        dispatch({ type: "moveDone" });
        setBoth(null);
      }, TIMING.move + READY_TIMEOUT_MS);
      return id;
    };
    return {
      show: (scene, how) => {
        lastScene.current[scene.mode] = scene;
        lastMode.current = scene.mode;
        const m = moveRef.current;
        if (m && !m.arrived) {
          if (scene.mode !== m.target) return; // the page being left, re-rendering on its way out
          m.arrived = true;
        }
        const known = stateRef.current.panes.some((p) => p.scene.key === scene.key && p.phase !== "leaving");
        if (!known) startMove(scene.mode, scene.song, true, scene);
        dispatch({ type: "show", scene, drift: how?.drift });
      },
      turnOf: (key) => Math.sign([...stateRef.current.panes].reverse().find((p) => p.scene.key === key && p.phase !== "leaving")?.drift ?? 0),
      leave: (next) => {
        const id = startMove(next.mode, next.song, false, next.scene);
        if (id === null) return Promise.resolve();
        // Not show(): the page being left still counts as on screen until the address changes (see Move.arrived).
        if (next.scene) dispatch({ type: "show", scene: next.scene });
        // At most a little longer than a frame or two should take, whatever happens to the move.
        return new Promise<void>((resolve) => {
          waiters.current.set(id, resolve);
          window.setTimeout(resolve, 600);
        });
      },
      // The moving cover is moving: the outgoing pane fades, and a page waiting to change goes once the move's first
      // frame is surely on screen (two frames on).
      started: (id: number) => {
        const m = moveRef.current;
        if (!m || m.id !== id) return;
        m.startedAt = performance.now();
        dispatch({ type: "moveStart" });
        const resolve = waiters.current.get(id);
        waiters.current.delete(id);
        if (resolve) requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      },
      lastMode: () => lastMode.current,
      drip: (key) => !!fogOf(key)?.drip(),
      splash: (key) => !!fogOf(key)?.splash(),
      splashing: (key) => !!fogOf(key)?.busy(),
      afterShown: (key, fn) => {
        const w = { key, fn };
        if (isShown(stateRef.current, key)) queueMicrotask(() => shownWaiters.current.has(w) && (shownWaiters.current.delete(w), fn()));
        shownWaiters.current.add(w);
        return () => void shownWaiters.current.delete(w);
      },
      entranceDelay: () => {
        const m = moveRef.current;
        return m && !m.done ? Math.max(0, m.startedAt + TIMING.move * TIMING.entranceAt - performance.now()) : 0;
      },
      // The cover has landed: the incoming pane, once drawn, mists over it (enterHow).
      moveDone: (id: number) => {
        const m = moveRef.current;
        if (!m || m.id !== id) return;
        setBoth({ ...m, done: true });
        dispatch({ type: "moveDone" });
      },
      clearMove: () => setBoth(null),
    } as StageActions & Internal;
  }, []);
  const { moveDone, clearMove, started } = actions as StageActions & Internal;
  // How an incoming pane fades in: over the landed cover, at rest, or a plain handover (enterHow).
  const enter = useCallback(() => enterHow(!!moveRef.current), []);
  // When a pane's push-in and thickening start: the move's landing for the panes it brings in (paneClock), asked as the
  // fog starts (the move's start is known only once the moving cover is moving: started).
  const clockFrom = useCallback((id: number) => paneClock(moveRef.current, id, performance.now()), []);

  const top = state.panes[state.panes.length - 1];
  const mode = move?.target ?? top?.scene.mode ?? null;
  // cover swap trial: a song page's cover filling the window takes the centred one's shade too (was === "centred").
  const calm: Calm | null = mode === "song" && (move ? move.layout : top?.scene.layout) !== "beside" ? "centred" : mode;
  // The cover on screen, for the player's thumbnail: a new value only when it changes, so the page isn't re-rendered.
  const { cover, turn } = screenCover(state.panes);
  const [turnId, turnFrom, turnDrift] = [turn?.id, turn?.from, turn?.drift];
  const handover = useCallback((id: number) => anims.current.get(id) ?? null, []);
  const screen = useMemo<ScreenCover>(
    () => ({ cover, turn: turnId === undefined ? null : { id: turnId, from: turnFrom!, drift: turnDrift! }, handover }),
    [cover, turnId, turnFrom, turnDrift, handover],
  );
  // The move is over once the page it went to is on screen: the moving cover goes.
  const landed = !!move?.done && top?.scene.mode === move.target && top.phase === "shown";
  useEffect(() => {
    if (landed) clearMove();
  }, [landed, clearMove]);

  return (
    <Actions.Provider value={actions}>
      <Overlay.Provider value={overlay}>
        <Screen.Provider value={screen}>{children}</Screen.Provider>
      </Overlay.Provider>
      {/* As tall as the window with the browser's toolbars away (h-lvh), so the fog isn't rebuilt as they come and go.
          Bottom to top: the moving cover, the panes, the calm shade for the page's content, what pages draw on it
          (OnBackdrop). */}
      <div ref={boxRef} aria-hidden className="pointer-events-none fixed inset-x-0 top-0 -z-10 h-lvh bg-[#0d0b0a]">
        {move && <Mover key={move.id} move={move} elRef={moverRef} tintRef={tintRef} onStart={started} onDone={moveDone} />}
        {state.panes.map((pane) => (
          <PaneLayer
            key={pane.id}
            pane={pane}
            dispatch={dispatch}
            handles={handles}
            anims={anims}
            startThick={move && pane.id >= move.firstPane ? startThickness(pane.scene.mode, move.thickness) : 0}
            enter={enter}
            clockFrom={clockFrom}
            leaveMs={move ? TIMING.dropsOut : TIMING.handover}
          />
        ))}
        {(Object.keys(CALM) as Calm[]).map((m) => (
          <div key={m} className={`absolute inset-0 transition-opacity duration-[600ms] ${CALM[m]} ${calm === m ? "opacity-100" : "opacity-0"}`} />
        ))}
        <div ref={setOverlay} className="absolute inset-0" />
      </div>
    </Actions.Provider>
  );
}

/**
 * The cover itself, as seen through the outgoing fog's mist, moving from where one page has it to where the next does:
 * laid out at the end, drawn over the start (a FLIP), eased there. Its feather grows or shrinks from one page's to the
 * other's, its brightness goes from one fog's to the other's, and if the opened song's cover isn't this one it fades in
 * on the way. A resize mid-move ends it
 * at once (the incoming fog, laid out for the new size, mists over it).
 */
function Mover({ move, elRef, tintRef, onStart, onDone }: { move: Move; elRef: React.RefObject<HTMLDivElement | null>; tintRef: React.RefObject<HTMLCanvasElement | null>; onStart: (id: number) => void; onDone: (id: number) => void }) {
  const { from, to } = move;
  const masked = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLCanvasElement>(null);
  const glow = useRef<HTMLCanvasElement>(null);
  const [nextIn, setNextIn] = useState(false);
  // The edge fade (globals.css .cover-edge-anim), as CSS variables.
  const fade = (e: Edge) => Object.fromEntries(Object.entries(e).map(([k, v]) => [`--${k}`, `${v.toFixed(3)}%`]));
  // Its canvases (the cover, its glow, the side tint) let go once it's gone (Safari kept their pixels: art.ts freeWhenGone).
  useEffect(() => {
    const [el, t] = [elRef.current, tintRef.current];
    return () => {
      freeWhenGone(el);
      freeWhenGone(t);
    };
    // Runs once: a new move is a new Mover.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => {
    const el = elRef.current;
    if (!el) return;
    // The misted cover.
    const c = picture.current;
    if (c && move.snap) {
      c.width = c.height = move.snap.width;
      c.getContext("2d")!.drawImage(move.snap, 0, 0);
    }
    // The glow round it, as the fog draws it (drawBleed: the cover blurred, 1.4× its size): the cover drawn tiny and
    // scaled up, which blurs it for nothing. The misted cover is dimmed and the glow isn't, so it's lifted back.
    const g = glow.current;
    if (g && move.snap) {
      g.width = g.height = 24;
      g.getContext("2d")!.drawImage(move.snap, 0, 0, 24, 24);
    }
    // The side tint, fixed to the window (it doesn't move with the cover).
    const t = tintRef.current;
    if (t && move.tint) {
      [t.width, t.height] = [move.tint.canvas.width, move.tint.canvas.height];
      t.getContext("2d")!.drawImage(move.tint.canvas, 0, 0);
    }
    // The misted picture already has the outgoing fog's brightness; it goes to the incoming one's.
    const { dim, glow: glows } = moverLight(move);
    const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`;
    // Up first, still, where the cover is now (see startMove); moving from the next frame but one.
    Object.assign(el.style, { transform: start, filter: `brightness(${dim[0]})` });
    let anims: (Animation | undefined)[] = [];
    const onResize = () => anims.forEach((x) => x?.finish());
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => {
        const opts = { duration: TIMING.move, easing: TIMING.moveEase, fill: "forwards" as const };
        const a = el.animate([{ transform: start, filter: `brightness(${dim[0]})` }, { transform: "none", filter: `brightness(${dim[1]})` }], opts);
        anims = [
          a,
          masked.current?.animate([fade(move.fromEdge), fade(move.toEdge)], opts),
          glow.current?.animate([{ opacity: glows[0] }, { opacity: glows[1] }], opts),
          move.tint ? tintRef.current?.animate([{ opacity: move.tint.from }, { opacity: move.tint.to }], opts) : undefined,
        ];
        a.finished.then(() => onDone(move.id), () => {});
        window.addEventListener("resize", onResize);
        onStart(move.id);
      });
    });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      anims.forEach((x) => x?.cancel());
    };
    // Runs once: a new move is a new Mover.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!move.next) return;
    let alive = true;
    const img = new Image();
    img.src = coverAt(move.next);
    img.decode().then(() => alive && setNextIn(true), () => {});
    return () => {
      alive = false;
    };
  }, [move.next]);
  const img = "absolute inset-0 size-full object-cover";
  const { tint } = move;
  return (
    <>
      {tint && (
        <canvas
          ref={tintRef}
          className="absolute left-0 top-0"
          style={{ width: tint.canvas.width * TINT_STEP, height: tint.canvas.height * TINT_STEP, opacity: tint.from, transform: `scale(${tint.z})`, transformOrigin: `${tint.origin.x}px ${tint.origin.y}px` }}
        />
      )}
      <div ref={elRef} className="absolute" style={{ left: to.left, top: to.top, width: to.width, height: to.height, transformOrigin: "0 0" }}>
        {move.snap && <canvas ref={glow} className="glow-fade absolute -inset-[20%] size-[140%]" style={{ opacity: moverLight(move).glow[0] }} />}
        {/* The cover square with its margin round it (the picture is that much bigger than the box), faded at its edges. */}
        <div
          ref={masked}
          className="cover-edge-anim absolute"
          style={{ inset: `${-move.margin * 100}%`, ...fade(move.fromEdge) } as React.CSSProperties}
        >
          {move.snap ? (
            <canvas ref={picture} className={img} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- the cover, already loaded
            <img src={coverAt(move.src)} alt="" className={img} />
          )}
          {move.next && (
            // The opened song's cover, softened to sit with the misted one until its own fog mists over.
            // eslint-disable-next-line @next/next/no-img-element -- the opened song's cover
            <img
              src={coverAt(move.next)}
              alt=""
              className="absolute object-cover blur-md transition-opacity duration-300"
              style={{ inset: `${(move.margin / (1 + 2 * move.margin)) * 100}%`, opacity: nextIn ? 1 : 0 }}
            />
          )}
        </div>
      </div>
    </>
  );
}

/** One scene's backdrop, faded in once it has drawn and out when another takes over. */
type PaneProps = {
  pane: Pane;
  dispatch: (a: StageAction) => void;
  /** Where each pane's FogHandle is kept, by pane id (the stage asks the outgoing one for its misted cover). */
  handles: { current: Map<number, { current: FogHandle | null }> };
  /** Where its fade in or out is kept while it runs (ScreenCover.handover). */
  anims: { current: Map<number, Animation> };
  /** The fog's thickness to start at (carried over from the page left to the landing page; 0 for a song's). */
  startThick: number;
  /** How it fades in, asked as it starts to (see StageProvider). */
  enter: () => { ms: number; easing: string };
  /** When its push-in and thickening start, for a pane id (performance.now() ms; see StageProvider). */
  clockFrom: (id: number) => number;
  leaveMs: number;
};

function PaneLayer({ pane, dispatch, handles, anims, startThick, enter, clockFrom, leaveMs }: PaneProps) {
  const { id, scene, phase } = pane;
  const handleRef = useRef<FogHandle | null>(null);
  useEffect(() => {
    const map = handles.current;
    map.set(id, handleRef);
    return () => void map.delete(id);
  }, [handles, id]);
  const art = useArtwork(scene.song.cover, scene.song.coverKind);
  const layer = useRef<HTMLDivElement>(null);

  // Ready: the fog says so once it has drawn; other styles once their cover is in. Whatever happens, it takes over
  // after a while (a cover that never loads leaves the dark base, rather than the last page stuck on screen).
  useEffect(() => {
    const t = window.setTimeout(() => dispatch({ type: "ready", id }), READY_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [id, dispatch]);
  useEffect(() => {
    if (art && scene.variant !== "fog") dispatch({ type: "ready", id });
  }, [art, scene.variant, id, dispatch]);

  useLayoutEffect(() => {
    if (layer.current) layer.current.style.opacity = "0"; // built unseen
  }, []);
  useLayoutEffect(() => {
    const el = layer.current;
    if (!el || (phase !== "entering" && phase !== "leaving")) return;
    const to = phase === "entering" ? 1 : 0;
    const how = phase === "entering" ? enter() : { ms: leaveMs, easing: "ease" };
    // A turn to another song moves the panes as they hand over (driftPath). The one going stays solid, under the one
    // coming in, which covers it as it fades in (two panes fading at once dim the window midway). Each is a window's
    // height, so moved, it leaves a strip of the window: the one going at the edge it moves off (the bottom, moving
    // up), the one coming in ahead of its leading edge (the top). Each fills its strip with its own reflection, so no
    // edge of either shows. One leaving goes on from wherever it has got to.
    const style = getComputedStyle(el);
    const y = new DOMMatrix(style.transform).m42;
    const [from, by] = phase === "entering" ? driftPath(phase, pane.drift) : [y, pane.drift ? driftPath(phase, pane.drift)[1] : y];
    const solid = phase === "leaving" && pane.drift !== 0;
    if (pane.drift) el.style.setProperty("-webkit-box-reflect", (pane.drift > 0) === (phase === "leaving") ? "below" : "above");
    else el.style.removeProperty("-webkit-box-reflect");
    const at = (opacity: string | number, ty: number) => ({ ...(solid ? {} : { opacity }), ...(from || by ? { transform: `translateY(${ty}px)` } : {}) });
    const a = el.animate([at(style.opacity, from), at(to, by)], { duration: reducedMotion() ? 0 : how.ms, easing: how.easing, fill: "forwards" });
    const map = anims.current;
    map.set(id, a);
    const forget = () => map.get(id) === a && map.delete(id);
    a.finished.then(
      () => {
        forget();
        el.style.opacity = String(to);
        el.style.transform = "";
        el.style.removeProperty("-webkit-box-reflect");
        a.cancel();
        dispatch(phase === "entering" ? { type: "entered", id } : { type: "gone", id });
      },
      forget, // cancelled: a newer phase took over from where it was
    );
    return () => {
      if (a.playState !== "running") return;
      // Hand the next animation the opacity and place it's at now.
      el.style.opacity = getComputedStyle(el).opacity;
      el.style.transform = getComputedStyle(el).transform;
      a.cancel();
    };
    // Only a new phase starts an animation (the durations are read as it starts), or a pane going drifting no more (a
    // move to the landing page started mid-turn: it fades now).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, id, dispatch, pane.drift === 0]);

  const V = VARIANTS.find((v) => v.key === scene.variant)!;
  return (
    <div ref={layer} data-pane={id} className="absolute inset-0">
      {art &&
        (scene.variant === "fog" ? (
          <Fog
            art={art}
            p={scene.params}
            song={scene.song}
            layout={scene.layout}
            hold={scene.hold}
            seed={scene.seed}
            onReady={() => dispatch({ type: "ready", id })}
            handleRef={handleRef}
            startThick={startThick}
            clockFrom={() => clockFrom(id)}
            // The landing page's name is wiped out of its fog (landing/wordmark-place.ts).
            wordmark={scene.mode === "landing"}
          />
        ) : (
          // A Tune-only style loads on first use (Backdrop.tsx tuneOnly).
          <Suspense fallback={null}>
            <V.C art={art} p={scene.params} song={scene.song} />
          </Suspense>
        ))}
    </div>
  );
}
