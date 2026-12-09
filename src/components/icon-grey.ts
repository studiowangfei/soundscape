import { defaults, type Param, type Params } from "./backdrops/params";

/**
 * The few song pages whose top corners are too bright for the white icons: their Back, Share and Close are drawn in grey
 * instead, both alike, the whole time the page is up (globals.css [data-icons]). Every other song page keeps white
 * icons. Grey rather than near-black: the user's (2026-12-08), after a version that read the backdrop live and turned
 * each icon near-black on its own ("too dark", and the two icons flipped, sometimes to different colours).
 *
 * Measured by scripts/icon-tone-survey.mts (the backdrop's luminance behind each circle, as the fog settles and once it
 * has thickened) at 1440×900 and 1920×1080 ("wide": landscape windows 640 px wide and up, the cover beside or centred)
 * and at 390×844 and 820×1180 ("narrow": phones and upright tablets, the cover stacked on top), 2026-12-08. A page is
 * listed for a layout when the grey's worst contrast there, over both corners and both moments, beats white's by 10% or
 * more (the fog lifts dark corners to mid-grey as it thickens, and a grey glyph on mid-grey is the worst case, so a
 * page that's bright at first and mid-grey later may still be better white). Each line: white's worst → grey 88's.
 * The survey also picked Avril 14th, Love, Spring 1, O Children, The Story of O.J. and (on phones) Alone in Kyoto;
 * the user kept those white (2026-12-08). New songs aren't measured: re-run the survey.
 *
 * The grey shipped is the user's, 175 (#AFAFAF, 2026-12-09: 88 "still look too dark"), chosen knowing that it's about
 * as bright as these corners, so its worst contrast there is lower than white's (about 1.0–1.2:1 against 1.4–1.6:1);
 * the list was picked with 88. Grey 92 is the lightest that still beats white on all four; 116 on all but Dance
 * Yrself Clean.
 */
export type GreyWhere = "wide" | "narrow" | "all";

export const GREY_ICONS: Record<string, GreyWhere> = {
  "david-byrne-glass-concrete-stone": "wide", // 1.6:1 → 3.5:1
  "kraftwerk-radioactivity": "all", // wide 1.5:1 → 3.8:1; narrow 1.6:1 → 3.6:1
  "lcd-soundsystem-dance-yrself-clean": "all", // wide 1.5:1 → 1.7:1; narrow 1.6:1 → 1.9:1
  "lcd-soundsystem-losing-my-edge": "all", // wide 1.4:1 → 2.6:1; narrow 1.4:1 → 2.4:1
};

/** Where a song page's icons are grey (null: white everywhere). */
export const greyIconsOf = (slug: string): GreyWhere | null => GREY_ICONS[slug] ?? null;

/** Tune → Icons: the grey on or off (to compare with white), and its lightness (the same in each channel). */
export const ICON_GREY_STORE = "soundscape.icons.grey";
export const ICON_GREY_PARAMS: Param[] = [
  { key: "greyIcons", label: "Grey icons on bright song pages", min: 0, max: 1, step: 1, value: 1 },
  { key: "grey", label: "Their grey", min: 40, max: 200, step: 1, value: 175, when: "greyIcons" }, // the user's (2026-12-09)
];

/** The grey settings as saved: each a number in its range, else its default. */
export function readIconGrey(saved: unknown): Params {
  const out = defaults(ICON_GREY_PARAMS);
  if (!saved || typeof saved !== "object") return out;
  const s = saved as Record<string, unknown>;
  for (const p of ICON_GREY_PARAMS) {
    const v = s[p.key];
    if (typeof v === "number" && Number.isFinite(v) && v >= p.min && v <= p.max) out[p.key] = v;
  }
  return out;
}

/** What to save: only what differs from the defaults (so later default changes still arrive). */
export function iconGreyToSave(values: Params): Params {
  const d = defaults(ICON_GREY_PARAMS);
  return Object.fromEntries(Object.entries(values).filter(([k, v]) => k in d && v !== d[k]));
}
