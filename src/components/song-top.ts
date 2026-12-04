import type { Layout } from "./backdrops/art";
import type { Param } from "./backdrops/params";
import { cjkCharacters } from "./typeface";

/**
 * The layout of a song page, picked in Tune → Song page and remembered in this browser, to try putting more buttons at
 * its top (Share first): as it was, the title at the top left and Close in the top right corner; or, as the Figma's two
 * options have it (Untitled, 611:5726 and 612:6125), a back arrow in the top left corner and Share in the top right, the
 * title under them, or smaller between them: on wider screens at the left beside Back, or, as it first was, centred, the
 * artist and player centred under it (the user's, 2026-12-02); or so, with the player under the cards instead, at the
 * foot of the window (Figma 622:9100), the default since (the user's, 2026-12-02). Pure, so it's tested in Node;
 * SongView draws it.
 */
export const SONG_TOP_STORE = "soundscape.songTop";

export const SONG_TOPS = [
  { key: "close", label: "Close (as it was)" },
  { key: "below", label: "Back and Share, title below" },
  { key: "between", label: "Back and Share, title between, left" },
  { key: "centred", label: "Back and Share, title between, centred" },
  { key: "foot", label: "Back and Share, title between, centred, player under the cards" },
] as const;

export type SongTop = (typeof SONG_TOPS)[number]["key"];

/** The title centred between Back and Share, the player under the cards (the user's, 2026-12-02; it was Close). */
export const DEFAULT_SONG_TOP: SongTop = "foot";

export const SONG_TOP_PARAM: Param = {
  key: "songTop",
  label: "Layout",
  min: 0,
  max: SONG_TOPS.length - 1,
  step: 1,
  value: SONG_TOPS.findIndex((t) => t.key === DEFAULT_SONG_TOP),
  options: SONG_TOPS.map((t) => t.label),
  radio: true,
};

/** The saved top if it's one there is, else the default. */
export const readSongTop = (saved: unknown): SongTop => SONG_TOPS.find((t) => t.key === saved)?.key ?? DEFAULT_SONG_TOP;

export const songTopIndex = (key: SongTop) => SONG_TOPS.findIndex((t) => t.key === key);
export const songTopAt = (i: number): SongTop => SONG_TOPS[Math.round(i)]?.key ?? DEFAULT_SONG_TOP;

/**
 * The song page's player (Tune → Song page → Player): as it was, a bar with the controls over the position bar; or in
 * one row, slimmer and wider, its ends round (the Figma's 625:9187), the default since (the user's, 2026-12-02), where
 * there's room for it (Players.tsx: not on phones, which keep the bar). Remembered in this browser.
 */
export const PLAYER_STORE = "soundscape.player";

export const PLAYERS = [
  { key: "bar", label: "Two rows (as it was)" },
  { key: "row", label: "One row (not on phones)" },
] as const;

export type PlayerLook = (typeof PLAYERS)[number]["key"];

/** In one row (the user's, 2026-12-02; it was the two-row bar). */
export const DEFAULT_PLAYER: PlayerLook = "row";

export const PLAYER_PARAM: Param = {
  key: "player",
  label: "Player",
  min: 0,
  max: PLAYERS.length - 1,
  step: 1,
  value: PLAYERS.findIndex((p) => p.key === DEFAULT_PLAYER),
  options: PLAYERS.map((p) => p.label),
  radio: true,
};

/** The saved player if it's one there is, else the default. */
export const readPlayer = (saved: unknown): PlayerLook => PLAYERS.find((p) => p.key === saved)?.key ?? DEFAULT_PLAYER;

export const playerIndex = (key: PlayerLook) => PLAYERS.findIndex((p) => p.key === key);
export const playerAt = (i: number): PlayerLook => PLAYERS[Math.round(i)]?.key ?? DEFAULT_PLAYER;

/**
 * Where a song page's cover sits on wider screens (Tune → Song page → Cover): beside the content on the right, as it
 * was, or centred in the window, as big as its height, its edge bleed and side tint on both sides and the landing
 * page's cover shrinking onto it (the user's trial, 2026-12-02, as the page's top is centred now). Upright screens
 * (phones) stack the cover across the window's top either way. The Fog style's only (backdrops/art.ts coverFrame).
 * Remembered in this browser.
 */
export const COVER_PLACE_STORE = "soundscape.coverPlace";

export const COVER_PLACES = [
  { key: "beside", label: "Beside the content (as it was)" },
  { key: "centred", label: "Centred (not on upright screens)" },
] as const;

export type CoverPlace = (typeof COVER_PLACES)[number]["key"];

export const DEFAULT_COVER_PLACE: CoverPlace = "centred"; // the user's (2026-12-02; was "beside")

