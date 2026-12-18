/**
 * The landing page's own Tune settings (Fog without the writing, the Wheel and its Search bar), saved apart from the
 * song pages' and seeded on the first visit from the Fog settings tuned there.
 */
import { useEffect, useState } from "react";
import { defaults, PARAMS, SEARCH_BAR_PARAMS, WHEEL_PARAMS, type Param, type Params } from "../backdrops/params";
import type { LoadedArt, Song } from "../backdrops/art";
import { WINDOW_SEED } from "../backdrops/fog-render";
import { landingLayout } from "../backdrops/cover-swap-trial";
import type { Scene } from "../backdrops/stage-model";
import type { WheelSettings } from "./wheel";

export const LANDING_STORE = "soundscape.landing.params";
const SONG_PAGES_STORE = "soundscape.backdrop.params";

export type LandingSettings = { fog: Params; wheel: Params; bar: Params };

/** Where the landing page's Fog looks different from the song pages' (as tuned on 2026-11-11; on 2026-12-02 a wider
 * wipe and slower thickening, and kept as it was where the song pages' changed: mist, thickest fog, zoom; on 2026-12-03
 * no mist, a softer brighter bloom, a lighter even tint and the song pages' wipe: was density 0.3, opacity 0.1, blur 4,
 * bloom 0.5, brush 98, thicken 120, brightness 0.6, tint 0.7, tint far 0.1; on 2026-12-04, the user's, the song pages'
 * mist blur, bloom, droplets, refraction and brightness, runs every 30 s, the tint fading less, and the first run kept at
 * 10 s as the song pages' went to 5: was blur 8, bloom 0.8, refraction 3, every 60 s, brightness 0.7, tint far 0.35;
 * on 2026-12-10, the user's, the song pages' mist (0.1, now their default too), more opaque (0.3) and sharper (blur 6,
 * was 12); on 2026-12-18, the user's, no mist (density 0, was the song pages' 0.1), fewer droplets (0.2, was 0.4), and the
 * song pages' mist opacity (0.2, was 0.3), blur (4, was 6) and thickest fog (0.8, was 0.7)). */
const LANDING_FOG: Params = { density: 0, drops: 0.2, brush: 70, dropSize: 0.8, refraction: 4, thicken: 90, dripFirst: 10, dripEvery: 30, dripFade: 90, edgeSoft: 0, tint: 0.35, tintFar: 0.5, zoom: 20, zoomSecs: 15 };

/** No finger-written title on this page (the titles are on the wheel); its own Fog defaults. */
export const LANDING_FOG_SPECS: Param[] = PARAMS.fog
  .filter((s: Param) => s.key !== "text" && s.when !== "text")
  .map((s) => (s.key in LANDING_FOG ? { ...s, value: LANDING_FOG[s.key] } : s));

/**
 * The landing page's scene on the backdrop stage, its one window with `song`'s cover behind: Landing shows it, and a song
 * page asks for it ahead as it closes. `hold`: keep the cover that's up (the wheel is passing other songs).
 */
export function landingScene(song: Song, fog: Params, hold = false, swap = false, middle = false): Scene {
  return { mode: "landing", key: "landing", song, variant: "fog", params: { ...fog, text: 0 }, layout: landingLayout(swap, middle), seed: WINDOW_SEED, hold }; // cover swap trial (was "fill")
}

/** The landing page's Fog settings before any tuning. */
export const landingFogDefaults = (): Params => ({ ...defaults(PARAMS.fog), ...LANDING_FOG, text: 0 });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const numbersIn = (v: unknown): Params => (isObject(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "number")) : {}) as Params;
const settle = (fog: Params, wheel: Params, bar: Params = {}): LandingSettings => ({
  fog: { ...landingFogDefaults(), ...fog, text: 0 },
  wheel: { ...defaults(WHEEL_PARAMS), ...wheel },
  bar: { ...defaults(SEARCH_BAR_PARAMS), ...bar },
});

/** First visit: the song pages' saved settings (`soundscape.backdrop.params`) give the Fog part; defaults fill the rest. */
export function seedLanding(savedSongPages: unknown): LandingSettings {
  return settle(isObject(savedSongPages) ? numbersIn(savedSongPages.fog) : {}, {});
}

/**
 * Bumped when the wheel's settings change meaning or defaults, so wheel values saved before are set aside (4: the room
 * round the focused song in em of the text, no longer px).
 */
