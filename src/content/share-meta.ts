import type { Metadata } from "next";
import { cardPath, cutWords, songPath, type ShareSong } from "../components/share/share";
import type { ShareImages } from "./share-images";
import { SITE_ORIGIN } from "./site";

/** The site's one-line description (the landing's, and a song page's preview under its title). */
export const SITE_DESCRIPTION = "Discover something meaningful through the song that's playing.";

/**
 * A song page's and a card page's link previews (Open Graph, read by iMessage, WhatsApp, Facebook, X and the rest;
 * docs/plans/2026-12-04-share-design.md): the song's wide preview picture (share-images.ts) with absolute addresses, a
 * song's "Title – Artist", or a card's own words with the song under them. The browser tab keeps the song's title on a
 * card page too, as the page is the song page with the card open.
 */
const preview = (song: ShareSong, images: ShareImages) => [
  { url: `${SITE_ORIGIN}${images.wide}`, width: 1200, height: 630, alt: `${song.title} by ${song.artist}` },
];
const pageTitle = (song: ShareSong) => `${song.title} – ${song.artist} · Soundscape`;

export function songMetadata(song: ShareSong, images: ShareImages): Metadata {
  return {
    title: pageTitle(song),
    openGraph: { title: `${song.title} – ${song.artist}`, description: SITE_DESCRIPTION, url: `${SITE_ORIGIN}${songPath(song.slug)}`, siteName: "Soundscape", type: "website", images: preview(song, images) },
    twitter: { card: "summary_large_image" },
  };
}

export function cardMetadata(song: ShareSong, card: { id: string; words: string }, images: ShareImages): Metadata {
  return {
    title: pageTitle(song),
    openGraph: { title: cutWords(card.words), description: pageTitle(song), url: `${SITE_ORIGIN}${cardPath(song.slug, card.id)}`, siteName: "Soundscape", type: "website", images: preview(song, images) },
    twitter: { card: "summary_large_image" },
  };
}