export const COVER_PLACE_PARAM: Param = {
  key: "coverPlace",
  label: "Cover",
  min: 0,
  max: COVER_PLACES.length - 1,
  step: 1,
  value: COVER_PLACES.findIndex((p) => p.key === DEFAULT_COVER_PLACE),
  options: COVER_PLACES.map((p) => p.label),
  radio: true,
};

/** The saved placement if it's one there is, else the default. */
export const readCoverPlace = (saved: unknown): CoverPlace => COVER_PLACES.find((p) => p.key === saved)?.key ?? DEFAULT_COVER_PLACE;

export const coverPlaceIndex = (key: CoverPlace) => COVER_PLACES.findIndex((p) => p.key === key);
export const coverPlaceAt = (i: number): CoverPlace => COVER_PLACES[Math.round(i)]?.key ?? DEFAULT_COVER_PLACE;

/**
 * How a song's title arrives from the landing wheel (Tune → Title move's switch, on the landing page and the song page):
 * flying from the wheel, the wheel's centred title moving and growing into the song page's, word by word into its lines
 * (title-flight.ts; the user's trial, 2026-12-02), and back to it on leaving; or, switched off, fading in with the page,
 * as it was. Remembered in this browser.
 */
export const TITLE_MOVE_STORE = "soundscape.titleMove";

export const TITLE_MOVES = [
  { key: "fade", label: "Fades in (as it was)" },
  { key: "fly", label: "Flies in from the wheel" },
] as const;

export type TitleMove = (typeof TITLE_MOVES)[number]["key"];

export const DEFAULT_TITLE_MOVE: TitleMove = "fly";

/** Tune's switch for it: on (1) flies, off (0) fades in (TITLE_MOVES' order). */
export const TITLE_MOVE_PARAM: Param = {
  key: "titleMove",
  label: "Flies from the wheel (off: fades in)",
  min: 0,
  max: 1,
  step: 1,
  value: TITLE_MOVES.findIndex((m) => m.key === DEFAULT_TITLE_MOVE),
};

/** The saved way if it's one there is, else the default. */
export const readTitleMove = (saved: unknown): TitleMove => TITLE_MOVES.find((m) => m.key === saved)?.key ?? DEFAULT_TITLE_MOVE;

export const titleMoveIndex = (key: TitleMove) => TITLE_MOVES.findIndex((m) => m.key === key);
export const titleMoveAt = (i: number): TitleMove => TITLE_MOVES[Math.round(i)]?.key ?? DEFAULT_TITLE_MOVE;

/** A song page's backdrop layout for its style and the cover's placement: only the Fog style lays its cover out itself
 * (the Tune-only styles place theirs beside the content in CSS, globals.css .cover-box). */
/** (`swap`: Tune → Covers swapped, the cover filling the window: cover swap trial.) */
export const sceneLayout = (variant: string, place: CoverPlace, swap = false): Layout =>
  variant === "fog" && swap ? "fill" : variant === "fog" && place === "centred" ? "centred" : "beside"; // cover swap trial

/** What Share sends: the song's own address on this site (`origin`), named by its title and artist. */
export const songShare = (song: { title: string; artist: string; slug: string }, origin: string) => ({
  title: `${song.title} – ${song.artist}`,
  url: `${origin}/songs/${song.slug}/`,
});

/**
 * How far a title between Back and Share (beside Back on wider screens, or centred) drops below the top of their
 * circles, in em, so its tallest letters' tops are level with them: its box starts at the capitals (text-box trim), and
 * the eye goes by the tallest ink,
 * which in Libre Baskerville is the ascenders (b d f h k l, 0.83 em against the capitals' 0.77; the user saw the title
 * sit high, 2026-12-01), in Noto Serif SC the Chinese characters (0.85). A title in capitals alone stays where it is.
 */
export function titleInkDrop(title: string): number {
  if (cjkCharacters(title)) return 0.08;
  return /[bdfhklß]/.test(title) ? 0.06 : 0;
}

/**
 * On phones, a title between Back and Share (either way) is 25px, in the narrow room between them; one that would wrap
 * past two lines (There is a Light That Never Goes Out: three, or four on a 360px phone) is set smaller until it fits
 * in two (the user's, 2026-12-02), but never under 18px, still bigger than the artist under it (16): every title there
 * is fits two lines at 18px or more on phones 360px wide and up; on a narrower one the longest may still wrap onto more.
 */
export const TITLE_FIT = { from: 25, min: 18, lines: 2 };

/** The biggest size, in whole px from `from` down to `min`, at which the title takes at most `lines` lines (`linesAt`: how many it takes at a size). */
export function fitTitleSize(linesAt: (px: number) => number, { from, min, lines } = TITLE_FIT): number {
  for (let px = from; px > min; px--) if (linesAt(px) <= lines) return px;
  return min;
}