const WHEEL_VERSION = 4;
/** The same for the search bar's (2: sized as in the Figma design, node 196:2058; 3: its icons at 50%). */
const BAR_VERSION = 3;
const without = (values: Params, ...keys: string[]): Params => Object.fromEntries(Object.entries(values).filter(([k]) => !keys.includes(k)));

/**
 * The landing settings from what's saved: this page's own (wheel and bar values if current; from the version before,
 * all but those that changed), else seeded from the song pages'.
 */
export function readLanding(own: unknown, songPages: unknown): LandingSettings {
  if (!isObject(own)) return seedLanding(songPages);
  const wheel = numbersIn(own.wheel);
  const bar = numbersIn(own.bar);
  return settle(
    numbersIn(own.fog),
    own.wheelVersion === WHEEL_VERSION ? wheel : own.wheelVersion === 3 ? without(wheel, "focusGap") : {},
    own.barVersion === BAR_VERSION ? bar : own.barVersion === 2 ? without(bar, "searchOpacity", "arrowOpacity") : {},
  );
}

/** What's saved: only what differs from the defaults, so later changes to the defaults still reach you. */
export function toSaved(s: LandingSettings) {
  const changed = (values: Params, base: Params) => Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== base[k]));
  return {
    fog: changed(s.fog, landingFogDefaults()),
    wheel: changed(s.wheel, defaults(WHEEL_PARAMS)),
    wheelVersion: WHEEL_VERSION,
    bar: changed(s.bar, defaults(SEARCH_BAR_PARAMS)),
    barVersion: BAR_VERSION,
  };
}

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

export function useLandingSettings() {
  const [settings, setSettings] = useState<LandingSettings>(() => seedLanding(null));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
    setSettings(readLanding(read(LANDING_STORE), read(SONG_PAGES_STORE)));
  }, []);
  const save = (next: LandingSettings) => {
    setSettings(next);
    localStorage.setItem(LANDING_STORE, JSON.stringify(toSaved(next)));
  };
  return {
    settings,
    setFog: (key: string, value: number) => save({ ...settings, fog: { ...settings.fog, [key]: value } }),
    setWheel: (key: string, value: number) => save({ ...settings, wheel: { ...settings.wheel, [key]: value } }),
    setBar: (key: string, value: number) => save({ ...settings, bar: { ...settings.bar, [key]: value } }),
    reset: () => save(seedLanding(null)),
  };
}

/** The Wheel group's values (percentages in the panel) as the wheel's settings; anything missing comes from the defaults. */
export function wheelSettings(values: Params): WheelSettings {
  const p = { ...defaults(WHEEL_PARAMS), ...values };
  return { drum: p.drum / 100, spacing: p.spacing, focusGap: p.focusGap, falloff: p.falloff, longest: p.longest / 100, dim: p.dim, titleSize: p.titleSize / 100, maxSize: p.maxSize, maxTitle: p.maxTitle };
}

/**
 * How the search bar round the centred song looks: px, em of the wheel's text, CSS rgb channels and 0–1 opacities. As in
 * the Figma design, the stroke is inside the outline and the padding is measured from the outline itself.
 */
export type SearchBarLook = {
  stroke: number;
  strokeColor: string;
  strokeOpacity: number;
  padX: number;
  padY: number;
  gap: number;
  /** Phones: px either side of the title (COMPACT_BAR). */
  phoneGap: number;
  /** Each icon's box, square, in em of the title (the drawing is 13/16 of it, as Phosphor draws it). */
  icon: number;
  iconColor: string;
  searchOpacity: number;
  arrowOpacity: number;
};

/**
 * On narrow screens (phones held upright) the bar's side padding and the gaps between icons and text are set in px: in
 * em of the type there, they'd take width the titles need. Measured to the icons' boxes, like the design's; the drawings
 * sit a few px inside them. The padding above and below the icons is the same as at the sides. The gap (either side of
 * the title, to the icons or the capsule's ends) is Tune → Search bar's "Space beside the title (phones)"; this is its default.
 */
export const COMPACT_BAR = { padX: 10, gap: defaults(SEARCH_BAR_PARAMS).phoneGap };

/**
 * The search bar's sort and arrow, their box in em of the wheel's text: 1.25, the Icon size the user tuned (2026-12-01),
 * kept for them when Icon size became the emoji's alone (the same day). It sizes the bar and its circles, and so the
 * song page's Close (closeCircle), and the drawn icons elsewhere (barIcon).
 */
export const BAR_ICON = 1.25;

/** A drawn icon's box on the site, px, for the wheel's centre text size `size`: the sort and arrow's, as in the bar. */
export const barIcon = (size: number) => BAR_ICON * size;

