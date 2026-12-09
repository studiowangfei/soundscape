"use client";

import { useEffect, useRef } from "react";
import { onClaim, onGiveBack } from "./gesture";
import { SideSwipe, sideClaim, wheelAction } from "./landing/wheel";
import { keyClose, keyTurn, touchTurn, WheelTurn, type PageDir } from "./paging";

// For the whole visit, not per page: a trackpad swipe's momentum runs on into the next song's page.
const wheelTurn = new WheelTurn();

const page = () => document.scrollingElement ?? document.documentElement;
const atTop = () => page().scrollTop <= 0;
const atBottom = () => page().scrollTop + window.innerHeight >= page().scrollHeight - 1;
// An open card, or the share sheet (share/ShareSheet.tsx) over the page or a card: the page under them stays put.
const cardOpen = () => !!document.querySelector("[data-card-dialog], [data-share-sheet]");
const typingIn = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || !!t.closest("input, textarea, select"));
/** Where a gesture is never a turn: the open card, the share sheet, the Tune panel, form fields. */
const outOfBounds = (t: EventTarget | null) => typingIn(t) || (t instanceof Element && !!t.closest("[data-card-dialog], [data-share-sheet], [data-backdrop-ui]"));
/** Over the card row: it's swiped sideways, so up and down on it, by finger or trackpad, never turn. */
const onCards = (t: EventTarget | null) => t instanceof Element && !!t.closest("[data-card-row]");

/** Whether a wheel's `dy` scrolls something under `target`: a box that can still scroll that way, or the page. */
function scrollsWith(target: EventTarget | null, dy: number): boolean {
  for (let el = target instanceof Element ? target : null; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight + 1) continue;
    const oy = getComputedStyle(el).overflowY;
    if (oy !== "auto" && oy !== "scroll") continue;
    if (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0) return true;
  }
  return dy > 0 ? !atBottom() : !atTop();
}

/**
 * A song page's vertical gestures, turning it to the next or previous song (paging.ts has the rules): a finger's swipe,
 * a trackpad swipe or mouse wheel notch, ↑ / ↓. `onTurn` is called with the way to go.
 */
export function useSongTurn(onTurn: (dir: PageDir) => void) {
  const turn = useRef(onTurn);
  useEffect(() => {
    turn.current = onTurn;
  });

  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const action = wheelAction(e);
      // Pinches, sideways scrolls (the card row's), and what the card row took (a mouse wheel moves it) aren't turns.
      if (action === "ignore" || e.defaultPrevented || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      // A swipe over the cards never turns, its momentum included (blocked: WheelTurn sits the whole swipe out).
      const blocked = cardOpen() || outOfBounds(e.target) || onCards(e.target) || scrollsWith(e.target, e.deltaY);
      const dir = wheelTurn.wheel(e.deltaY, action, e.timeStamp, blocked);
      if (dir) turn.current(dir);
    };

    // A finger, from touchstart to touchend. Touch events go on even once the browser has taken the touch (to scroll),
    // which pointer events don't.
    let touch: { x: number; y: number; t: number; scroll: number; top: boolean; bottom: boolean; fog: boolean; multi: boolean; onRow: boolean } | null = null;
    const onTouchStart = (e: TouchEvent) => {
      if (touch) return void (touch.multi = true);
      const f = e.touches[0];
      if (e.touches.length !== 1 || !f || cardOpen() || outOfBounds(e.target)) return;
      touch = { x: f.clientX, y: f.clientY, t: e.timeStamp, scroll: page().scrollTop, top: atTop(), bottom: atBottom(), fog: false, multi: false, onRow: onCards(e.target) };
    };
    const onTouchEnd = (e: TouchEvent) => {
      const t = touch;
      const f = e.changedTouches[0];
      if (!t || !f || e.touches.length) return;
      touch = null;
      if (e.type === "touchcancel") return;
      const zoomed = (window.visualViewport?.scale ?? 1) > 1.01;
      const dir = touchTurn({ dx: f.clientX - t.x, dy: f.clientY - t.y, ms: e.timeStamp - t.t, fog: t.fog, multi: t.multi, scrolled: page().scrollTop !== t.scroll, atTop: t.top, atBottom: t.bottom, zoomed, onRow: t.onRow });
      if (dir) turn.current(dir);
    };
    // A finger wiping the fog (backdrops/variants.tsx) isn't swiping; unless the fog gives it back, finding it was a
    // swipe after all (its moves handled late).
    const offClaim = onClaim((_, who) => {
      if (who === "fog" && touch) touch.fog = true;
    });
    const offGiveBack = onGiveBack((_, who) => {
      if (who === "fog" && touch) touch.fog = false;
    });

    const onKey = (e: KeyboardEvent) => {
      const dir = keyTurn(e, { typing: typingIn(e.target), dialog: cardOpen(), canScrollUp: !atTop(), canScrollDown: !atBottom() });
      if (!dir) return;
      e.preventDefault();
      turn.current(dir);
    };

    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      offClaim();
      offGiveBack();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
}

/**
 * A two-finger swipe to the right on a song page: back to the wheel, as Close (`onBack`), so the wheel is a new page in
 * the history with nothing ahead of it (the browser's Back swipe had left the song ahead of it, and its Forward swipe
 * on the wheel then went there, not to the song in the middle: the user's, 2026-12-02). Sideways and still wheel
 * events are kept from the browser (sideClaim), but over the card row, which scrolls sideways itself (kept from it only
 * where it can't go further), an open card (it swipes to the next) and the Tune panel.
 */
export function useSongSwipeBack(onBack: () => void) {
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });

  useEffect(() => {
    const swipe = new SideSwipe(-1);
    const onWheel = (e: WheelEvent) => {
      const claim = sideClaim(e);
      if (!claim || cardOpen() || outOfBounds(e.target)) return;
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-card-row]") : null;
      if (row) {
        if (claim === "still" || !rowScrolls(row, e.deltaX)) e.preventDefault();
        return;
      }
      e.preventDefault();
      if (claim === "swipe" && swipe.wheel({ deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, wheelDeltaX: (e as WheelEvent & { wheelDeltaX?: number }).wheelDeltaX }, e.timeStamp)) back.current();
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, []);
}

/** Whether the card row can still scroll the way a wheel's `dx` goes. */
const rowScrolls = (row: HTMLElement, dx: number) => (dx > 0 ? row.scrollLeft + row.clientWidth < row.scrollWidth - 1 : row.scrollLeft > 0);

/** Typing in a text field: the player's slider (a range input) takes the arrows but not Escape. */
const typingText = (t: EventTarget | null) => typingIn(t) && !(t instanceof HTMLInputElement && t.type === "range");

/** Escape on a song page, back to all songs (paging.ts keyClose has the rules): `onClose` is called. Not from the Tune panel. */
export function useSongClose(onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest("[data-backdrop-ui]")) return;
      if (!keyClose(e, { typing: typingText(e.target), dialog: cardOpen(), fullscreen: !!document.fullscreenElement })) return;
      e.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
