/**
 * The song page's glass (the cards, the player and the open card), tuned in Tune → Glass and remembered in this
 * browser. By default it's Clear glass, the iPhone app's: Apple's Clear Liquid Glass under black 25% (ios/Soundscape/Glass/
 * CardGlass.swift), matched by eye and by measure to the app's screenshots on 2026-11-27 (snapshots/iOS 27 glass build):
 * nearly as clear as no glass, a hairline rim catching the light top and bottom; then tuned by the user (2026-11-28) to
 * more blur and colour, nothing darkened, a lighter haze and a fainter rim (fainter still, 2026-12-01). Switched off, it's our Liquid Glass, a
 * frosted lens; and then the cards can instead take Canvas UI's glass (canvasui.dev's hero cards): plain CSS, a backdrop blur under a
 * black tint with a hairline white border; no lens, no rim light, no shadow. Theirs sits over a bright photo, ours over
 * a dimmed cover, so it can also lift (brighten) and saturate what it blurs, and its tint can go light. Pure, so it's
 * tested in Node; the React side is in Glass.tsx.
 */
import { defaults, type Param, type Params } from "../backdrops/params";
import { EDGE_SHAPES, LENS_POWER, type EdgeShape } from "./map";

export const GLASS_STORE = "soundscape.glass";

/**
 * An inline script for <head>: marks Chromium (<html class="svg-glass">) before the first paint. Only Chromium runs SVG
 * filters on the backdrop, which the refraction needs; elsewhere the glass is frost alone. Touch screens (Android
 * phones) get frost too: refracting every card's backdrop as the row scrolls is heavy for a phone, and this way
 * phones look alike whatever their browser.
 */
export const glassBoot = () =>
  `try{var b=navigator.userAgentData&&navigator.userAgentData.brands;if(b&&!matchMedia("(pointer: coarse)").matches&&b.some(function(x){return /Chrom|Edge|Opera|Brave/.test(x.brand)}))document.documentElement.classList.add("svg-glass")}catch(e){}`;

/**
 * Whether the page runs the SVG glass (glassBoot marked it). Only then is a pane's refraction map of any use: elsewhere
 * (Safari, phones) drawing one was wasted work, done each time a card opened at a size not drawn before, just as it
 * started to grow (12–24 ms on a phone-speed CPU, 2026-12-16).
 */
export const svgGlassOn = (root: { classList: { contains(name: string): boolean } } | null = typeof document === "undefined" ? null : document.documentElement): boolean =>
  !!root?.classList.contains("svg-glass");