/**
 * The landing page's emoji's box, px (the 💧, the 🎲 and the music: components/icon.tsx), for the wheel's centre text
 * size `size`: Tune → Search bar's Icon size, in em of that text. One size for every title, however a long one is set
 * to fit.
 */
export const iconBox = (look: SearchBarLook, size: number) => look.icon * size;

/** The text's line, in em (the Figma design's 60 px at 48 px): the bar is never shorter than this plus its padding. */
const LINE = 60 / 48;

/**
 * The bar's side padding, icon size, the gaps between text and icons, and its height (the icons or the text's line,
 * whichever is taller, plus the padding above and below), in px, at the wheel's text size `size`. The line and the
 * padding above and below are in em of `text` (the wheel's barText): the same as `size` until the titles grow past
 * Largest size on wide screens, where the bar round them grows with them, so they're never cramped in it (the user's,
 * 2026-12-04); the icons and the spacing at the sides keep `size`'s.
 */
export function barParts(look: SearchBarLook, size: number, compact: boolean, text = size) {
  const icon = barIcon(size);
  const inner = Math.max(icon, LINE * text);
  return compact
    ? { padX: COMPACT_BAR.padX, icon, gap: look.phoneGap, height: inner + 2 * COMPACT_BAR.padX }
    : { padX: look.padX * size, icon, gap: look.gap * size, height: inner + 2 * look.padY * text };
}

/** The bar's outline box, px: the title's width plus, at each end, an icon, its gap and the padding; as tall as barParts. */
export function barBox(look: SearchBarLook, size: number, compact: boolean, titleWidth: number, text = size) {
  const parts = barParts(look, size, compact, text);
  return { width: titleWidth + 2 * (parts.icon + parts.padX + parts.gap), height: parts.height };
}

/**
 * The bar's stroke colour: as Tune → Search bar sets it, or none with Tune → Icons' Liquid Glass (the bar is glass then).
 * The stroke keeps its width either way, so the padding, icons and title stay where they are.
 */
export const barOutline = (look: SearchBarLook, glass: boolean) => (glass ? "transparent" : `rgb(${look.strokeColor} / ${look.strokeOpacity})`);

/**
 * With Tune → Icons' circles (Liquid Glass): the sort and arrow move out of the bar into glass circles as tall as it,
 * either side of a capsule round the title, as iOS sets a toolbar's buttons by its search field. The title is as far from
 * the capsule's ends as it was from the icons (barParts' gap); between each circle and the capsule, 0.15 of their height.
 * The capsule is as tall as the title asks (barParts' `text`): taller than the circles on wide screens, where the titles
 * grow past them; the circles stay centred beside it.
 */
export const CIRCLE_GAP = 0.15;
export function circleLayout(look: SearchBarLook, size: number, compact: boolean, titleWidth: number, text = size) {
  const parts = barParts(look, size, compact);
  const disc = parts.height;
  const gap = CIRCLE_GAP * disc;
  const capsule = { width: titleWidth + 2 * parts.gap, height: barParts(look, size, compact, text).height };
  return { disc, gap, capsule, width: capsule.width + 2 * (gap + disc) };
}

/** The most a song page's top buttons (Close, Back, Share) are across, px: their circle, glass or outlined (the user's, 2026-12-01). */
export const SONG_ICON_MAX = 60;

/**
 * On phones, either way up, they're 44 px across: iOS's own bar buttons (its Liquid Glass back and share buttons), and
 * the least a fingertip needs (the user's, 2026-12-02; they were 46, the app's Close as measured on its screenshot).
 */
export const SONG_ICON_PHONE = 44;

/**
 * The song page's Close (and Back and Share) with Tune → Icons' Liquid Glass: a circle 80% as big as the search bar's
 * sort and arrow, px (the user's, 2026-12-01), at most SONG_ICON_MAX; on a phone (`compact`, or a window as short as one
 * held sideways: `short`) SONG_ICON_PHONE.
 */
export const closeCircle = (look: SearchBarLook, size: number, compact: boolean, short = false) =>
  compact || short ? SONG_ICON_PHONE : Math.min(SONG_ICON_MAX, 0.8 * circleLayout(look, size, compact, 0).disc);

/**
 * The song page's top buttons' box drawn as outlines (Tune → Icons off), px: the sort and arrow's (barIcon), their ring
 * (13/16 of the box, as Phosphor draws it) at most SONG_ICON_MAX across; on a phone the ring SONG_ICON_PHONE.
 */
