"use client";

import { useRef, type RefObject } from "react";
import { DRAWING } from "./icon";
import { closeCircle, songIconBox, type SearchBarLook } from "./landing/settings";
import type { useWheelLayout } from "./landing/useWheelLayout";
import { songType, titleInkDrop, type SongTop } from "./song-top";
import { TitleWords } from "./TitleWords";
import { useTitleFit } from "./useTitleFit";

/**
 * A song page's title, as the page lays it out (SongView), and the same laid out unseen on the landing page
 * (SongTitleProbe), so a title flying there from the wheel knows where it's going the moment it's opened
 * (TitleFlight.tsx).
 */

/** Which kind of top a song page has (Tune → Song page): the title between Back and Share; and centred between them. */
export const songTopKinds = (top: SongTop) => ({ flanked: top === "between" || top === "centred" || top === "foot", centred: top === "centred" || top === "foot" });

/**
 * The corner buttons' size: drawn as big as the landing page's sort and arrow, so sized from the landing wheel's text.
 * With Tune → Icons' Liquid Glass a circle (`disc`) 80% as big as the search bar's sort and arrow, in their glass; its
 * box is then 16/13 of it, as the outline's ring is 13/16 of its box, so the page lines up with it the same way
 * (--corner-box). Glass or outlined, never more than 60px across (SONG_ICON_MAX), and 44 on phones either way up
 * (SONG_ICON_PHONE, as globals.css's `phone`: narrow, or 500px tall at most).
 */
export function songCornerBox(layout: ReturnType<typeof useWheelLayout>, look: SearchBarLook, glass: boolean) {
  const short = layout.view.h > 0 && layout.view.h <= 500;
  const disc = layout.ready && glass ? closeCircle(look, layout.geo.centerSize, layout.compact, short) : null;
  const box = disc ? disc / DRAWING : layout.ready ? songIconBox(layout.geo.centerSize, layout.compact || short) : null;
  return { disc, box };
}

/**
 * What the page's <main> sets for its top. On phones held upright the close button's circle (or ring) sits as far in
 * from the right, and down from the top, as the title from the left (the page's margin, --page-x): its box, 3/32 wider
 * than the circle each side, goes out by that much (--corner-right, --corner-top); still clear of a notch or the status
 * bar. --head-top: where the title's capitals start, 40px down on desktops and tablets, level with the close button's
 * circle on phones (its corner plus the 3/32 of its box above the circle), which clears the status bar; the Back and
 * Share circles' tops with Tune → Song page's other tops. With the title centred between them (Tune → Song page) the
 * page's margin is that, once the window is wider than tall, so Back and Share stand as far in from the sides as down
 * from the top, the cards' row starting under Back (the user's, 2026-12-02); on phones held upright it's both already.
 * With `--corner-box` (the buttons' box, px) set alongside.
 */
export const songTopVars = (centred: boolean) =>
  `[--head-top:2.5rem] phone:[--head-top:calc(var(--corner-top)_+_var(--corner-box,40px)*3/32)] max-sm:[--corner-right:calc(max(var(--page-x),env(safe-area-inset-right))_-_var(--corner-box,40px)*3/32)] max-sm:[--corner-top:max(calc(var(--page-x)_-_var(--corner-box,40px)*3/32),calc(env(safe-area-inset-top)_+_0.5rem))] ${centred ? "wide:[--page-x:var(--head-top)]" : ""}`;

/**
 * The header's style: the title's and artist's sizes off phones, growing with the window past a 1512 px MacBook's width
 * (song-top.ts songType: --song-title, --song-title-close for Close's and Below's bigger title, --song-artist); and its
 * side padding: between Back and Share, the lines stop the close button's gap short of them.
 */
export const songHeaderStyle = (flanked: boolean) =>
  ({
    "--song-title": songType(40),
    "--song-title-close": songType(48),
    "--song-artist": songType(24),
    ...(flanked
      ? {
          paddingLeft: `calc(max(var(--page-x), env(safe-area-inset-left)) + var(--corner-box, 40px) * 13 / 16 + var(--close-gap))`,
          paddingRight: `calc(max(var(--page-x), env(safe-area-inset-right)) + var(--corner-box, 40px) * 13 / 16 + var(--close-gap))`,
        }
      : {}),
  }) as React.CSSProperties;

