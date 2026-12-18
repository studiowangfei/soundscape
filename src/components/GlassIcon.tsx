"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { TuneSection } from "./backdrops/Backdrop";
import { GlassEdge, useGlass, useGlassSettingsOrSaved } from "./glass/Glass";
import { fallbackFilter, fillColor, glassLook } from "./glass/settings";
import type { Params } from "./backdrops/params";
import { DRAWING } from "./icon";
import { onCapsule } from "./landing/settings";
import { ICON_GREY_PARAMS, ICON_GREY_STORE, iconGreyToSave, readIconGrey } from "./icon-grey";
import { BAR_GLASS_PARAMS, BAR_GLASS_STORE, BAR_PARAMS, barGlassLook, barGlassSettings, barGlyphSize, GLASS_ICONS_PARAM, GLYPH_STROKE, GLYPHS, glassIconsToSave, glyphSize, glyphViewBox, iconBarToSave, ICON_BAR_STORE, ICON_STORE, PLAY_ROUNDING, readGlassIcons, readIconBar, type Glyph } from "./icon-style";

// Tune → Icons, shared by every page and every icon that has the two styles (icon-style.ts): kept here once read, so a
// switch reaches all of them at once.
const CHANGED = "soundscape:icons";
let current: boolean | null = null;
function read(): boolean {
  if (current === null) {
    try {
      current = readGlassIcons(localStorage.getItem(ICON_STORE));
    } catch {
      current = readGlassIcons(null); // blocked storage: the default
    }
  }
  return current;
}
function subscribe(changed: () => void) {
  window.addEventListener(CHANGED, changed);
  return () => window.removeEventListener(CHANGED, changed);
}
function setGlassIcons(on: boolean) {
  current = on;
  try {
    localStorage.setItem(ICON_STORE, glassIconsToSave(on));
  } catch {
    // Not remembered; fine.
  }
  window.dispatchEvent(new Event(CHANGED));
}

// The search bar's icons with Liquid Glass (icon-style.ts BAR_PARAMS), the same way.
const BAR_DEFAULTS = readIconBar(null);
let bar: Params | null = null;
function readBar(): Params {
  if (bar === null) {
    try {
      bar = readIconBar(JSON.parse(localStorage.getItem(ICON_BAR_STORE) ?? "null"));
    } catch {
      bar = BAR_DEFAULTS;
    }
  }
  return bar;
}
function setBar(next: Params) {
  bar = next;
  try {
    localStorage.setItem(ICON_BAR_STORE, JSON.stringify(iconBarToSave(next)));
  } catch {
    // Not remembered; fine.
  }
  window.dispatchEvent(new Event(CHANGED));
}

