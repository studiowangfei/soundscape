/**
 * The app's name on the landing page. It's wiped out of the fog on the backdrop (landing/wordmark-place.ts, drawn by
 * backdrops/variants.tsx wordmarkWriting: the Stage's landing pane), which is hidden from screen readers, so the page
 * keeps the name for them. (Until 2026-12-02 it was printed over the backdrop, small, in the backdrop's inverse grey.)
 */
export function Wordmark() {
  return <p className="sr-only">soundscape</p>;
}
