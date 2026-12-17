/**
 * Moving from an open card to the one beside it (arrow keys, a sideways swipe): the two sit side by side, a card-width
 * apart, and slide along together in one move, each fading by how far it is from the middle (so the one going out is
 * gone as it comes to rest beside the window's middle). Pure, so it's tested in Node; CardDetail runs it.
 */

/** How far along the next card waits (px): a card's width and the gap between the two. */
export const pagerStep = (width: number) => width + 24;

/** A card's opacity `x` px from the middle: solid there, gone a whole step along. */
export const pagerFade = (x: number, step: number) => Math.min(1, Math.max(0, 1 - Math.abs(x) / step));

/** How far a sideways swipe, a finger's or a trackpad's, must go (px) to move to the next card. */
export const SWIPE_DISTANCE = 80;
/** Wheel events further apart than this (ms) are different swipes; a mouse wheel's notches, different spins. */
const SWIPE_GAP = 180;
const SPIN_GAP = 250;
/** After moving on, nothing does for this long (ms): the next card arriving can hold a swipe's momentum back. */
const SETTLE_MS = 500;
/** At either end of the row, the card follows a quarter of the way. */
const GIVE = 0.25;

/**
 * A trackpad's sideways swipe (or a mouse wheel's sideways notch) over the open card, as a finger's swipe moves it: the
 * card follows the fingers (`drag`: where it goes, px; at either end of the row only a little), and once it has gone
 * SWIPE_DISTANCE moves on (`go`: 1, the next card), the next sliding in. A swipe that stops short is left where it
 * stopped: the card springs back once the wheel pauses. One card a swipe: after moving on, the rest of the swipe (its
 * momentum runs on into the next card) does nothing until the wheel pauses, and nothing moves on for SETTLE_MS. A
 * mouse wheel's notch moves on at once, one card a spin. One for the whole visit (CardDetail): the next card is a new
 * CardDetail, under the same swipe.
 */
export class SidewaysWheel {
  private s = { at: -Infinity, done: false, raw: 0, wentAt: -Infinity };

  /**
   * A wheel event: `dx` its deltaX (the fingers going left, positive with natural scrolling: on to the next card),
   * `notch` a mouse wheel's (landing/wheel.ts wheelAction), `x` where the card is now (px), `open` whether there's a
   * card that way. null: nothing to do.
   */
  wheel(dx: number, notch: boolean, now: number, x: number, open: (dir: -1 | 1) => boolean): { drag: number } | { go: -1 | 1 } | null {
    const s = this.s;
    if (dx === 0) return null;
    const gap = now - s.at;
    s.at = now;
    if (gap > (notch ? SPIN_GAP : SWIPE_GAP)) Object.assign(s, { done: false, raw: x });
    if (now - s.wentAt < SETTLE_MS) s.done = true;
    if (s.done) return null;
    if (notch) {
      s.done = true;
      const dir: -1 | 1 = dx > 0 ? 1 : -1;
      return open(dir) ? this.went(dir, now) : null;
    }
    s.raw -= dx;
    const dir: -1 | 1 = s.raw < 0 ? 1 : -1;
    if (!open(dir)) return { drag: s.raw * GIVE };
    if (Math.abs(s.raw) > SWIPE_DISTANCE) {
      s.done = true;
      return this.went(dir, now);
    }
    return { drag: s.raw };
  }

  private went(dir: -1 | 1, now: number) {
    this.s.wentAt = now;
    return { go: dir };
  }
}

/**
 * How quickly two cards let go of mid-swipe settle (rad/s): from rest, 90% of the way in 0.13 s, at rest by 0.31 s. As
 * stiff as this so they pass the middle, both half faded, as quickly as the arrow keys' slide does (PAGER, CardDetail):
 * at 15 they took twice as long over it, and the page behind flashed through (the user, 2026-12-16: only swipes did).
 */
const PAGER_OMEGA = 30;

/**
 * The spring two cards slide along on once a swipe lets them go (a finger, a trackpad's fingers; the user's choice,
 * 2026-12-16: "carry finger speed"), `remaining` px short of where they come to rest (+: still to go rightwards), the
 * swipe going `velocity` px/s as it let go (+: rightwards). They set off at that speed, so nothing jumps or stalls as
 * the finger lifts: from rest if it was going back the other way, and no faster than they can go without passing
 * where they come to rest (ω × remaining). Critically damped: no bounce. For motion's animate.
 */
export function pagerSpring(remaining: number, velocity: number) {
  const toward = Math.sign(velocity) === Math.sign(remaining) ? Math.min(Math.abs(velocity), PAGER_OMEGA * Math.abs(remaining)) : 0;
  return { type: "spring" as const, stiffness: PAGER_OMEGA ** 2, damping: 2 * PAGER_OMEGA, mass: 1, velocity: toward ? Math.sign(remaining) * toward : 0 };
}

/** How far an open card must be pulled down (px), by a finger or a trackpad's fingers, to put it away. */
export const PULL_DISTANCE = 120;

/**
 * A trackpad's two-finger swipe down over the open card puts it away as a finger's drag down does (the user,
 * 2026-12-16: "similar to how it works on mobile"): with the card's text scrolled right up (or nothing to scroll), the
 * card follows the fingers down (`pull`: how far, px) and, once it has gone PULL_DISTANCE, closes (`close`); a pull that
 * stops short is left where it stopped, and the card springs back once the wheel pauses. Back up again within the swipe
 * takes the pull back (the text doesn't scroll meanwhile). A swipe is a pull or not from its first event that moves: one
 * down (wheel deltaY < 0, scrolling up: the fingers going down with natural scrolling), mostly down, with the text at the
 * top, or with the card still pulled (caught springing back, taken from where it is). So a swipe that scrolled the text
 * up and ran on into the top stops there, its momentum included, as a sheet on a phone does. A mouse wheel never pulls
 * (CardDetail only asks for a trackpad's). One per open card.
 */
export class PullWheel {
  private s: { at: number; kind: "pull" | "other" | null; pull: number } = { at: -Infinity, kind: null, pull: 0 };

  /**
   * A wheel event: `dx`, `dy` its deltas, `top` whether the card's text is scrolled right up, `y` how far the card is
   * pulled down now (px). null: not a pull (the text's to scroll, or a sideways swipe's).
   */
  wheel(dx: number, dy: number, now: number, top: boolean, y: number): { pull: number } | { close: true } | null {
    const s = this.s;
    if (now - s.at > SWIPE_GAP) Object.assign(s, { kind: null, pull: y });
    s.at = now;
    if (s.kind === null && (dx !== 0 || dy !== 0)) s.kind = Math.abs(dy) > Math.abs(dx) && (y > 0 || (top && dy < 0)) ? "pull" : "other";
    if (s.kind !== "pull") return null;
    s.pull = Math.max(0, s.pull - dy);
    if (s.pull < PULL_DISTANCE) return { pull: s.pull };
    s.kind = "other";
    return { close: true };
  }
}