// The grey icons of the few song pages too bright for white ones (icon-grey.ts: Tune → Icons), the same way.
const GREY_DEFAULTS = readIconGrey(null);
let grey: Params | null = null;
function readGreySaved(): Params {
  if (grey === null) {
    try {
      grey = readIconGrey(JSON.parse(localStorage.getItem(ICON_GREY_STORE) ?? "null"));
    } catch {
      grey = GREY_DEFAULTS;
    }
  }
  return grey;
}
function setGrey(next: Params) {
  grey = next;
  try {
    const save = iconGreyToSave(next);
    if (Object.keys(save).length) localStorage.setItem(ICON_GREY_STORE, JSON.stringify(save));
    else localStorage.removeItem(ICON_GREY_STORE);
  } catch {
    // Not remembered; fine.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** Whether the bright song pages' icons are grey, and which grey (Tune → Icons; icon-grey.ts). */
export function useIconGrey(): Params {
  return useSyncExternalStore(subscribe, readGreySaved, () => GREY_DEFAULTS);
}

// Tune → Search bar glass: the bar's own changes to the cards' glass (icon-style.ts BAR_GLASS_PARAMS), the same way.
const NO_CHANGES: Params = {};
let barGlass: Params | null = null;
function readBarGlass(): Params {
  if (barGlass === null) {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(BAR_GLASS_STORE) ?? "null");
      barGlass = saved && typeof saved === "object" ? (saved as Params) : NO_CHANGES;
    } catch {
      barGlass = NO_CHANGES;
    }
  }
  return barGlass;
}
function setBarGlass(next: Params) {
  barGlass = next;
  try {
    if (Object.keys(next).length) localStorage.setItem(BAR_GLASS_STORE, JSON.stringify(next));
    else localStorage.removeItem(BAR_GLASS_STORE);
  } catch {
    // Not remembered; fine.
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** The search bar's glass (Tune → Search bar glass): the cards' as tuned in this browser, with the bar's own changes. */
export function useBarGlass(): Params {
  const card = useGlassSettingsOrSaved();
  const changes = useSyncExternalStore(subscribe, readBarGlass, () => NO_CHANGES);
  return useMemo(() => barGlassSettings(card, changes), [card, changes]);
}

/** The Tune panel's "Search bar glass" group; its Reset goes back to the bar's defaults (icon-style.ts BAR_GLASS). */
export function useBarGlassTune(): TuneSection {
  const values = useBarGlass();
  return { title: "Search bar glass", specs: BAR_GLASS_PARAMS, values, onParam: (key, v) => setBarGlass({ ...readBarGlass(), [key]: v }), onReset: () => setBarGlass({}) };
}

/** Whether the icons are Liquid Glass (Tune → Icons). The server, and the first render in the browser, have the default. */
export function useGlassIcons(): boolean {
  return useSyncExternalStore(subscribe, read, () => GLASS_ICONS_DEFAULT);
}
const GLASS_ICONS_DEFAULT = readGlassIcons(null);

/** How the search bar's Liquid Glass icons are drawn (Tune → Icons: in the bar or in circles; their size in the bar). */
export function useIconBar(): Params {
  return useSyncExternalStore(subscribe, readBar, () => BAR_DEFAULTS);
}

/** The Tune panel's "Icons" group: the switch between the current icons and Liquid Glass ones, how the search bar's are
 * drawn, and the grey of the few song pages too bright for white icons (icon-grey.ts). */
export function useIconsTune(): { glass: boolean; section: TuneSection } {
  const glass = useGlassIcons();
  const barValues = useIconBar();
  const greyValues = useIconGrey();
  return {
    glass,
    section: {
      title: "Icons",
      specs: [GLASS_ICONS_PARAM, ...BAR_PARAMS, ...ICON_GREY_PARAMS],
      values: { glassIcons: glass ? 1 : 0, ...barValues, ...greyValues },
      onParam: (key, v) =>
        key === GLASS_ICONS_PARAM.key ? setGlassIcons(v === 1) : key in GREY_DEFAULTS ? setGrey({ ...readGreySaved(), [key]: v }) : setBar({ ...readBar(), [key]: v }),
      onReset: () => {
        setBar(BAR_DEFAULTS);
        setGrey(GREY_DEFAULTS);
      },
    },
  };
}

/**
 * A glyph (icon-style.ts GLYPHS) in its box, `size` px, centred, in the text colour; in an svg `frame` px across if
 * that's smaller (its button's circle: glyphViewBox), the glyph drawn the same.
 */
export function GlyphSvg({ glyph, size, frame = size }: { glyph: Glyph; size: number; frame?: number }) {
  const shown = Math.min(frame, size);
  return (
    <svg viewBox={glyphViewBox(size, shown)} className="absolute top-1/2 left-1/2" style={{ width: shown, height: shown, translate: "-50% -50%" }} aria-hidden>
      {glyph === "play" ? (
        <path d={GLYPHS.play} fill="currentColor" stroke="currentColor" strokeWidth={PLAY_ROUNDING} strokeLinejoin="round" />
      ) : (
        <path d={GLYPHS[glyph]} fill="none" stroke="currentColor" strokeWidth={GLYPH_STROKE} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

/**
 * A search bar icon straight on the bar's glass, as iOS draws a search field's (Tune → Icons: in the bar): the glyph in the
 * button's colour (white), bigger than in a circle (barGlyphSize), centred in its button's `size` px box; a faint round
 * light under it while it's pointed at or `on` (what it opens is open), as the sort menu lights its rows, swelling a
 * little under a press (globals.css .bar-glyph).
 */
export function BarGlyph({ glyph, size, on = false }: { glyph: Glyph; size: number; on?: boolean }) {
  const drawn = barGlyphSize(size, useIconBar());
  return (
    <span aria-hidden data-on={on || undefined} className="bar-glyph pointer-events-none absolute top-1/2 left-1/2 rounded-full" style={{ width: size, height: size, translate: "-50% -50%" }}>
      <GlyphSvg glyph={glyph} size={drawn} />
    </span>
  );
}

/**
 * A Liquid Glass icon: a disc `size` px across centred in its button, in the cards' glass (Tune → Glass, as plain CSS:
 * GlassEdge's rim, no shadow), its glyph in the button's text colour, as big as the app's on a small button (glyphSize). It lights up as a hovered card
 * does while the button is pointed at, or `on` (what it opens is open), and swells a little under a press (globals.css
 * .glass-disc). The button keeps its size, target and label; the disc is only drawn.
 */
export function GlassIcon({ glyph, size, on = false }: { glyph: Glyph; size: number; on?: boolean }) {
  const look = glassLook("card", useGlassSettingsOrSaved());
  return (
    <span
      aria-hidden
      data-on={on || undefined}
      className="glass-plain glass-disc pointer-events-none absolute top-1/2 left-1/2 rounded-full"
      style={
        {
          width: size,
          height: size,
          translate: "-50% -50%",
          "--glass-fill": fillColor(look.fill),
          "--glass-fill-hover": fillColor(look.hoverFill),
          "--hover-ms": `${look.hoverMs}ms`,
          "--glass-fallback": fallbackFilter(look),
          "--glass-fallback-hover": fallbackFilter({ ...look, frost: look.hoverFrost }),
        } as CSSProperties
      }
    >
      <GlyphSvg glyph={glyph} size={glyphSize(size)} />
      <GlassEdge look={look} />
    </span>
  );
}

/**
 * A pane of the search bar's glass (Tune → Search bar glass), `height` px tall with round ends: the bar, the capsule round
 * the title, or one of the circles. Real glass, as the cards' (useGlass: the lens on desktop Chromium, frost elsewhere),
 * its rim (GlassEdge) over what's in it. `className` and `style` place and size it; `quantize`, for a pane whose width
 * keeps moving (useGlass). With `disc` it lights up under the pointer, or `on` (what it opens is open), and swells a
 * little under a press, as the Liquid Glass icons do (globals.css .glass-disc). `hover`: it lights up as they do while a
 * mouse is over its shape, for a pane the pointer can't reach (the title's capsule, under the wheel's titles), unless
 * `hover` is false; its `style` then carries its own transitions (globals.css .glass-pane-hover).
 */
export function BarPane({ height, className = "", style, quantize, disc = false, on = false, hover, children }: { height: number; className?: string; style?: CSSProperties; quantize?: number; disc?: boolean; on?: boolean; hover?: boolean; children?: ReactNode }) {
  const look = barGlassLook(useBarGlass(), height);
  const { attach, style: glassStyle, filter } = useGlass("card", { look, quantize });
  const node = useRef<HTMLElement | null>(null);
  const ref = useCallback(
    (el: HTMLElement | null) => {
      node.current = el;
      attach(el);
    },
    [attach],
  );
  // Lit while a mouse is over its shape (where it is now: it moves and resizes with the wheel), and never while it's off.
  useEffect(() => {
    const el = node.current;
    if (!el || !hover) {
      if (el) delete el.dataset.hover;
      return;
    }
    const move = (e: PointerEvent) => {
      const b = el.getBoundingClientRect();
      if (e.pointerType === "mouse" && onCapsule(b, e.clientX, e.clientY)) el.dataset.hover = "";
      else delete el.dataset.hover;
    };
    const out = (e: PointerEvent) => !e.relatedTarget && delete el.dataset.hover;
    window.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerout", out);
    return () => {
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerout", out);
      delete el.dataset.hover;
    };
  }, [hover]);
  return (
    <span
      ref={ref}
      aria-hidden
      data-on={on || undefined}
      className={`glass ${disc ? "glass-disc" : ""} ${hover === undefined ? "" : "glass-pane-hover"} ${className}`}
      style={{ ...glassStyle, "--glass-fallback-hover": fallbackFilter({ ...look, frost: look.hoverFrost }), ...style } as CSSProperties}
    >
      {filter}
      {children}
      <GlassEdge look={look} />
    </span>
  );
}

/**
 * A top button's drawing, centred in its box (`box` px): with Tune → Icons' Liquid Glass a circle of the search bar's
 * glass `disc` px across with the glyph on it (lit, swelling under a press: globals.css .glass-disc, so it must be the
 * button's own child); else the glyph in a ring as the outline icons' (13/16 of the box), in the icon colour. The song
 * page's corners (SongView), and an open card's Share (share/CardShareButton.tsx), which is drawn as the corner's.
 */
export function CornerIcon({ glyph, disc, box }: { glyph: Glyph; disc: number | null; box: number }) {
  if (disc)
    return (
      <BarPane height={disc} disc className="absolute top-1/2 left-1/2" style={{ width: disc, height: disc, translate: "-50% -50%", opacity: "var(--icon-in, 1)" }}>
        <GlyphSvg glyph={glyph} size={glyphSize(disc)} frame={disc} />
      </BarPane>
    );
  return (
    <span aria-hidden className="absolute inset-0 grid place-items-center" style={{ opacity: "var(--icon-in, 1)" }}>
      <span className="absolute inset-[9.375%] rounded-full border-[1.5px] border-current" />
      <GlyphSvg glyph={glyph} size={glyphSize(box * DRAWING)} frame={box * DRAWING} />
    </span>
  );
}
