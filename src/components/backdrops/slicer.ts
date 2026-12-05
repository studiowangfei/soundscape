/**
 * Main-thread work cut into slices between frames, so whatever is moving keeps moving: the landing page's wheel, still
 * turning as its next cover is made ready (variants.tsx). Call the returned pause() between pieces of the work: it goes
 * straight on while this slice is within `budget` ms, else waits until the next frame has been drawn and starts a new
 * slice there. It says false (give up) once `stale()` does: a newer build has started. An Infinity budget never waits.
 */
export function slicer(stale: () => boolean, budget = 6, now = () => performance.now(), nextFrame = afterFrame) {
  let start = now();
  return async () => {
    if (stale()) return false;
    if (now() - start >= budget) {
      await nextFrame();
      start = now();
    }
    return !stale();
  };
}

/** Once the next frame has been drawn (or after 50 ms, should no frames come: a tab in the background). */
export function afterFrame() {
  return new Promise<void>((go) => {
    const late = setTimeout(go, 50);
    requestAnimationFrame(() => {
      clearTimeout(late);
      setTimeout(go, 0);
    });
  });
}