export const GLASS_PARAMS: Param[] = [
  // Clear glass, the app's (the tiles, the open card and the player alike). Measured against the app's screenshots: what's
  // behind comes through nearly as it is, its droplets and specks still there, only its range pressed in a little:
  // brights a touch darker, darks a touch lighter (Apple's Clear glass veils what it shows in white, and the app's black
  // 25% takes the brights back down): darkened, then a faint white haze. The open card, a far bigger pane, blurs more
  // (as Apple's glass does). Its light is a hairline rim, bright along the top and bottom and round the corners, faint
  // down the sides, with a soft glow just inside (GlassEdge). On desktop Chromium the lens (Refraction, Edge width,
  // Edge shape) still bends the rim. The values are the user's (2026-11-28; rim 0.1 on 2026-12-01); those matched to the app were blur 2,
  // hover 10, saturation 1, darken 0.86, haze 0.03, rim 0.65 and glow 0.14, with Edge width 30.
  { key: "clear", label: "Clear glass (iOS 27)", min: 0, max: 1, step: 1, value: 1 },
  { key: "clearBlur", label: "Blur", min: 0, max: 16, step: 0.25, value: 12, unit: "px", when: "clear" }, // the user's (2026-12-03; was 6)
  // Under the pointer (where there is one) a tile frosts over, easing in and out with its hover.
  { key: "clearHoverBlur", label: "Blur on hover", min: 0, max: 24, step: 0.25, value: 24, unit: "px", when: "clear" },
  // And lightens, its haze going whiter by this much: blur alone, even at its most, didn't show the hover enough (the
  // user's, 2026-12-04; it had gone 0.035 whiter).
  { key: "clearHoverLight", label: "Lighten on hover", min: 0, max: 0.4, step: 0.005, value: 0.2, when: "clear" }, // the user's (2026-12-09; 0.15 on 2026-12-04, 0.12 before)
  // How long a hover takes to come on and go off (the blur, the fill, the rim, a tile's lift; the search bar's circles
  // and title too), on CSS's ease: 600 ms, smoother and longer than the 320 ms (420 for the lift) it was (the user's,
  // 2026-12-04).
  { key: "hoverMs", label: "Hover transition", min: 150, max: 1500, step: 10, value: 400, unit: "ms" }, // the user's (2026-12-04; was 600)
  { key: "clearOpenBlur", label: "Blur on the open card", min: 0, max: 24, step: 0.25, value: 12, unit: "px", when: "clear" }, // the user's (2026-12-03; 10 on 2026-12-02, 6 before)
  { key: "clearSaturate", label: "Saturation", min: 0.5, max: 1.5, step: 0.05, value: 1.5, unit: "×", when: "clear" },
  { key: "clearDim", label: "Darken behind", min: 0.5, max: 1.2, step: 0.01, value: 0.75, unit: "×", when: "clear" }, // the user's (2026-12-04; 0.8 on 2026-12-03, 1 before)
  // Black below zero, white above (as Fill below): over the darkened backdrop.
  { key: "clearTint", label: "Haze (dark – light)", min: -0.5, max: 0.3, step: 0.005, value: 0.2, when: "clear" }, // the user's (2026-12-09; 0.15 on 2026-12-04, 0.14 on 2026-12-03, 0.1 before)
  { key: "clearRim", label: "Rim light", min: 0, max: 1, step: 0.05, value: 0.1, when: "clear" }, // the user's (2026-12-04; none on 2026-12-03, 0.2 on 2026-12-02, 0.1 before)
  { key: "clearGlow", label: "Glow inside the rim", min: 0, max: 0.5, step: 0.01, value: 0.05, when: "clear" }, // the user's (2026-12-10; none from 2026-12-02, 0.1 before)
  // Canvas UI's glass on the cards (the tiles and the open card; the player keeps Liquid Glass). Its own values are
  // Tailwind's backdrop-blur-md (12px), bg-black/25 and border-white/10, nothing lifted or saturated (lift 1, saturation
  // 1, tint -0.25): over our dimmed cover that's near black, so it starts lifted, more saturated and lightly white.
  { key: "canvas", label: "Canvas UI glass on cards", min: 0, max: 1, step: 1, value: 0, when: "!clear" },
  { key: "canvasBlur", label: "Blur", min: 0, max: 40, step: 0.5, value: 12, unit: "px", when: "canvas,!clear" },
  // Brightens what the glass blurs: their cards sit over a bright photo, ours over a dimmed cover.
  { key: "canvasLift", label: "Lift (brighten behind)", min: 1, max: 4, step: 0.05, value: 2, unit: "×", when: "canvas,!clear" },
  { key: "canvasSaturate", label: "Saturation", min: 0.5, max: 2.5, step: 0.05, value: 1, unit: "×", when: "canvas,!clear" },
  // Black below zero, white above (as Fill below).
  { key: "canvasFill", label: "Tint (dark – light)", min: -0.8, max: 0.5, step: 0.01, value: 0.1, when: "canvas,!clear" },
  { key: "canvasBorder", label: "Border (white)", min: 0, max: 0.5, step: 0.01, value: 0.1, when: "canvas,!clear" },
  // The bend at the rim, in half Edge widths (the same at the rim whatever the Edge shape). With the soft shape 1 bends
  // the rim as far as it goes before the view folds over (see map.ts); above that, a mirrored sliver. The squircle
  // folds from about 0.4.
  { key: "refraction", label: "Refraction", min: 0, max: 1.6, step: 0.05, value: 1.6 },
  // How far in from the rim the bend reaches; it builds gradually over all of it (map.ts), so wide is smooth.
  { key: "edge", label: "Edge width", min: 6, max: 120, step: 1, value: 40, unit: "px" },
  // How the bend falls off across the edge (map.ts): Soft, ours, gently over all of it; Squircle, from the
  // @zakisheriff/liquid-glass library, nearly all of it at the rim (at Edge width 16, its own cards' edge).
  { key: "edgeShape", label: "Edge shape", min: 0, max: EDGE_SHAPES.length - 1, step: 1, value: 0, options: ["Soft", "Squircle"] },
  { key: "frost", label: "Frost", min: 0, max: 30, step: 0.5, value: 3, unit: "px", when: "!clear" },
  { key: "glow", label: "Edge glow", min: 0, max: 1, step: 0.05, value: 0.3, when: "!clear" },
  { key: "light", label: "Edge light", min: 0, max: 1, step: 0.05, value: 0.4, when: "!clear" },
  { key: "dispersion", label: "Dispersion", min: 0, max: 0.3, step: 0.01, value: 0, when: "!clear" },
  { key: "fill", label: "Fill (dark – light)", min: -0.6, max: 0.3, step: 0.01, value: 0.05, when: "!clear" },
  { key: "vibrancy", label: "Vibrancy", min: 0.5, max: 2.5, step: 0.05, value: 1.5, when: "!clear" },
  { key: "shade", label: "Shade bright backdrops", min: 0, max: 1, step: 0.05, value: 0, when: "!clear" },
  { key: "dim", label: "Dim behind an open card", min: 0, max: 0.9, step: 0.05, value: 0.7 },
  { key: "blurBehind", label: "Blur behind an open card", min: 0, max: 24, step: 0.5, value: 12, unit: "px" }, // the user's (2026-12-04; 8 on 2026-12-02, 6 before)
  // More frost and a fuller fill on the open card: less of the page shows through it.
  { key: "openOpacity", label: "Open card opacity", min: 0, max: 1, step: 0.05, value: 0.8, when: "!clear" },
];