export const songIconBox = (size: number, phone = false) => (phone ? (SONG_ICON_PHONE * 16) / 13 : Math.min(barIcon(size), (SONG_ICON_MAX * 16) / 13));

/** Whether the point (`x`, `y`) is on a capsule filling `box` (its ends round, their radius half its height). */
export function onCapsule(box: { left: number; top: number; width: number; height: number }, x: number, y: number) {
  const r = box.height / 2;
  const cx = Math.min(Math.max(x, box.left + r), box.left + box.width - r);
  return (x - cx) ** 2 + (y - (box.top + r)) ** 2 <= r * r;
}

/**
 * How much wider the bar is than the text in it: `em` of the wheel's text plus `px` (compact padding and gaps); with
 * `circles`, the whole of circleLayout (both circles, their gaps and the capsule's ends).
 */
export function barChromeOf(look: SearchBarLook, compact: boolean, circles = false) {
  const c = COMPACT_BAR;
  if (circles) {
    const line = Math.max(BAR_ICON, LINE);
    const k = 2 * (1 + CIRCLE_GAP);
    return compact ? { em: k * line, px: 2 * look.phoneGap + k * 2 * c.padX } : { em: 2 * look.gap + k * (line + 2 * look.padY), px: 0 };
  }
  const icons = 2 * BAR_ICON;
  return compact ? { em: icons, px: 2 * (c.padX + look.phoneGap) } : { em: 2 * (look.padX + look.gap) + icons, px: 0 };
}

/** The Search bar group's values as its look; anything missing comes from the defaults. */
export function searchBarLook(values: Params): SearchBarLook {
  const p = { ...defaults(SEARCH_BAR_PARAMS), ...values };
  const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255].join(" ");
  return {
    stroke: p.stroke,
    strokeColor: rgb(p.strokeColor),
    strokeOpacity: p.strokeOpacity / 100,
    padX: p.padX,
    padY: p.padY,
    gap: p.gap,
    phoneGap: p.phoneGap,
    icon: p.icon,
    iconColor: rgb(p.iconColor),
    searchOpacity: p.searchOpacity / 100,
    arrowOpacity: p.arrowOpacity / 100,
  };
}

/** What the background shows: a song and its loaded cover, always together. */
export type Shown = { i: number; art: LoadedArt };

/**
 * The background moves to a song (where the wheel is heading) only once its cover has loaded, so it never pairs one
 * song with another's cover.
 */
export function pairShown(prev: Shown | null, to: number, art: LoadedArt | null, coverOf: (i: number) => string): Shown | null {
  if (!art || art.from !== coverOf(to)) return prev;
  return prev && prev.i === to && prev.art === art ? prev : { i: to, art };
}

/**
 * The song whose music the landing plays, or null to carry on with what's playing: the background's song (`shown`,
 * null before there is one), once the wheel has come to rest on it (`rest`) and isn't setting off elsewhere (`heading`).
 * Never while the wheel turns: changing track (fading out, loading the next, starting it) right as the wheel slowed to
 * a stop made it stutter on phones (2026-11-22), so the music follows "a moment after the wheel".
 */
export function musicSong(shown: number | null, rest: number, heading: number): number | null {
  return shown !== null && shown === rest && heading === rest ? rest : null;
}

/**
 * The session key for the song the landing wheel shows when you come back: where it last rested, or the song page you
 * closed (its X sets it).
 */
export const LANDING_FOCUS_KEY = "soundscape.landing.focus";

/** sessionStorage, but blocked storage (privacy settings) just means nothing is remembered. */
export function sessionGet(key: string, storage: Storage = globalThis.sessionStorage): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}
export function sessionSet(key: string, value: string, storage: Storage = globalThis.sessionStorage) {
  try {
    storage.setItem(key, value);
  } catch {
    // Not remembered; fine.
  }
}

/** The arrow keys (and Enter) drive the wheel when nothing else has focus, so it needs no focus ring on load. */
export function wheelOwnsKeys(active: { tagName: string } | null): boolean {
  return !active || active.tagName === "BODY";
}

/**
 * Whether a key opens the centred song, and where: Enter (⌘ or Ctrl + Enter, in a new tab) or →, as the search bar's
 * arrow does. → only bare: with a modifier it's the browser's (⌘→ and Alt+→ go forward), and held down it opens once.
 */
export function wheelKeyOpens(e: { key: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; repeat: boolean }): "here" | "tab" | null {
  if (e.key === "Enter") return e.metaKey || e.ctrlKey ? "tab" : "here";
  if (e.key === "ArrowRight" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat) return "here";
  return null;
}
