/** How the landing wheel's songs can be ordered (the bar's sort menu), as pure functions so they're tested in Node. */

export type SortKey = "year" | "title" | "default";

/**
 * The sort menu's options, in its order: a name, and a second line (what the order runs from and to). Shuffled is the
 * visit's shuffle, saved as "default" (its name until 2026-12-01, so a choice already remembered stands); choosing it,
 * even when it's the order already, shuffles anew (reshuffleVisit).
 */
export const SORTS: { key: SortKey; label: string; detail?: string }[] = [
  { key: "default", label: "Shuffled", detail: "It sounds lucky" },
  { key: "year", label: "Year of release", detail: "Oldest to Newest" },
  { key: "title", label: "Alphabetical", detail: "A to Z" },
];

/**
 * The session key for the sort chosen: kept for the visit, as its shuffle is (the landing page and a song page's previous
 * and next keep to it), and a new visit starts Shuffled (the user's, 2026-12-11). Until then it was remembered in the
 * browser (localStorage, the same key), which visitOrder clears.
 */
export const SORT_STORE = "soundscape.landing.sort";

/** The session key for the seed of the Shuffled order's shuffle: a new order each visit, kept while you come and go. */
export const SHUFFLE_STORE = "soundscape.landing.shuffle";

export const isSortKey = (v: unknown): v is SortKey => SORTS.some((s) => s.key === v);

// Case, accents and punctuation don't count; numbers go by value ("Simple Song #3" before "#10").
const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true, ignorePunctuation: true });

/**
 * The songs in `key` order: by release year, oldest first (songs without a year last; the same year by title); by
 * title, A to Z; or as given ("default", the same array; the landing page gives them shuffled).
 */
export function sortSongs<T extends { title: string; year: number | null }>(songs: T[], key: SortKey): T[] {
  if (key === "default") return songs;
  const byTitle = (a: T, b: T) => collator.compare(a.title, b.title);
  const byYear = (a: T, b: T) => (a.year ?? Infinity) - (b.year ?? Infinity) || byTitle(a, b);
  return [...songs].sort(key === "year" ? byYear : byTitle);
}

/** A sort chosen: kept for the rest of the visit (browser only; the storage is passed in tests). */
export function saveVisitSort(key: SortKey, session: Storage = globalThis.sessionStorage) {
  try {
    session.setItem(SORT_STORE, key);
  } catch {
    // Not remembered: this page alone has it.
  }
}

/** A new shuffle seed (a 32-bit integer), as text for sessionStorage. */
export const newShuffleSeed = () => String(Math.floor(Math.random() * 2 ** 32));

/**
 * Shuffled chosen again: a new seed for this visit, saved (browser only; the storage is passed in tests), so its other
 * pages (a song page's previous and next) keep to the new order.
 */
export function reshuffleVisit(session: Storage = globalThis.sessionStorage): string {
  const seed = newShuffleSeed();
  try {
    session.setItem(SHUFFLE_STORE, seed);
  } catch {
    // Not remembered: this page alone has it.
  }
  return seed;
}

/** The songs shuffled by `seed` (the same seed, the same order), as a new array; an unusable seed leaves them as they are. */
export function shuffleSongs<T>(songs: T[], seed: string | null): T[] {
  const n = Number(seed);
  if (seed === null || !Number.isInteger(n)) return songs;
  // mulberry32
  let a = n >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const out = [...songs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The landing wheel's order: the catalogue shuffled by this visit's seed (the Shuffled order), then sorted by `key`. A
 * song page's previous and next go by it too, so they step through the songs as the wheel lists them.
 */
export function landingOrder<T extends { title: string; year: number | null }>(songs: T[], seed: string | null, key: SortKey): T[] {
  return sortSongs(shuffleSongs(songs, seed), key);
}

/**
 * This visit's order, as any page reads it (browser only; the storages are passed in tests): the sort chosen this visit
 * (else Shuffled), and the visit's shuffle seed, made now if this is the visit's first page, so that the pages after it
 * (the landing page, other songs) all keep to the same order. A sort remembered in the browser before 2026-12-11
 * (`local`) is cleared, unused.
 */
export function visitOrder(session: Storage = globalThis.sessionStorage, local: Storage = globalThis.localStorage): { sort: SortKey; seed: string } {
  let saved: unknown = null;
  try {
    saved = session.getItem(SORT_STORE);
  } catch {
    // Blocked storage: the default order.
  }
  try {
    local.removeItem(SORT_STORE);
  } catch {
    // Blocked storage: nothing kept there either.
  }
  let seed: string | null = null;
  try {
    seed = session.getItem(SHUFFLE_STORE);
  } catch {
    // Blocked storage: a seed for this page alone.
  }
  if (seed === null) {
    seed = newShuffleSeed();
    try {
      session.setItem(SHUFFLE_STORE, seed);
    } catch {
      // Not remembered; fine.
    }
  }
  return { sort: isSortKey(saved) ? saved : "default", seed };
}
