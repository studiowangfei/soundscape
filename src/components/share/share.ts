import type { RowCard } from "../cards/row";

/**
 * What Share sends, for a song or one of its cards (docs/plans/2026-12-04-share-design.md): its address on the site, and
 * the text that goes with it. Pure, so it's tested in Node and the iPhone app's port (SoundscapeCore CardShare) is checked
 * against fixtures made from it (scripts/ios-fixtures.ts cardShareFixture).
 */
export type ShareSong = { slug: string; title: string; artist: string };

/** A song, or one of its cards (`words`: what the card shows in large type, uncut: cardWords). */
export type ShareSubject = { song: ShareSong; card?: { id: string; words: string } };

/** A card's words longer than this many code points are cut (cutWords). */
export const SHARE_WORDS_MAX = 120;

/** The end card (the visitor form) has no address of its own. */
const END_CARD = "visitor-end";

export const songPath = (slug: string) => `/songs/${slug}/`;

/** A card's part of its address: its id less its song's slug and a hyphen ("<slug>-g1" → "g1"), else the whole id
 *  (visitors' comments, "visitor-<date>-<code>"). */
export function cardSegment(slug: string, cardId: string): string {
  const prefix = `${slug}-`;
  return cardId.startsWith(prefix) ? cardId.slice(prefix.length) : cardId;
}

export const cardPath = (slug: string, cardId: string) => `/songs/${slug}/${cardSegment(slug, cardId)}/`;

/** The card an address names, among the song's row (`ids`): with the song's prefix first, then as it is; never the end card. */
export function cardIdForSegment(slug: string, segment: string, ids: readonly string[]): string | null {
  for (const id of [`${slug}-${segment}`, segment]) if (id !== END_CARD && ids.includes(id)) return id;
  return null;
}

/** The card pages to make: one per card in each song's row, in its order, the end card left out. */
export function cardPageParams(songs: { slug: string; cardIds: string[] }[]): { slug: string; card: string }[] {
  return songs.flatMap(({ slug, cardIds }) => cardIds.filter((id) => id !== END_CARD).map((id) => ({ slug, card: cardSegment(slug, id) })));
}

/** What a card shows in large type (row.ts rowCardLabel's choice, without the label): a comment's quote, a lyric's line,
 *  a visitor's comment, otherwise the headline. The end card has none. */
export function cardWords(card: RowCard): string | null {
  switch (card.type) {
    case "end":
      return null;
    case "visitor":
      return card.comment.text;
    case "comment":
      return card.snippet;
    case "lyric":
      return card.lyric?.excerptOrTimestamp ?? card.headline;
    default:
      return card.headline;
  }
}

/**
 * Words for a preview or a message: a lyric's lines joined with " / ", and past `max` code points (not UTF-16 units, so
 * an emoji is never split, and the Swift port counts the same) cut with "…": at the last space in the second half, else
 * (Chinese, with no spaces) at a character.
 */
export function cutWords(text: string, max = SHARE_WORDS_MAX): string {
  const flat = text.replace(/\s*\n\s*/g, " / ").replace(/ {2,}/g, " ").trim();
  const points = Array.from(flat);
  if (points.length <= max) return flat;
  let kept = points.slice(0, max - 1);
  const space = kept.lastIndexOf(" ");
  if (space >= max / 2) kept = kept.slice(0, space);
  return `${kept.join("").trimEnd()}…`;
}

/** The text sent with the link: "Title – Artist", or for a card its words (cut) then " · Title – Artist". */
export function shareText({ song, card }: ShareSubject): string {
  const name = `${song.title} – ${song.artist}`;
  return card ? `${cutWords(card.words)} · ${name}` : name;
}

export const sharePath = ({ song, card }: ShareSubject) => (card ? cardPath(song.slug, card.id) : songPath(song.slug));

export const shareUrl = (s: ShareSubject, origin: string) => `${origin}${sharePath(s)}`;

/**
 * Where the 404 page sends an address: a card of a song that exists (`slugs`) but no longer has that card (replaced, or
 * a visitor's comment taken down) goes to the song's page; anything else stays the 404. Card pages are all made at build
 * time, so a card that's gone has no page of its own (app/not-found.tsx).
 */
const CARD_ADDRESS = /^\/songs\/([^/]+)\/[^/]+\/?$/;

export function missingCardTarget(pathname: string, slugs: readonly string[]): string | null {
  const m = pathname.match(CARD_ADDRESS);
  return m && slugs.includes(m[1]) ? songPath(m[1]) : null;
}

/** missingCardTarget as the 404 page's inline script: it runs as the page is read, hiding it before it shows. */
export function missingCardScript(slugs: readonly string[]): string {
  return `(function(){var m=location.pathname.match(${CARD_ADDRESS});if(m&&${JSON.stringify(slugs)}.indexOf(m[1])>=0){document.documentElement.style.visibility="hidden";location.replace("/songs/"+m[1]+"/")}})()`;
}

/** The most an open card's Share circle can be across (px): what the card's foot, round its source line, holds. */
export const CARD_SHARE_DISC = 40;

/**
 * An open card's Share, drawn as the song page's corner Share is (the user, 2026-12-17: "circled and glass-looking",
 * following Tune → Icons and Search bar glass): a circle as big as the corner's (`corner`, px; null before it's
 * measured), up to CARD_SHARE_DISC. null with Liquid Glass icons off (`glass` false): then a ring, as the corner's.
 */
export const cardShareDisc = (corner: number | null, glass: boolean): number | null => (glass ? Math.min(corner ?? CARD_SHARE_DISC, CARD_SHARE_DISC) : null);
