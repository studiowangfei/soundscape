/**
 * Tune → Copy tuned values: every setting saved in this browser (the Tune panels' on the landing page and the song
 * pages, one store for both, under "soundscape."), to hand on as they are (the user's, 2026-12-02). A comment being
 * written (soundscape.visitorDraft.…) is saved there too but isn't a setting. Pure, so it's tested in Node; TunePanel
 * reads the store and copies the text.
 */
const PREFIX = "soundscape.";
const NOT_SETTINGS = ["soundscape.visitorDraft."];

/** The settings among saved `entries` (key, value as saved), in key order, each value read as JSON where it is JSON. */
export function tunedValues(entries: [string, string][]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, raw] of [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!key.startsWith(PREFIX) || NOT_SETTINGS.some((p) => key.startsWith(p))) continue;
    try {
      out[key] = JSON.parse(raw);
    } catch {
      out[key] = raw;
    }
  }
  return out;
}

/** What Copy puts on the clipboard: those settings as indented JSON. */
export const tunedValuesText = (entries: [string, string][]) => JSON.stringify(tunedValues(entries), null, 2);