export const glassDefaults = (): Params => defaults(GLASS_PARAMS);

/** What's saved, made safe: known settings that are numbers, clamped to their sliders; defaults for the rest. */
export function readGlass(saved: unknown): Params {
  const out = glassDefaults();
  if (typeof saved !== "object" || saved === null) return out;
  for (const p of GLASS_PARAMS) {
    const v = (saved as Record<string, unknown>)[p.key];
    if (typeof v === "number" && Number.isFinite(v)) out[p.key] = Math.min(p.max, Math.max(p.min, v));
  }
  return out;
}

/** What's saved: only what differs from the defaults, so later changes to the defaults still reach you. */
export function glassToSave(s: Params): Params {
  const base = glassDefaults();
  return Object.fromEntries(Object.entries(s).filter(([k, v]) => k in base && v !== base[k]));
}

export type GlassKind = "card" | "expanded" | "player";

/**
 * One pane's glass: corner radius, bezel width, its shape and the most the bezel bends the view (px), frost (px), edge glow,
 * rim light, dispersion (how far apart red and blue bend), fill, vibrancy and shade (see shadeCurve). `clear`: Clear glass,
 * the app's, its rim drawn its own way (GlassEdge). `canvas`: Canvas
 * UI's glass instead, its frost a plain CSS blur, brightened by `lift`, and a border (`ring`, its white's opacity) in
 * place of the rim light. Clear glass darkens by `lift` (below 1), its fill then a faint white haze.
 */
export type GlassLook = {
  radius: number;
  bezel: number;
  /** How the bend falls off across the bezel (map.ts). */
  shape: EdgeShape;
  refraction: number;
  frost: number;
  glow: number;
  light: number;
  dispersion: number;
  fill: number;
  vibrancy: number;
  shade: number;
  canvas: boolean;
  lift: number;
  ring: number;
  /** Clear glass: its rim (GlassEdge) a hairline lit top and bottom, `light` bright, with a glow `inner` strong inside. */
  clear: boolean;
  inner: number;
  /** The frost under the pointer (a tile's hover); the frost itself where it doesn't change. */
  hoverFrost: number;
  /** The fill under the pointer (fillColor); the fill itself where it doesn't change. */
  hoverFill: number;
  /** How long the hover takes to come on and go off, ms (as --hover-ms, for globals.css). */
  hoverMs: number;
};

/** How far the preview player's cover sits from the bar's edges (left, top and bottom alike). */
export const PLAYER_INSET = 10;
/** The preview player's height: its 48px cover with the inset above and below. */
export const PLAYER_HEIGHT = 48 + 2 * PLAYER_INSET;

// The open card is big and floats over an already blurred page: a wider edge and a lighter fill (as in the design);
// its frost and fill grow with Open card opacity (below). The player is slim: a narrower edge, at most half its height.
const KINDS: Record<GlassKind, { radius: number; bezel: number; frost: number; fill: number }> = {
  card: { radius: 24, bezel: 1, frost: 1, fill: 0 },
  expanded: { radius: 24, bezel: 1.5, frost: 0.3, fill: 0.03 },
  player: { radius: 16, bezel: 0.6, frost: 1, fill: 0 },
};

