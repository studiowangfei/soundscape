/**
 * The site's icon buttons (the search bar's sort and arrow, a song page's close, an open video card's play), drawn one of
 * two ways, switched in Tune → Icons and remembered in this browser: as they are (Phosphor's outlines, half opaque; the
 * video's white disc), or as iOS 27 draws them, a round button of Liquid Glass with a white glyph (as the app's close
 * button is: ios/Soundscape/Song/SongPage.swift, `.buttonStyle(.glass)` in a circle). Pure, so it's tested in Node; the
 * React side is GlassIcon.tsx.
 */
import { defaults, type Param, type Params } from "./backdrops/params";
import { GLASS_PARAMS, glassLook, type GlassLook } from "./glass/settings";

export const ICON_STORE = "soundscape.icons";

/** On by default, as the user tuned it (2026-12-01). */
export const GLASS_ICONS_PARAM: Param = { key: "glassIcons", label: "Liquid Glass icons (iOS 27)", min: 0, max: 1, step: 1, value: 1 };

/** Only a saved "outline" brings the current icons back. */
export const readGlassIcons = (saved: unknown): boolean => saved !== "outline";
export const glassIconsToSave = (on: boolean) => (on ? "glass" : "outline");

/**
 * The glyphs, our own, drawn in the manner of SF Symbols (which may only be used on Apple's platforms), in a box that is
 * the button. Measured on the app's screenshot (snapshots/iOS 27 glass build): its 46 pt button's xmark spans 0.29 of
 * it, stroked 0.04 of it with round ends; the others are drawn to the same weight and about the same size, as SF Symbols
 * draws arrow.right and line.3.horizontal.decrease a little wider than xmark. The play triangle is filled, its corners
 * rounded, a touch right of the middle so it looks centred. Back and Share (the song page's top, song-top.ts) are iOS's
 * chevron.left and square.and.arrow.up: the chevron a little taller than xmark, a touch left of the middle; the tray's
 * corners rounded, the arrow rising out of its open top, the two together taller than xmark, as on the Figma's buttons.
 */
export const GLYPH_BOX = 48;
export const GLYPH_STROKE = 1.9;
export const GLYPHS = {
  close: "M17 17L31 31M31 17L17 31",
  arrow: "M16 24H32M25.5 17.5L32 24L25.5 30.5",
  sort: "M15.5 18.5H32.5M18.5 24H29.5M21.5 29.5H26.5",
  play: "M20.5 17V31L32 24Z",
  back: "M27.5 16.5L20 24L27.5 31.5",
  share: "M20.5 21.5L19 21.5Q17 21.5 17 23.5L17 32Q17 34 19 34L29 34Q31 34 31 32L31 23.5Q31 21.5 29 21.5L27.5 21.5M24 13.5L24 27M20.5 17L24 13.5L27.5 17",
} as const;
export type Glyph = keyof typeof GLYPHS;
/** The play triangle's corners are rounded by stroking it this wide in its own colour. */
export const PLAY_ROUNDING = 3;

/** The app's close button, px (46 pt), the button the glyphs are measured on. */
export const GLYPH_REFERENCE = 46;

/**
 * How big to draw a glyph's box for a button `disc` px across: the button's own size from the app's 46 px up; below it,
 * the app's glyph still (SF Symbols keep a glyph's size whatever the button's, so a small button's glyph fills more of
 * it), but never more than 1.5× the button.
 */
export const glyphSize = (disc: number) => Math.max(disc, Math.min(GLYPH_REFERENCE, disc * 1.5));

/**
 * The part of the glyphs' box to show in an svg `frame` px across, the glyph drawn as for a box `size` px (glyphSize):
 * the whole box when the frame holds it; for a glyph drawn bigger than its button (a phone's 44 px circle's, at 46), the
 * box cropped round its middle to the button, so the svg is no bigger than the circle (what a page inspector shows) and
 * the glyph no smaller. The glyphs stay well inside (GLYPHS keep at least 12 of 48 clear on every side, strokes and all).
 */
export function glyphViewBox(size: number, frame: number): string {
  if (!(size > 0)) return `0 0 ${GLYPH_BOX} ${GLYPH_BOX}`; // its button not measured yet: drawn at nothing
  const shown = (GLYPH_BOX * Math.min(frame, size)) / size;
  const at = (GLYPH_BOX - shown) / 2;
  return `${+at.toFixed(4)} ${+at.toFixed(4)} ${+shown.toFixed(4)} ${+shown.toFixed(4)}`;
}

/**
 * The search bar's icons with Liquid Glass (Tune → Icons): in the bar, as iOS draws a search field's (white glyphs straight
 * on the bar's glass, which is then the sort menu's: the cards' glass and rim), or each in a circle of the cards' glass.
 * Their size in the bar (% of a circle's glyph) is for the first. Saved together in this browser (ICON_BAR_STORE).
 */
