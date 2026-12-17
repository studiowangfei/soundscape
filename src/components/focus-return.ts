/**
 * Focus going back to what opened something once it closes: an open card's tile (CardGrid), the share sheet's button
 * (ShareSheet). Opened with a pointer, it comes back quiet, with no focus ring: Escape is a key, so a browser takes
 * closing with it for keyboard use and rings the opener (the user, 2026-12-16: "when using keyboard ESC to exit a clicked
 * state … there are these outline strokes around the click targets. remove those strokes"). Opened from the keyboard
 * (Tab to it, then Enter or Space), the ring stays, showing where you are. Quiet lasts until the focus moves on, or a key
 * that moves or presses is used there (globals.css: `[data-quiet-focus]` and the `keyfocus:` variant).
 */

/** Marks an element given focus back quietly. */
export const QUIET = "data-quiet-focus";

/** Keys that move or press. Escape isn't one: closing with it says nothing about how you got there. */
const NAV_KEYS = new Set(["Tab", "Enter", " ", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

export type InputMode = { keyboard: boolean };

/** Notes how the last press was made: a key that moves or presses (keyboard), or a pointer (mouse, finger, pen). */
export function noteInput(mode: InputMode, e: { type: string; key?: string }): void {
  if (e.type === "pointerdown") mode.keyboard = false;
  else if (e.type === "keydown" && e.key !== undefined && NAV_KEYS.has(e.key)) mode.keyboard = true;
}

const mode: InputMode = { keyboard: false };
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (e) => noteInput(mode, e), true);
  window.addEventListener("keydown", (e) => noteInput(mode, e), true);
}

/** Whether the last press was a key that moves or presses: ask as something opens. */
export const openedFromKeyboard = (): boolean => mode.keyboard;

/** What focus can go back to (an HTMLElement). */
export type FocusTarget = Pick<HTMLElement, "focus" | "setAttribute" | "removeAttribute"> & {
  addEventListener(type: "blur" | "keydown", fn: (e: { key?: string }) => void, options?: { signal?: AbortSignal }): void;
};

/**
 * Focus back to `el`, without scrolling. `keyboard`: what openedFromKeyboard said as it opened; if not, `el` is marked
 * quiet first (so no ring flashes) until it loses focus or a key that moves or presses is used on it.
 */
export function giveFocusBack(el: FocusTarget | null | undefined, keyboard: boolean): void {
  if (!el) return;
  if (!keyboard) {
    const done = new AbortController();
    const clear = () => {
      el.removeAttribute(QUIET);
      done.abort();
    };
    el.setAttribute(QUIET, "");
    el.addEventListener("blur", clear, { signal: done.signal });
    el.addEventListener("keydown", (e) => e.key !== undefined && NAV_KEYS.has(e.key) && clear(), { signal: done.signal });
  }
  el.focus({ preventScroll: true });
}
