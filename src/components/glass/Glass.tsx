"use client";

import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { TuneSection } from "../backdrops/Backdrop";
import type { Params } from "../backdrops/params";
import { cubicBezier } from "../landing/sweep";
import { displacementMap, lensProfile, type EdgeShape } from "./map";
import { fallbackFilter, fillColor, GLASS_PARAMS, GLASS_STORE, glassDefaults, glassLook, glassToSave, readGlass, shadeCurve, svgGlassOn, type GlassKind, type GlassLook } from "./settings";

/**
 * Liquid Glass panes. A pane is any element with the `glass` class and the style from useGlass(): its backdrop runs
 * through an SVG filter (Chromium; see glassBoot) that bends the view towards the rounded edge like a lens (the map
 * from map.ts, in the edge shape set in Tune), building from the middle, then frosts it all evenly, lets it glow a little towards the rim
 * and lifts the colours. Other browsers get frost alone. Panes put the filter inside themselves and a GlassEdge (the light on the rim) last. No blend modes anywhere:
 * in Chrome they pull layers in front of the open card. With Canvas UI's glass on (Tune → Glass, cards only) a pane is
 * plain CSS in every browser instead: its backdrop blurred (and lifted, if set), under a tint, a hairline border for its
 * GlassEdge. Clear glass (the default, the app's) runs the same filter, its frost light and its glow left to its rim: a
 * hairline lit top and bottom with a soft glow inside, and no shadow.
 */

const DEFAULTS = glassDefaults();
const Settings = createContext<Params>(DEFAULTS);
export const GlassProvider = Settings.Provider;
export const useGlassSettings = () => useContext(Settings);

/**
 * The glass settings for a pane that may sit outside the song page: inside it, the page's own (live, as Tune → Glass
 * changes them); elsewhere (the landing page), the ones remembered in this browser, read when it first renders. Outside
 * a provider, client only.
 */
export function useGlassSettingsOrSaved(): Params {
  const page = useContext(Settings);
  const [saved] = useState(() => (page === DEFAULTS ? savedGlass() : DEFAULTS));
  return page === DEFAULTS ? saved : page;
}

/** The glass settings remembered in this browser (Tune → Glass), or the defaults. Client only. */
export function savedGlass(): Params {
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(GLASS_STORE) ?? "null");
  } catch {
    // Unreadable or blocked: the defaults.
  }
  return readGlass(saved);
}

/** Tune → Glass: the settings (remembered in this browser) and the Tune panel group that changes them. */
export function useGlassTune(): { settings: Params; section: TuneSection } {
  const [settings, setSettings] = useState<Params>(glassDefaults);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
  useEffect(() => setSettings(savedGlass()), []);
  const save = (next: Params) => {
    setSettings(next);
    try {
      localStorage.setItem(GLASS_STORE, JSON.stringify(glassToSave(next)));
    } catch {
      // Not remembered; fine.
    }
  };
  return {
    settings,
    section: { title: "Glass", specs: GLASS_PARAMS, values: settings, onParam: (key, v) => save({ ...settings, [key]: v }), onReset: () => save(glassDefaults()) },
  };
}

// The refraction maps, drawn once per pane size and edge shape (all the cards share one).
const profiles = new Map<EdgeShape, Float32Array>();
const profile = (shape: EdgeShape) => profiles.get(shape) ?? profiles.set(shape, lensProfile(256, shape)).get(shape)!;
const maps = new Map<string, string>();
function mapUrl(width: number, height: number, radius: number, bezel: number, shape: EdgeShape) {
  const key = `${width}x${height}/${radius}/${bezel}/${shape}`;
  let url = maps.get(key);
  if (!url) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")!.putImageData(new ImageData(displacementMap({ width, height, radius, bezel }, profile(shape)), width, height), 0, 0);
    url = canvas.toDataURL();
    maps.set(key, url);
  }
  return url;
}

/** The refraction eases in when a pane's map is first ready, rather than snapping on. */
const EASE_IN_MS = 450;

export type Glass = {
  /** The pane's ref callback: measures it (the filter is drawn to its exact size). */
  attach: (el: HTMLElement | null) => void;
  /** The pane's style: corner radius, fill and filter (as CSS variables the `glass` class reads). */
  style: CSSProperties;
  /** The pane's SVG filter; render it inside the pane. */
  filter: ReactNode;
  look: GlassLook;
  /** Sets frost, refraction (px) and fill directly, frame by frame (the open card's morph). */
  live: (v: { frost: number; refraction: number; fill: number }) => void;
  /** Eases the frost to `px` from wherever it is (a tile's hover); the pane keeps it in data-frost, for the open card. */
  frostTo: (px: number) => void;
};

/** How long the frost takes to ease in or out under the pointer (the hover's own transitions: globals.css). */
/** The hover's curve: CSS's `ease`, as globals.css eases the rest of it. */
const HOVER_EASE = cubicBezier(0.25, 0.1, 0.25, 1);

