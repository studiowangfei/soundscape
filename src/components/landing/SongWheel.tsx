"use client";

import { useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { claim, HOLD_SLOP, onClaim, release } from "../gesture";
import { haptic, useSwitchTicks } from "../haptics";
import { SwitchTick } from "../icon";
import { WheelMotion } from "./motion";
import { SearchBar, SearchBarGlass } from "./SearchBar";
import { wheelKeyOpens, wheelOwnsKeys, type SearchBarLook } from "./settings";
import type { SortKey } from "./sort";
import { sweepAnimation, sweepFrames, type SweepRow, type SweepTune, type TitleTrack } from "./sweep";
import type { WheelLayout } from "./useWheelLayout";
import { barText, focusGap, rowFit, rowLook, SideSwipe, sideClaim, travelling, wheelAction, wrap, type WheelSettings } from "./wheel";
import { TitleWords } from "../TitleWords";

type Props = {
  titles: string[];
  /** The song the wheel should be on (restore, rest): when it changes, the wheel turns there the short way. */
  index: number;
  settings: WheelSettings;
  /** The song nearest the centre changed. */
  onFocus: (i: number) => void;
  /** The wheel set off for a song (where it will come to rest, unless turned again on the way). */
  onAim: (i: number) => void;
  /** The wheel is all but at that song: within a tenth of a row, just settling. */
  onArrive: (i: number) => void;
  /** The wheel came to rest on a song. */
  onRest: (i: number) => void;
  onOpen: (i: number, newTab: boolean) => void;
  /** The wheel's measurements for this window (useWheelLayout, with the same titles, settings and search bar look). */
  layout: WheelLayout;
  /** The bar round the centred song (see SearchBar): its look, and the order its sort menu shows and changes; no bar without it. */
  bar?: { look: SearchBarLook; sort: SortKey; onSort: (key: SortKey) => void };
  /** Told whenever someone turns the wheel themselves: a press or tap on it, a drag, a scroll, a key. */
  onUser?: () => void;
  /** For a spin to a random song (the landing page's 🎲): `ref.current.roll()`. */
  ref?: React.Ref<WheelHandle>;
};

/**
 * The wheel's `rows` (going: SongWheel's sweep) carried onto a layer of their own, as copies, so they go on going as the
 * page changes under them (the song page and its cards then come in with the title flying, not after the rows have gone:
 * the user's, 2026-12-03): set as they are in a copy of the wheel's own box (its type, its depth), just over the backdrop
 * and under any page (the song page's cards rise over them), the rows themselves hidden. Returns the copies.
 */
function carry(root: HTMLElement, rows: HTMLElement[]) {
  const box = root.getBoundingClientRect();
  const host = root.cloneNode(false) as HTMLElement;
  for (const a of [...host.attributes]) if (a.name !== "class" && a.name !== "style") host.removeAttribute(a.name);
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  Object.assign(host.style, { position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: "0", zIndex: "-1", pointerEvents: "none" });
  const copies = rows.map((el) => {
    const c = el.cloneNode(true) as HTMLElement;
    for (const a of [...c.attributes]) if (a.name !== "class" && a.name !== "style") c.removeAttribute(a.name);
    c.style.setProperty("--page-fade", "1");
    host.append(c);
    return c;
  });
  document.body.append(host);
  for (const el of rows) el.style.visibility = "hidden";
  return copies;
}

export type WheelHandle = {
  /** Spin to a random song, 2 to 15 songs on. */
  roll: () => void;
  /** On to the next song, as the ↓ key does (the page turning it by itself: not told to onUser). */
  step: () => void;
  /**
   * The rows round the centred one sweep out of the window (`way` "out", opening a song: those above it up, those below
   * down, keeping clear of its title flying, `title`) or back in from beyond its edges ("in", back from one; held there
   * till `delay` ms), from the inside out (sweep.ts; Tune → Title move's `tune`), as they are, not fading; or, in a new
   * order, in from only `reach` px out, fading in as they come. Going, they go on a layer of their own, copies of them (carried: the page can change under them as they go). None with reduced
   * motion. Returns how long till the last is done (ms; 0 if there are none).
   */
  sweep: (way: "out" | "in", delay: number, tune: SweepTune, title: TitleTrack | null, reach?: number) => number;
};

/**
 * The landing page's song wheel: titles on a big drum that turns like the iOS inline picker, a song at a time, and
 * loops. Drag or flick a title, swipe or scroll, or use the keys. Only the rows near the centre are rendered. How it
 * moves is WheelMotion (motion.ts); this component feeds it events and draws it. With a mouse only the titles take the
 * pointer: dragging the empty space between them wipes the fog behind. With a finger a drag anywhere turns the wheel
 * (titles are a small target on a phone), and a press held still wipes the fog instead (see Fog). No focus ring: the
 * wheel spans the window's width, so a ring drew two lines across the page; the bright centred title already shows
 * where it is. On small screens titles are at least ~30 px (centreFloor), and those too long for the width at that
 * size are set smaller to fit (rowFit).
 */
export function SongWheel({ titles, index, settings, onFocus, onAim, onArrive, onRest, onOpen, onUser, layout, bar, ref }: Props) {
  const count = titles.length;
  const rootRef = useRef<HTMLDivElement>(null);

  const { view, widthsAt100, compact, geo } = layout;
  const fitOf = (k: number) => rowFit(widthsAt100[wrap(k, count)], geo.textSize, geo.maxText);

  const motion = useRef<WheelMotion | null>(null);
  if (motion.current == null) motion.current = new WheelMotion(count, index, { pitch: geo.pitch, reduced: false });
  const [pos, setPos] = useState(index);
  // Travelling through several songs at once (see travelling()): the bar fades out until the wheel arrives at its
  // song (onArrive), which becomes where the next move sets off from. A single step never fades it, however it's made.
  const [spun, setSpun] = useState(false);
  const from = useRef(index);
  const loop = useRef(0);
  const aimed = useRef(index);
  const arrived = useRef(index);
  const callbacks = useRef({ onFocus, onAim, onArrive, onRest, onOpen, onUser });
  useEffect(() => {
    callbacks.current = { onFocus, onAim, onArrive, onRest, onOpen, onUser };
  });
  useEffect(() => {
    const m = motion.current!;
    m.count = count;
    m.opts.pitch = geo.pitch;
    m.opts.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, [count, geo.pitch]);

  /** Ticks the motion every frame until it's at rest (or under the finger). */
  const kick = () => {
    if (loop.current) return;
    const tick = (now: number) => {
      const m = motion.current!;
      const aim = wrap(m.target, m.count);
      if (m.moving && aim !== aimed.current) {
        callbacks.current.onAim((aimed.current = aim));
      }
      const { rested } = m.tick(now);
      if (Math.abs(m.pos - m.target) < 0.1 && aim !== arrived.current) callbacks.current.onArrive((arrived.current = aim));
      setPos(m.pos);
      if (!m.moving || Math.abs(m.pos - m.target) < 0.1) {
        from.current = m.target;
        setSpun(false);
      } else if (travelling(from.current, m.target, m.pos, m.count, false)) setSpun(true);
      if (rested !== null) callbacks.current.onRest(rested);
      loop.current = m.moving ? requestAnimationFrame(tick) : 0;
    };
    loop.current = requestAnimationFrame(tick);
  };
  useEffect(() => () => cancelAnimationFrame(loop.current), []);

  // Outside requests (restore, rest).
  useEffect(() => {
    const m = motion.current!;
    if (index !== wrap(m.target, count)) {
      m.goToSong(index, performance.now());
      kick();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the requested song changes
  }, [index]);

  const centreRow = Math.round(pos);
  const centre = wrap(centreRow, count);
  // Turned by hand (a press, drag, scroll or key; not the 🎲 or the page turning it): each song reaching the middle
  // ticks, where the phone can (haptics.ts). A tap on a title ticks too: a pulse on Android (onUp), and on an iPhone the
  // tap lands on the invisible switch over each title (SwitchTick), which ticks itself.
  const handTurn = useRef(false);
  const byHand = () => {
    handTurn.current = true;
    callbacks.current.onUser?.();
  };
  useEffect(() => {
    callbacks.current.onFocus(centre);
    if (handTurn.current) haptic("step");
  }, [centre]);

  const handleKey = (e: KeyboardEvent | React.KeyboardEvent) => {
    const m = motion.current!;
    const opens = wheelKeyOpens(e);
    if (opens) callbacks.current.onOpen(m.chosen(), opens === "tab");
    else if (m.key(e.key, performance.now())) kick();
    else return;
    byHand();
    e.preventDefault();
  };

  // Scrolling anywhere on the page turns the wheel (except over the Tune panel, which scrolls itself); the arrow keys
  // drive it whenever nothing else has focus (↑ / ↓ turn it, → and Enter open the song in the middle). A sideways swipe
  // is the page's too: to the left it opens the song in the middle (SideSwipe), as → does. Every wheel event but a
  // pinch is kept from the browser, a still one too (sideClaim), so none of its back and forward swipes gets a gesture
  // (they went to whichever song page was next in the history).
  useEffect(() => {
    const swipe = new SideSwipe(1);
    const onWheel = (e: WheelEvent) => {
      const ui = e.target instanceof Element ? e.target.closest("[data-backdrop-ui]") : null;
      if (ui && ui !== rootRef.current) return;
      const claim = sideClaim(e);
      if (claim) {
        e.preventDefault();
        if (claim === "swipe" && swipe.wheel({ deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, wheelDeltaX: (e as WheelEvent & { wheelDeltaX?: number }).wheelDeltaX }, e.timeStamp)) {
          byHand();
          callbacks.current.onOpen(motion.current!.chosen(), false);
        }
        return;
      }
      const action = wheelAction(e);
      if (action === "ignore") return;
      e.preventDefault();
      byHand();
      motion.current!.wheel(e.deltaY, action, performance.now());
      kick();
    };
    const onKey = (e: KeyboardEvent) => {
      if (wheelOwnsKeys(document.activeElement === document.body ? null : document.activeElement)) handleKey(e);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- handlers read refs only
  }, []);

  // Touch and pen: a press anywhere but on a control (the search bar's icons, the music switch) takes the wheel: a drag
  // turns it, a tap on a title spins it to the centre (or opens the centred one). The wheel follows the finger at once
  // but only owns the touch once it has moved past HOLD_SLOP (a fingertip wobbles as it presses); if the press is held
  // still the fog claims it first (to wipe) and the wheel lets go, so a long press never opens a song.
  useEffect(() => {
    let touch: number | null = null;
    let landedY = 0;
    const ours = (e: PointerEvent) => e.pointerType !== "mouse" && e.pointerId === touch;
    const letGo = () => {
      touch = null;
      motion.current!.cancel(performance.now());
      kick();
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || !e.isPrimary || touch !== null) return;
      const t = e.target instanceof Element ? e.target : null;
      const ui = t?.closest("[data-backdrop-ui]");
      if ((ui && ui !== rootRef.current) || t?.closest("button, input:not([data-tick]), select, textarea, a, [role=dialog]")) return;
      const row = t?.closest("[data-row]");
      byHand();
      cancelAnimationFrame(loop.current);
      loop.current = 0;
      touch = e.pointerId;
      landedY = e.clientY;
      motion.current!.press(e.clientY, row ? Number(row.getAttribute("data-row")) : null, performance.now(), e.clientX);
    };
    const onMove = (e: PointerEvent) => {
      if (!ours(e)) return;
      const m = motion.current!;
      m.move(e.clientY, performance.now(), e.clientX);
      if (Math.abs(e.clientY - landedY) > HOLD_SLOP && !claim(e.pointerId, "wheel")) return letGo();
      setPos(m.pos);
      if (travelling(from.current, m.target, m.pos, m.count, true)) setSpun(true);
    };
    const onUp = (e: PointerEvent) => {
      if (!ours(e)) return;
      touch = null;
      release(e.pointerId);
      const m = motion.current!;
      if (m.mode !== "drag") return;
      const { open, tap } = m.release(performance.now(), true);
      if (tap) haptic("tap");
      if (open !== null) callbacks.current.onOpen(open, false);
      else kick();
    };
    const onCancel = (e: PointerEvent) => {
      if (!ours(e)) return;
      release(e.pointerId);
      letGo();
    };
    const offClaim = onClaim((id, who) => id === touch && who !== "wheel" && letGo());
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      offClaim();
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, []);

  // A mouse press on a title: a drag if it moves more than a few px, otherwise a click on that row. (The wheel captures
  // the pointer, so rows never see their own click; WheelMotion works out taps.) Touch goes through the window (above).
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const hit = e.target instanceof Element ? e.target.closest("[data-row]") : null;
    if (!hit) return;
    byHand();
    cancelAnimationFrame(loop.current);
    loop.current = 0;
    motion.current!.press(e.clientY, Number(hit.getAttribute("data-row")), performance.now(), e.clientX);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const m = motion.current!;
    if (e.pointerType !== "mouse" || m.mode !== "drag") return;
    m.move(e.clientY, performance.now(), e.clientX);
    setPos(m.pos);
    if (travelling(from.current, m.target, m.pos, m.count, true)) setSpun(true);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || motion.current!.mode !== "drag") return;
    const { open } = motion.current!.release(performance.now());
    if (open !== null) callbacks.current.onOpen(open, e.metaKey || e.ctrlKey);
    else kick();
  };
  const onPointerCancel = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    motion.current!.cancel(performance.now());
    kick();
  };

  // A random spin (the page's 🎲).
  const roll = () => {
    handTurn.current = false;
    motion.current!.roll(Math.random(), performance.now());
    // A spin always travels (several songs, however few songs there are): the bar fades until it lands.
    setSpun(true);
    kick();
  };
  const step = () => {
    handTurn.current = false;
    if (motion.current!.key("ArrowDown", performance.now())) kick();
  };
  const sweep = (way: "out" | "in", delay: number, tune: SweepTune, title: TitleTrack | null, reach?: number) => {
    const root = rootRef.current;
    // With less motion asked for, none: they fade with the page.
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
    const H = window.innerHeight;
    const centre = root.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.getBoundingClientRect();
    const mid = centre ? centre.top + centre.height / 2 : H / 2;
    const inView = [...root.querySelectorAll<HTMLElement>('[role="option"]:not([aria-selected="true"])')]
      .map((el) => ({ el, b: el.getBoundingClientRect() }))
      .filter(({ b }) => b.bottom > 0 && b.top < H);
    const rows = inView.map(({ b }): SweepRow => ({ top: b.top, bottom: b.bottom, side: b.top + b.height / 2 < mid ? -1 : 1 }));
    const { ms, at, shown } = sweepFrames(rows, way, H, tune, title, reach);
    if (!ms) return 0;
    const els = way === "out" ? carry(root, inView.map(({ el }) => el)) : inView.map(({ el }) => el);
    const anims = els.flatMap((el, i) => {
      // Its opacity as the wheel sets it, live (the page fading out or in doesn't fade it), times how much of it is seen
      // (a new order's fading in); held where it starts till `delay` is up (sweepKeyframes). The move apart, so the
      // compositor still runs it.
      const { move, seen } = sweepAnimation(at[i], ms, delay, shown[i]);
      const timing = { duration: delay + ms, easing: "linear", fill: way === "out" ? "forwards" : "backwards" } as const;
      return [el.animate(move, timing), el.animate(seen, timing)];
    });
    // The copies gone with them.
    if (way === "out") void Promise.allSettled(anims.map((a) => a.finished)).then(() => els[0]?.parentElement?.remove());
    return delay + ms;
  };
  useImperativeHandle(ref, () => ({ roll, step, sweep }));

  const id = useId();
  const ticks = useSwitchTicks();
  // The centred title's width, eased between the two rows nearest the centre as the wheel turns (the bar follows it).
  const below = Math.floor(pos);
  const widthAt = (k: number) => fitOf(k).width;
  const titleWidth = widthAt(below) + (widthAt(below + 1) - widthAt(below)) * (pos - below);
  const rows = [];
  for (let k = Math.floor(pos) - 12; k <= Math.ceil(pos) + 12; k++) {
    const look = rowLook(k - pos, { stepDeg: geo.stepDeg, falloff: settings.falloff, dim: settings.dim });
    if (!look.visible) continue;
    const song = wrap(k, count);
    const fit = fitOf(k);
    rows.push(
      <div
        key={k}
        id={`${id}-${k}`}
        role="option"
        aria-selected={k === centreRow}
        aria-setsize={count}
        aria-posinset={song + 1}
        data-row={k}
        onAuxClick={(e) => e.button === 1 && k === centreRow && callbacks.current.onOpen(song, true)}
        className="pointer-events-auto absolute top-1/2 left-1/2 cursor-pointer touch-none whitespace-nowrap leading-none text-white select-none"
        style={{
          fontSize: fit.size,
          // Cut short with an ellipsis, which needs overflow hidden: room above and below too, or the clip would also take
          // what reaches past the 1-line-high box (descenders go 0.11 em below it, Chinese characters too; accents above).
          // Both sides alike, so the text stays where it is.
          ...(fit.clip ? { maxWidth: geo.maxText, overflow: "hidden", textOverflow: "ellipsis", paddingBlock: "0.25em" } : {}),
          // Faded with the page too (globals.css --page-fade), each row by itself (--row-o); while it sweeps, the page's fade
          // set aside and its own fading in (--sweep-page, --sweep-o: sweep.ts sweepAnimation).
          opacity: `calc(max(var(--page-fade, 1), var(--sweep-page, 0)) * var(--row-o) * var(--sweep-o, 1))`,
          ...({ "--row-o": look.opacity } as React.CSSProperties),
          // The focused song gets focusGap × text more room above and below; the rest keep their spacing. The text is the
          // bar's (barText, not Title size's): the room keeps the bar clear, growing with it on wide screens. The push is
          // made in the row's own depth on the drum, so it's scaled up to undo the perspective (3 × radius).
          transform: `translate(-50%, calc(-50% + ${focusGap(k - pos, settings.focusGap * barText(geo, settings)) * (1 + (1 - Math.cos((look.angleDeg * Math.PI) / 180)) / 3)}px)) translateZ(${-geo.radius}px) rotateX(${-look.angleDeg}deg) translateZ(${geo.radius}px) scale(${look.scale})`,
          backfaceVisibility: "hidden",
        }}
      >
        <TitleWords text={titles[song]} cjkMedium />
        {ticks && <SwitchTick />}
      </div>,
    );
  }

  return (
    <div
      ref={rootRef}
      role="listbox"
      aria-label="Songs"
      tabIndex={0}
      aria-activedescendant={`${id}-${centreRow}`}
      data-backdrop-ui
      // Not a control to the fog: a press held still on it wipes (backdrops/variants.tsx), and the wheel lets go.
      data-wheel
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={handleKey}
      className="pointer-events-none relative w-full font-serif outline-none"
      style={{ height: Math.min(2 * geo.radius, view.h || 900), perspective: geo.radius * 3 }}
    >
      {/* The bar's glass goes under the titles (the centred one sits on it, sharp), the bar itself over them. */}
      {bar && <SearchBarGlass look={bar.look} size={geo.centerSize} text={barText(geo, settings)} titleWidth={titleWidth} compact={compact} hidden={spun} />}
      {rows}
      {bar && (
        <SearchBar
          look={bar.look}
          sort={bar.sort}
          onSort={bar.onSort}
          size={geo.centerSize}
          text={barText(geo, settings)}
          titleWidth={titleWidth}
          compact={compact}
          hidden={spun}
          onGo={(newTab) => callbacks.current.onOpen(motion.current!.chosen(), newTab)}
        />
      )}
    </div>
  );
}