export function glassLook(kind: GlassKind, s: Params): GlassLook {
  const k = KINDS[kind];
  const bezel = Math.min(kind === "player" ? PLAYER_HEIGHT / 2 : Infinity, Math.round(s.edge * k.bezel));
  const lens = { radius: k.radius, bezel, shape: EDGE_SHAPES[Math.round(s.edgeShape)] ?? "soft", refraction: (s.refraction * bezel) / LENS_POWER };
  // Clear glass: every pane the same, as in the app, but for the open card's heavier blur; the lens, where there is one,
  // is each pane's own.
  if (s.clear)
    return { ...lens, frost: kind === "expanded" ? s.clearOpenBlur : s.clearBlur, glow: 0, light: s.clearRim, dispersion: 0, fill: s.clearTint, vibrancy: s.clearSaturate, shade: 0, canvas: false, lift: s.clearDim, ring: 0, clear: true, inner: s.clearGlow, hoverFrost: kind === "expanded" ? s.clearOpenBlur : kind === "card" ? s.clearHoverBlur : s.clearBlur, hoverFill: kind === "card" ? s.clearTint + s.clearHoverLight : s.clearTint, hoverMs: s.hoverMs };
  // The open card is the same as its tile here, so it grows out of it with nothing changing on the way.
  if (s.canvas && kind !== "player")
    return { radius: k.radius, bezel: 0, shape: "soft", refraction: 0, frost: s.canvasBlur, glow: 0, light: 0, dispersion: 0, fill: s.canvasFill, vibrancy: s.canvasSaturate, shade: 0, canvas: true, lift: s.canvasLift, ring: s.canvasBorder, clear: false, inner: 0, hoverFrost: s.canvasBlur, hoverFill: s.canvasFill + 0.035, hoverMs: s.hoverMs };
  const frost = s.frost * k.frost + (kind === "expanded" ? 14 * s.openOpacity : 0);
  const fill = s.fill + k.fill + (kind === "expanded" ? 0.1 * s.openOpacity : 0);
  return {
    ...lens,
    frost,
    glow: s.glow,
    light: s.light,
    dispersion: s.dispersion,
    fill,
    vibrancy: s.vibrancy,
    shade: s.shade,
    canvas: false,
    lift: 1,
    ring: 0,
    clear: false,
    inner: 0,
    hoverFrost: frost,
    hoverFill: fill + 0.035,
    hoverMs: s.hoverMs,
  };
}

/**
 * The pane's backdrop filter where it isn't refracted (Safari, touch screens: glassBoot). Clear glass is its blur,
 * colour and darkening alone, as the app's comes out; Canvas UI's, its blur brightened; our Liquid Glass frosts more heavily than
 * its lens does, to make up for the lens it doesn't have, and lowers brights by its shade.
 */
export function fallbackFilter(look: GlassLook): string {
  if (look.clear) return `blur(${look.frost.toFixed(2)}px) saturate(${look.vibrancy}) brightness(${look.lift})`;
  if (look.canvas) return `blur(${look.frost.toFixed(2)}px) brightness(${look.lift}) saturate(${look.vibrancy})`;
  return `blur(${(8 + look.frost * 2).toFixed(1)}px) saturate(${look.vibrancy}) brightness(${(1 - 0.3 * look.shade).toFixed(2)})`;
}

/**
 * The tone curve the glass puts on what's behind it, sampled at `samples` points over 0…1: x / (1 + a·x), which
 * leaves darks as they are and caps white at 1 − shade/2. Apple's glass does the same, so white text on it stays
 * readable over a bright cover.
 */
export function shadeCurve(shade: number, samples: number): number[] {
  const a = 1 / (1 - shade / 2) - 1;
  return Array.from({ length: samples }, (_, i) => {
    const x = i / (samples - 1);
    return x / (1 + a * x);
  });
}

/** The glass's fill: white above zero, black below. */
export const fillColor = (fill: number) => (fill >= 0 ? `rgba(255,255,255,${fill.toFixed(3)})` : `rgba(0,0,0,${(-fill).toFixed(3)})`);
