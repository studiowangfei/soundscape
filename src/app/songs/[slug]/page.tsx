import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SongView } from "@/components/SongView";
import { loadEntries } from "@/content/load";
import { songMetadata } from "@/content/share-meta";
import { loadSongPage } from "@/content/song-page";

// Only the entries in content/songs exist; anything else is the 404 page.
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await loadEntries()).map((e) => ({ slug: e.slug }));
}

// Its title, and its link preview (content/share-meta.ts): "Title – Artist" and the cover's wide preview picture.
export async function generateMetadata({ params }: PageProps<"/songs/[slug]">): Promise<Metadata> {
  const data = await loadSongPage((await params).slug);
  return data ? songMetadata(data.entry, data.shareImages) : {};
}

export default async function SongPage({ params }: PageProps<"/songs/[slug]">) {
  const data = await loadSongPage((await params).slug);
  if (!data) notFound();
  const { entry, visitors, songs, titles, icons, shareImages } = data;
  // Keyed by song, so going to the previous or next song starts its page afresh (cards, title; the backdrop crossfades
  // on the stage, backdrops/Stage.tsx, and the player skips its entrance, so it seems to stay put).
  return <SongView key={entry.slug} entry={entry} visitors={visitors} songs={songs} titles={titles} icons={icons} shareImages={shareImages} />;
}
