/**
 * The open card's room in the window (cards/CardDetail.tsx, globals.css .card-stage): the margin it keeps above and
 * below, on phones (under 640 px wide, on top of the notch and the home indicator) and on wider screens, set in
 * Tune → Cards and remembered in this browser; the fades where its scrolling content meets the pinned label and
 * source line; and whether a poster or video stays pinned over the text. Pure, so it's tested in Node.
 */
import type { Param } from "../backdrops/params";

/** 48 px on phones, 40 px wider, to start (the user, 2026-12-16: tuned on the phone, then baked). */
export const OPEN_CARD_MARGIN_PHONE: Param = { key: "openMarginPhone", label: "Open card margin, phones", min: 0, max: 120, step: 4, value: 48, unit: "px" };
export const OPEN_CARD_MARGIN_WIDE: Param = { key: "openMarginWide", label: "Open card margin, wider", min: 0, max: 120, step: 4, value: 40, unit: "px" };
export const OPEN_CARD_MARGIN_PHONE_STORE = "soundscape.openCard.marginPhone";
export const OPEN_CARD_MARGIN_WIDE_STORE = "soundscape.openCard.marginWide";

/** A saved margin within `spec`'s range; nothing saved, or something that isn't a number, is its default. */
export function readMargin(saved: string | null, spec: Param): number {
  const n = saved === null || saved.trim() === "" ? NaN : Number(saved);
  return Number.isFinite(n) ? Math.min(spec.max, Math.max(spec.min, n)) : spec.value;
}

/** Both margins as saved (`get` reads this browser's store). */
export const openCardMargins = (get: (key: string) => string | null) => ({
  phone: readMargin(get(OPEN_CARD_MARGIN_PHONE_STORE), OPEN_CARD_MARGIN_PHONE),
  wide: readMargin(get(OPEN_CARD_MARGIN_WIDE_STORE), OPEN_CARD_MARGIN_WIDE),
});

/** How deep (px) the content fades out under the pinned label and over the pinned source line, at the most. */
export const FADE = 24;

/** The fades at the scrolling content's top and bottom: as deep as it's scrolled from that edge, up to FADE, so
 * content that fits has none and a fade grows in as you scroll away from its edge. */
export function edgeFades(scrollTop: number, scrollHeight: number, clientHeight: number): { top: number; bottom: number } {
  const clamp = (v: number) => Math.min(FADE, Math.max(0, v));
  return { top: clamp(scrollTop), bottom: clamp(scrollHeight - clientHeight - scrollTop) };
}

/** The least room (px) the text keeps under a pinned poster or video: about a headline and two lines. */
export const MIN_TEXT_ROOM = 160;

/** Whether a poster or video (`media` px tall) stays pinned at the card's top, only the text under it scrolling: while
 * that leaves the text MIN_TEXT_ROOM in a card at most `room` px tall whose other pinned parts (its source line) take
 * `rest`. On a shorter window (a phone turned sideways) the picture scrolls with the text instead. */
export function pinsMedia(room: number, rest: number, media: number): boolean {
  return room - rest - media >= MIN_TEXT_ROOM;
}
