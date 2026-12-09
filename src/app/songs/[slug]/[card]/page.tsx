import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { rowCards } from "@/components/cards/row";
import { SongView } from "@/components/SongView";
import { cardIdForSegment, cardPageParams, cardWords } from "@/components/share/share";
import { loadEntries } from "@/content/load";
import { cardMetadata } from "@/content/share-meta";
import { loadSongPage } from "@/content/song-page";
import { loadVisitorComments } from "@/content/visitors";

// A card's own address (/songs/<slug>/<card>/, components/share/share.ts): its song's page with the card opening, and its
// own link preview, the card's words over the song. One page per card in the row (visitors' comments too, not the end
// card), all made at build time; a card that's gone is the 404 page, which sends its address on to the song's page
// (app/not-found.tsx).
export const dynamicParams = false;

export async function generateStaticParams() {
  const entries = await loadEntries();
  const songs = await Promise.all(entries.map(async (e) => ({ slug: e.slug, cardIds: rowCards(e.cards, await loadVisitorComments(e.slug), e.slug).map((c) => c.id) })));
  return cardPageParams(songs);
}

/** The song's page data and the card the address names, or null. */
async function load(params: PageProps<"/songs/[slug]/[card]">["params"]) {
  const { slug, card } = await params;
  const data = await loadSongPage(slug);
  if (!data) return null;
  const row = rowCards(data.entry.cards, data.visitors, slug);
  const id = cardIdForSegment(slug, card, row.map((c) => c.id));
  const found = row.find((c) => c.id === id);
  const words = found ? cardWords(found) : null;
  return found && words != null ? { data, id: found.id, words } : null;
}

export async function generateMetadata({ params }: PageProps<"/songs/[slug]/[card]">): Promise<Metadata> {
  const page = await load(params);
  return page ? cardMetadata(page.data.entry, { id: page.id, words: page.words }, page.data.shareImages) : {};
}

export default async function CardPage({ params }: PageProps<"/songs/[slug]/[card]">) {
  const page = await load(params);
  if (!page) notFound();
  const { entry, visitors, songs, titles, icons, shareImages } = page.data;
  return <SongView key={entry.slug} entry={entry} visitors={visitors} songs={songs} titles={titles} icons={icons} shareImages={shareImages} openCard={page.id} />;
}