/**
 * A pane of the given kind (card, open card or player), sized to its element. `sync`: draw the refraction before the
 * first paint (the open card appears mid-animation, so it must have it from the first frame). `look`: its glass given
 * outright rather than from the kind and Tune → Glass (the landing's search bar). `quantize`: the refraction map is drawn
 * for widths in steps of this many px and stretched to the pane (a pane whose width moves all the time, the search bar
 * following the wheel, would otherwise draw a new map every frame; the round ends stretch by a few % at most).
 */
export function useGlass(kind: GlassKind, { sync = false, look: given, quantize = 0 }: { sync?: boolean; look?: GlassLook; quantize?: number } = {}): Glass {
  const settings = useContext(Settings);
  const look = given ?? glassLook(kind, settings);
  const id = `glass-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const el = useRef<HTMLElement | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const svgFilter = useRef<SVGFilterElement>(null);
  const frost = useRef<SVGFEGaussianBlurElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  const attach = useCallback((node: HTMLElement | null) => {
    observer.current?.disconnect();
    el.current = node;
    if (!node) return;
    const measure = () => {
      const w = Math.round(node.offsetWidth);
      const h = Math.round(node.offsetHeight);
      if (w > 0 && h > 0) setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
    };
    observer.current = new ResizeObserver(measure);
    observer.current.observe(node);
  }, []);

  // The open card measures itself before its first paint; the rest settle on the observer's first report.
  useLayoutEffect(() => {
    if (!sync || !el.current) return;
    const w = Math.round(el.current.offsetWidth);
    const h = Math.round(el.current.offsetHeight);
    if (w > 0 && h > 0) setSize({ w, h }); // before the first paint, so the first frame has the map
  }, [sync]);

  const mapWidth = size ? (quantize > 0 ? Math.max(quantize, Math.round(size.w / quantize) * quantize) : size.w) : 0;
  // Only the SVG glass refracts (desktop Chromium); elsewhere the map would go unused.
  const map = size && !look.canvas && svgGlassOn() ? mapUrl(mapWidth, size.h, look.radius, look.bezel, look.shape) : null;

  // Every displacement pass (three with dispersion: red, green and blue bend by slightly different amounts) takes the
  // bend times its own share, data-k.
  const bend = useCallback((px: number) => {
    for (const node of svgFilter.current?.querySelectorAll<SVGFEDisplacementMapElement>("feDisplacementMap") ?? []) {
      node.setAttribute("scale", (px * 2 * Number(node.dataset.k ?? 1)).toFixed(2));
    }
  }, []);

  // Ease the bend in the first time the map is there (a card's page load), unless this pane is driven live.
  const eased = useRef(false);
  useLayoutEffect(() => {
    if (!map || !svgFilter.current || eased.current || sync) return;
    eased.current = true;
    const target = look.refraction;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / EASE_IN_MS);
      bend(target * t * (2 - t));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    bend(0);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [map, look.refraction, sync, bend]);

  // Canvas UI's glass: a plain blur, then what it blurs brightened and saturated (both 1 at its own values).
  const canvas = look.canvas;
  const { lift: brighten, vibrancy: saturate } = look;
  const canvasFilter = useCallback((frost: number) => `blur(${frost.toFixed(2)}px) brightness(${brighten}) saturate(${saturate})`, [brighten, saturate]);
  const live = useCallback(
    (v: { frost: number; refraction: number; fill: number }) => {
      if (canvas) {
        el.current?.style.setProperty("--glass-filter", canvasFilter(v.frost));
        el.current?.style.setProperty("--glass-fallback", canvasFilter(v.frost));
      } else {
        frost.current?.setAttribute("stdDeviation", v.frost.toFixed(2));
        bend(v.refraction);
      }
      el.current?.style.setProperty("--glass-fill", fillColor(v.fill));
    },
    [bend, canvas, canvasFilter],
  );

  // The frost now, which a tile's hover eases: shown both ways, the SVG filter's blur and the plain CSS one.
  const frostNow = useRef(look.frost);
  useEffect(() => {
    frostNow.current = look.frost; // set in Tune: drawn by the filter and the style below
  }, [look.frost]);
  const setFrost = (px: number) => {
    frostNow.current = px;
    const node = el.current;
    if (!node) return;
    node.dataset.frost = px.toFixed(2);
    if (canvas) node.style.setProperty("--glass-filter", canvasFilter(px));
    else frost.current?.setAttribute("stdDeviation", px.toFixed(2));
    node.style.setProperty("--glass-fallback", canvas ? canvasFilter(px) : fallbackFilter({ ...look, frost: px }));
  };
  const tween = useRef(0);
  useEffect(() => () => cancelAnimationFrame(tween.current), []);
  const frostTo = (px: number) => {
    cancelAnimationFrame(tween.current);
    const from = frostNow.current;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / look.hoverMs);
      setFrost(from + (px - from) * HOVER_EASE(t)); // in step with the rest of the hover (globals.css --hover-ms)
      if (t < 1) tween.current = requestAnimationFrame(step);
    };
    if (Math.abs(px - from) > 0.01) tween.current = requestAnimationFrame(step);
  };

  const style = {
    borderRadius: look.radius,
    "--glass-fill": fillColor(look.fill),
    "--glass-fill-hover": fillColor(look.hoverFill),
    "--hover-ms": `${look.hoverMs}ms`,
    "--glass-fallback": fallbackFilter(look),
    "--glass-filter": canvas ? canvasFilter(look.frost) : `url(#${id})`,
    // Canvas UI's glass and Clear glass cast no shadow (the app's tiles and open card have none).
    ...((canvas || look.clear ? { "--glass-shadow": "none", "--glass-shadow-hover": "none" } : {}) as Record<string, string>),
  } as CSSProperties;

  // feDisplacementMap's scale is the full swing of the map's channels (0…255 → −½…+½ of it), so twice the bend.
  const scale = look.refraction * 2;
  const d = look.dispersion;
  const displacement = (k: number, result: string) => (
    <feDisplacementMap data-k={k} in="SourceGraphic" in2="map" scale={scale * k} xChannelSelector="R" yChannelSelector="G" result={result} />
  );
  const lift = 1 + look.glow;
  // The shade's curve, and Clear glass's darkening (lift; 1 for the Liquid Glass).
  const shade = shadeCurve(look.shade, 9)
    .map((v) => (v * look.lift).toFixed(4))
    .join(" ");
  // Bent first, then frosted all over: one even frost from rim to middle, so nothing marks where the bend begins.
  const filter = canvas ? null : (
    <svg aria-hidden="true" focusable="false" width="0" height="0" className="pointer-events-none absolute">
      <filter ref={svgFilter} id={id} colorInterpolationFilters="sRGB" {...(size ? { x: 0, y: 0, width: size.w, height: size.h, filterUnits: "userSpaceOnUse" } : {})}>
        {map && size ? (
          <>
            <feImage href={map} x="0" y="0" width={size.w} height={size.h} preserveAspectRatio="none" result="map" />
            {d > 0 ? (
              <>
                {/* Dispersion: red bends a little more than green, blue a little less; recombined channel by channel. */}
                {displacement(1 + d, "bentR")}
                {displacement(1, "bentG")}
                {displacement(1 - d, "bentB")}
                <feColorMatrix in="bentR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
                <feColorMatrix in="bentG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g" />
                <feColorMatrix in="bentB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b" />
                <feComposite in="r" in2="g" operator="arithmetic" k2="1" k3="1" result="rg" />
                <feComposite in="rg" in2="b" operator="arithmetic" k2="1" k3="1" result="bent" />
              </>
            ) : (
              displacement(1, "bent")
            )}
            <feGaussianBlur ref={frost} in="bent" stdDeviation={look.frost} edgeMode="duplicate" result="frosted" />
            {/* A glow that builds towards the rim, by the map's smooth bezel weight: light gathered in the thick of it. */}
            <feColorMatrix in="map" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0" result="edge" />
            <feComponentTransfer in="frosted" result="lit">
              <feFuncR type="linear" slope={lift} />
              <feFuncG type="linear" slope={lift} />
              <feFuncB type="linear" slope={lift} />
            </feComponentTransfer>
            <feComposite in="lit" in2="edge" operator="in" result="litEdge" />
            <feMerge result="glass">
              <feMergeNode in="frosted" />
              <feMergeNode in="litEdge" />
            </feMerge>
          </>
        ) : (
          <feGaussianBlur ref={frost} in="SourceGraphic" stdDeviation={look.frost} edgeMode="duplicate" result="glass" />
        )}
        <feColorMatrix in="glass" type="saturate" values={String(look.vibrancy)} result="vivid" />
        <feComponentTransfer in="vivid">
          <feFuncR type="table" tableValues={shade} />
          <feFuncG type="table" tableValues={shade} />
          <feFuncB type="table" tableValues={shade} />
        </feComponentTransfer>
      </filter>
    </svg>
  );

  return { attach, style, filter, look, live, frostTo };
}

/**
 * The light caught along the rim: brightest top left, a fainter catch bottom right; with Canvas UI's glass, a plain
 * hairline border; with Clear glass, a hairline lit along the top and bottom and round the corners, faint down the
 * sides, and a soft glow just inside it, top and bottom. Render it last in the pane.
 */
export function GlassEdge({ look }: { look: GlassLook }) {
  if (look.canvas) return <span aria-hidden className="glass-ring" style={{ "--ring": look.ring } as CSSProperties} />;
  if (look.clear) return <span aria-hidden className="glass-clear-edge" style={{ "--rim": look.light, "--inner": look.inner } as CSSProperties} />;
  return <span aria-hidden className="glass-edge" style={{ "--edge": look.light } as CSSProperties} />;
}
