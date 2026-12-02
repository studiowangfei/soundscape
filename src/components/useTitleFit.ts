"use client";

import { type RefObject, useLayoutEffect } from "react";
import { fitTitleSize } from "./song-top";

/** globals.css's `phone` variant: a phone either way up. */
const PHONE = "(max-width: 639px), (max-height: 500px)";

/** How many lines the element's text takes: its line boxes' tops, any within half the type's size counted as one. */
function linesOf(el: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  const tops = [...range.getClientRects()].map((r) => r.top).sort((a, b) => a - b);
  const near = parseFloat(getComputedStyle(el).fontSize) / 2;
  return tops.filter((t, i) => i === 0 || t - tops[i - 1] > near).length;
}

/**
 * A song page's title between Back and Share, on phones: set as big as fits it in two lines (song-top.ts, fitTitleSize),
 * through --title-fit, which only phones' font size reads (`phone:text-[length:var(--title-fit,25px)]`). Measured before
 * the page is painted, again when the room for it changes (the buttons' size arriving, the phone turned, a window
 * resized) and once the typefaces are in. `watch`: what the title is and how it's laid out; null leaves it be.
 */
export function useTitleFit(ref: RefObject<HTMLElement | null>, watch: string | null) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || watch === null) return;
    const phone = window.matchMedia(PHONE);
    const fit = () => {
      el.style.removeProperty("--title-fit");
      if (!phone.matches) return;
      const px = fitTitleSize((size) => (el.style.setProperty("--title-fit", `${size}px`), linesOf(el)));
      el.style.setProperty("--title-fit", `${px}px`);
    };
    fit();
    // Only a change of width matters (its height is what fitting changes); next frame, so the observer isn't re-fed
    // within its own notification.
    const box = el.parentElement ?? el;
    let width = box.clientWidth;
    let frame = 0;
    const room = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    room.observe(box);
    phone.addEventListener("change", fit);
    document.fonts.addEventListener("loadingdone", fit);
    return () => {
      room.disconnect();
      cancelAnimationFrame(frame);
      phone.removeEventListener("change", fit);
      document.fonts.removeEventListener("loadingdone", fit);
      el.style.removeProperty("--title-fit");
    };
  }, [ref, watch]);
}
