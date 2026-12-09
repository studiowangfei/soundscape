import { iconVersions } from "./icon-versions";
import { loadEntries } from "./load";
import { navSong, type NavSong } from "./neighbours";
import type { Entry } from "./schema";
import { shareImagesFor, type ShareImages } from "./share-images";
import { loadVisitorComments, type VisitorComment } from "./visitors";

/** What a song's page needs, for its own address and for each of its cards' (app/songs/[slug] and [slug]/[card]). */
export type SongPageData = { entry: Entry; visitors: VisitorComment[]; songs: NavSong[]; titles: string[]; icons: Record<string, string>; shareImages: ShareImages };

/**
 * A song page's data, or null if there's no such song: its entry; its approved visitor comments (content/visitor-
 * comments/<slug>/), which follow its own cards; every song, for its previous and next (in the landing wheel's order
 * this visit, which only the browser knows) and their titles; the fingerprints of its cards' icons, for their addresses
 * (so a replaced icon isn't shown from a browser's saved copy); and its share pictures' addresses (share-images.ts).
 */
export async function loadSongPage(slug: string): Promise<SongPageData | null> {
  const entries = await loadEntries();
  const entry = entries.find((e) => e.slug === slug);
  if (!entry) return null;
  const [visitors, icons, shareImages] = await Promise.all([loadVisitorComments(slug), iconVersions(entry.cards), shareImagesFor(entry.slug, entry.cover.file)]);
  return { entry, visitors, songs: entries.map(navSong), titles: entries.map((e) => e.title), icons, shareImages };
}