/** The header's own classes for the top (its alignment, and with Close the room beside it). */
export const songHeaderClass = (top: SongTop) => {
  const { centred } = songTopKinds(top);
  return top === "close" ? "px-beside-close pt-(--head-top)" : top === "below" ? "px-page" : centred ? "text-center" : "phone:text-center";
};

/**
 * The title itself, for each top (see SongView's header for how each is set). `style`: added to its own (the page hides
 * it while a copy flies onto it).
 */
export function SongTitle({ title, top, titleRef, style }: { title: string; top: SongTop; titleRef: RefObject<HTMLHeadingElement | null>; style?: React.CSSProperties }) {
  const { centred } = songTopKinds(top);
  const drop = { "--ink-drop": `${titleInkDrop(title)}em` } as React.CSSProperties;
  if (top === "between")
    return (
      <h1 style={{ ...drop, ...style }} ref={titleRef} className="mt-[calc(var(--head-top)_+_var(--ink-drop)_+_8px)] font-serif text-[length:var(--song-title,40px)] leading-[1.24] font-medium [text-box:trim-start_cap_alphabetic] text-white phone:mt-[calc(var(--head-top)_+_var(--corner-box,40px)*13/32_-_0.56em)] phone:text-[length:var(--title-fit,25px)] phone:text-balance phone:[text-box:normal]">
        <TitleWords text={title} />
      </h1>
    );
  if (centred)
    return (
      <h1 style={{ ...drop, ...style }} ref={titleRef} className="mt-[calc(var(--head-top)_+_var(--ink-drop)_+_0.2em)] font-serif text-[length:var(--song-title,40px)] leading-[1.24] font-medium text-balance [text-box:trim-start_cap_alphabetic] text-white phone:text-[length:var(--title-fit,25px)]">
        <TitleWords text={title} />
      </h1>
    );
  return (
    <h1
      className={`font-serif text-[length:var(--song-title-close,48px)] leading-[1.24] font-medium text-white phone:text-[36px] ${top === "close" ? "[text-box:trim-start_cap_alphabetic]" : ""}`}
      ref={titleRef}
      style={{ ...(top === "below" ? { marginTop: "calc(var(--head-top) + var(--corner-box, 40px) * 13 / 16 + 20px)" } : {}), ...style }}
    >
      <TitleWords text={title} />
    </h1>
  );
}

/** The artist's line under the title, for each top (the song page's, and SongTitleProbe's). */
export const songArtistClass = (flanked: boolean) => (flanked ? "mt-2 text-[length:var(--song-artist,24px)] leading-normal text-white phone:text-[16px]" : "mt-1 text-[length:var(--song-artist,24px)] text-white phone:text-[21px]");

/**
 * The song page's title and artist laid out unseen, where and as the page will lay them (`top`, the corner buttons'
 * `box`), over the landing page: so the title flying from the wheel, and its artist with it, know where they're going at
 * once. `titleRef`: its h1; `artistRef`: the artist's text.
 */
export function SongTitleProbe({ title, artist, top, box, titleRef, artistRef }: { title: string; artist: string; top: SongTop; box: number | null; titleRef: RefObject<HTMLHeadingElement | null>; artistRef: RefObject<HTMLSpanElement | null> }) {
  const { flanked, centred } = songTopKinds(top);
  useTitleFit(titleRef, flanked ? `${top} ${title} ${box}` : null);
  return (
    <div aria-hidden className={`pointer-events-none invisible fixed inset-x-0 top-0 ${songTopVars(centred)}`} style={{ "--corner-box": box ? `${box}px` : undefined } as React.CSSProperties}>
      <header style={songHeaderStyle(flanked)} className={songHeaderClass(top)}>
        <SongTitle title={title} top={top} titleRef={titleRef} />
        <p className={songArtistClass(flanked)}>
          <span ref={artistRef}>{artist}</span>
        </p>
      </header>
    </div>
  );
}

/** Refs for SongTitleProbe's h1 and artist. */
export const useProbeRef = () => useRef<HTMLHeadingElement>(null);
export const useProbeArtistRef = () => useRef<HTMLSpanElement>(null);
