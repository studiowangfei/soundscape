/**
 * The app's name on the landing page, wiped out of the fog (the user's, 2026-12-02): "soundscape" set in the site's
 * sans, medium, lightly tracked, and cleared out of the mist letter by letter so the crisp cover
 * shows through, the fog never coming back over it (backdrops/variants.tsx wordmarkWriting draws it), with nothing
 * round the letters (no lighter fog or rim: the user wants it subtle). Bigger than the printed name it replaces (15px,
 * or 11 on phones) so the cleared letters read. Where it goes, as the printed one went (the Figma's Desktop 263:13,
 * Mobile 281:30): the top left corner, 36px in, on desktops and tablets; centred at the top, 24px down, on phones; clear
 * of a notch either way. Pure, so it's tested in Node.
 */
export const WORDMARK = {
  text: "soundscape",
  /** CSS px: on desktops and tablets, and on phones (globals.css's `phone`: narrow, or 500px tall at most). The user's,
   * 2026-12-02, as are the weight and the tracking. */
  size: 28,
  phoneSize: 20,
  /** Medium (bold looked too thick). */
  weight: 500,
  /** Letter spacing, in ems (the printed name had 0.3). */
  tracking: 0.1,
  /** No droplets on the name or this far round its letters' box, in ems (the user's, 2026-12-02). */
  clear: 0.3,
};

/** Where the name takes its phone place and size: globals.css's `phone` (narrow, or 500px tall at most). */
export const WORDMARK_PHONE = "(max-width: 639px), (max-height: 500px)";

/** The site's sans (globals.css --font-sans, less its CJK face), as a canvas can name it. */
export const WORDMARK_FAMILY = `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", system-ui, sans-serif`;

/**
 * Where the name's letters start, CSS px from the window's top left: `x` its left end, `top` the top of its tallest
 * letters. `width`: the name's width as set (tracking and all); `safe`: the window's safe-area insets (a notch, the
 * status bar).
 */
export function wordmarkSpot(o: { W: number; phone: boolean; width: number; safe: { top: number; left: number } }) {
  if (o.phone) return { x: (o.W - o.width) / 2, top: Math.max(24, o.safe.top) };
  return { x: Math.max(36, o.safe.left + 8), top: Math.max(36, o.safe.top + 8) };
}

/** Whether a droplet (its middle and radii as fractions of a pane `size` px a side) reaches into `zone` (pane px). */
export function touchesZone(d: { x: number; y: number; rx: number; ry: number }, size: number, zone: { x0: number; y0: number; x1: number; y1: number }) {
  return (d.x + d.rx) * size > zone.x0 && (d.x - d.rx) * size < zone.x1 && (d.y + d.ry) * size > zone.y0 && (d.y - d.ry) * size < zone.y1;
}

/** A point in the window (CSS px) on a fog pane laid at `pane.x`, `pane.y` (CSS px), `pane.k` of its px to a CSS px. */
export const onPane = (x: number, y: number, pane: { x: number; y: number; k: number }) => [(x - pane.x) * pane.k, (y - pane.y) * pane.k] as const;