export const ICON_BAR_STORE = "soundscape.icons.bar";
export const BAR_PARAMS: Param[] = [
  // In circles, as the user tuned it (2026-12-01).
  { key: "barStyle", label: "Search bar icons", min: 0, max: 1, step: 1, value: 1, options: ["In the bar", "In circles"], radio: true, when: "glassIcons" },
  { key: "barGlyph", label: "Bar icon size", min: 80, max: 200, step: 5, value: 150, unit: "%", when: "glassIcons,!barStyle" },
];

/** Saves made before the bar's settings last changed (2026-12-01) keep only the style chosen. */
const BAR_VERSION = 2;

/** The bar's settings as saved: each a number in its range, else its default. */
export function readIconBar(saved: unknown): Params {
  const out = defaults(BAR_PARAMS);
  if (!saved || typeof saved !== "object") return out;
  const s = saved as Record<string, unknown>;
  for (const p of s.version === BAR_VERSION ? BAR_PARAMS : BAR_PARAMS.filter((q) => q.key === "barStyle")) {
    const v = s[p.key];
    if (typeof v === "number" && Number.isFinite(v) && v >= p.min && v <= p.max) out[p.key] = v;
  }
  return out;
}

/** What to save of the bar's settings: those changed from the defaults (so later default changes still reach you). */
export function iconBarToSave(values: Params): Params {
  const d = defaults(BAR_PARAMS);
  return { version: BAR_VERSION, ...Object.fromEntries(Object.entries(values).filter(([k, v]) => k in d && v !== d[k])) };
}

export const iconsInBar = (bar: Params) => bar.barStyle === 0;

/**
 * How big to draw a glyph's box for an icon in the bar, its button `size` px across: bigger than in a circle (Tune → Icons,
 * %), as SF Symbols set with text take the text's size, and the bar's title is display-sized.
 */
export const barGlyphSize = (size: number, bar: Params) => glyphSize(size) * (bar.barGlyph / 100);

/**
 * Tune → Search bar glass: the glass of the bar and, with circles, of its two circles. It's the cards' Clear glass as
 * tuned in this browser (Tune → Glass) with half its blur, a lighter haze and half its rim (BAR_GLASS, the user's, 2026-12-01), and
 * follows the rest of it; what's changed here is the bar's own (BAR_GLASS_STORE), and its Reset goes back to that. Frost is the haze over what's behind (dark – light); on desktop Chromium the lens
 * (Refraction, Edge width) bends what's behind round the rim, as on the cards.
 */
export const BAR_GLASS_STORE = "soundscape.icons.glass";
const BAR_GLASS_LABELS: Record<string, string> = {
  clearBlur: "Blur",
  clearTint: "Frost (haze, dark – light)",
  clearSaturate: "Saturation",
  clearDim: "Darken behind",
  refraction: "Refraction",
  edge: "Edge width (how far in it bends)",
  clearRim: "Rim light",
  clearGlow: "Glow inside the rim",
  clearHoverBlur: "Blur on hover (circles and title)",
  clearHoverLight: "Lighten on hover (circles and title)",
};
// Shown whatever the cards' glass is (their `when` is Tune → Glass's own).
export const BAR_GLASS_PARAMS: Param[] = Object.entries(BAR_GLASS_LABELS).map(([key, label]) => ({ ...GLASS_PARAMS.find((p) => p.key === key)!, label, when: undefined }));

// The user's (2026-12-04): darkened behind more than the cards (1.2), no glow (was 0.1, the glow the cards' had, kept on
// the bar when theirs went on 2026-12-02; kept off when the cards' came back at 0.05 on 2026-12-10), bending a narrower
// edge (20) and lightening more on hover; a faint rim, 0.1 (the user's, 2026-12-10; none from 2026-12-04, 0.05 before).
export const BAR_GLASS: Params = { clearBlur: 3, clearTint: 0.075, clearDim: 1.2, clearRim: 0.1, clearGlow: 0, edge: 20, clearHoverLight: 0.25 };

/** The bar's glass settings: the cards' (`card`) as BAR_GLASS changes them, with the bar's own as saved (`saved`), each kept to its slider. */
export function barGlassSettings(card: Params, saved: unknown): Params {
  const out = { ...card, ...BAR_GLASS };
  if (!saved || typeof saved !== "object") return out;
  for (const p of BAR_GLASS_PARAMS) {
    const v = (saved as Record<string, unknown>)[p.key];
    if (typeof v === "number" && Number.isFinite(v)) out[p.key] = Math.min(p.max, Math.max(p.min, v));
  }
  return out;
}

/** A pane of the bar's glass `height` px tall (the capsule, or a circle): Clear glass, its ends round, its bend at most half its height. */
export function barGlassLook(s: Params, height: number): GlassLook {
  return { ...glassLook("card", { ...s, clear: 1, edge: Math.min(s.edge, height / 2) }), radius: height / 2 };
}
