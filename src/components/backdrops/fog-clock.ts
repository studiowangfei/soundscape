/**
 * The fog's own clock: the page's time, less every moment it has been paused. A card open over the page pauses it
 * (cards/CardGrid.tsx, from the card starting to grow until it's back in its tile, the user's choice of 2026-12-16):
 * behind the open card's dim and blur the fog's movement hardly shows, yet each change behind it had the whole blur
 * drawn again, every frame, and on a phone that held up the card's own animations. Paused, the fog's clocks sleep
 * (ticker.ts), the scene's push-in waits (variants.tsx), the cover's slow zoom waits (globals.css, html[data-fog-paused]),
 * and everything that reads the time through here (drips running, droplets growing, the mist thickening, wiped glass
 * fogging back over) picks up exactly where it stopped. Pure apart from the shared instance's clock and the
 * attribute, so it's tested in Node.
 */

export type FogClock = {
  /** Now, in the fog's time (ms). */
  now(): number;
  /** A recent moment on the page's clock (a frame's timestamp, ms, since the last resume) in the fog's time; while paused, the moment it paused. */
  at(real: number): number;
  /** A moment in the fog's time back on the page's clock (where an animation the page runs must start). */
  toReal(t: number): number;
  paused(): boolean;
  /** Pauses it, counted: it resumes once every pause has been let go. */
  pause(): void;
  resume(): void;
  /** Told as it pauses or resumes (not again while already so). Returns the unsubscribe. */
  onPause(fn: () => void): () => void;
  onResume(fn: () => void): () => void;
};

export function fogClock(realNow: () => number): FogClock {
  let total = 0; // ms paused before the current pause
  let since: number | null = null; // when the current pause began, on the page's clock
  let holds = 0;
  const paused = new Set<() => void>();
  const resumed = new Set<() => void>();
  const at = (real: number) => (since !== null && real >= since ? since : real) - total;
  const tell = (fns: Set<() => void>) => {
    for (const fn of [...fns]) fn();
  };
  return {
    now: () => at(realNow()),
    at,
    toReal: (t) => t + total,
    paused: () => since !== null,
    pause() {
      if (holds++ > 0) return;
      since = realNow();
      tell(paused);
    },
    resume() {
      if (holds === 0 || --holds > 0 || since === null) return;
      total += realNow() - since;
      since = null;
      tell(resumed);
    },
    onPause: (fn) => (paused.add(fn), () => void paused.delete(fn)),
    onResume: (fn) => (resumed.add(fn), () => void resumed.delete(fn)),
  };
}

/** The page's fog clock. */
export const fog = fogClock(() => performance.now());

/** Now in the fog's time: what the fog reads in place of performance.now(). */
export const fogNow = () => fog.now();

/** Pauses the fog for as long as it's held (a card open); returns the let-go. The page marks it (html[data-fog-paused]). */
export function holdFog(): () => void {
  fog.pause();
  const root = typeof document === "undefined" ? null : document.documentElement;
  root?.toggleAttribute("data-fog-paused", fog.paused());
  let done = false;
  return () => {
    if (done) return;
    done = true;
    fog.resume();
    root?.toggleAttribute("data-fog-paused", fog.paused());
  };
}
