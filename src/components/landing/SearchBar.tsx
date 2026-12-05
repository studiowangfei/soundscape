"use client";

import { useCallback, useRef, useState } from "react";
import { BarGlyph, BarPane, GlyphSvg, useGlassIcons, useIconBar } from "../GlassIcon";
import { Hit, ICON_HOVER } from "../icon";
import { glyphSize, iconsInBar, type Glyph } from "../icon-style";
import { barBox, barOutline, barParts, circleLayout, type SearchBarLook } from "./settings";
import type { SortKey } from "./sort";
import { SortMenu } from "./SortMenu";

export type SearchBarProps = {
  /** The wheel's text size at the centre, px. */
  size: number;
  /** What the bar's height round the title is in em of, px (the wheel's barText: the titles' size on wide screens); `size` when not given. */
  text?: number;
  /** How wide the centred title is right now, px (it follows the wheel as it turns). */
  titleWidth: number;
  look: SearchBarLook;
  /** Narrow screens: padding and gaps in px (see COMPACT_BAR). */
  compact?: boolean;
  /** Faded out (the wheel is travelling through several songs). */
  hidden: boolean;
  /** The wheel's order (the funnel's sort menu), and choosing another. */
  sort: SortKey;
  onSort: (key: SortKey) => void;
  /** The arrow: open the song in the bar. */
  onGo: (newTab: boolean) => void;
};

/**
 * The bar round the wheel's centred song (the search bar, as the Figma design names it; its search lives on in the git
 * tag search-bar-v1, its dice in dice-v1): a rounded outline that fits the title, following the wheel as it turns, a
 * funnel on the left and an arrow on the right; its look comes from the Tune panel. The funnel opens the sort menu
 * (SortMenu); the arrow opens the song. It fades out while the wheel travels through several songs, and back in as it
 * arrives. The icons take a fingertip-sized tap round them, however small they're drawn. With Tune → Icons it's Liquid
 * Glass (Tune → Search bar glass), with no stroke: its icons either straight on the bar, as iOS draws a search field's,
 * or moved out of it into glass circles of their own either side of a capsule round the title, as iOS sets a toolbar's
 * buttons by its search field (circleLayout). The bar's glass is drawn under the wheel's titles (SearchBarGlass); the
 * circles, fully opaque (a half-opaque pane would cut their glass off from the page behind), are the buttons themselves.
 */
export function SearchBar({ size, text = size, titleWidth, look, compact = false, hidden, sort, onSort, onGo }: SearchBarProps) {
  const root = useRef<HTMLDivElement>(null);
  const funnel = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const closeMenu = useCallback(() => setMenu(false), []);
  // Sized as in the Figma design, in em of the wheel's text; the icons centred on the bar.
  const parts = barParts(look, size, compact);
  const glass = useGlassIcons();
  const barStyle = useIconBar();
  const inBar = glass && iconsInBar(barStyle);
  const circles = glass && !inBar ? circleLayout(look, size, compact, titleWidth, text) : null;
  const button = circles ? circles.disc : parts.icon;
  const icon = (opacity: number) => ({ width: button, height: button, "--icon": look.iconColor, "--icon-a": opacity }) as React.CSSProperties;
  const iconClass = `relative shrink-0 cursor-pointer text-[rgb(var(--icon))] ${glass ? "" : ICON_HOVER} ${circles ? "rounded-full" : ""} ${hidden ? "pointer-events-none" : "pointer-events-auto"}`;
  const drawn = (glyph: Glyph, on = false) =>
    circles ? (
      <BarPane height={circles.disc} disc on={on} className="absolute inset-0" style={{ opacity: FADED }}>
        <GlyphSvg glyph={glyph} size={glyphSize(circles.disc)} />
      </BarPane>
    ) : inBar ? (
      <BarGlyph glyph={glyph} size={parts.icon} on={on} />
    ) : null;

  return (
    <div
      ref={root}
      className="pointer-events-none absolute top-1/2 left-1/2 flex items-center rounded-full border-solid"
      style={
        circles
          ? // The circles fade by themselves (FADED): this, faded, would cut their glass off from the page.
            { width: circles.width, height: circles.capsule.height, transform: "translate(-50%, -50%)", ...fade(hidden) }
          : {
              // The stroke is inside the outline (border-box) and the padding counts from the outline, as in the design.
              ...barBox(look, size, compact, titleWidth, text),
              borderWidth: look.stroke,
              borderColor: barOutline(look, glass),
              padding: `0 ${Math.max(0, parts.padX - look.stroke)}px`,
              transform: "translate(-50%, -50%)",
              ...fade(hidden),
              opacity: FADED,
            }
      }
    >
      <button
        ref={funnel}
        type="button"
        aria-label="Sort songs"
        title="Sort"
        aria-haspopup="menu"
        aria-expanded={menu}
        onMouseDown={keepFocus}
        onClick={() => setMenu((m) => !m)}
        className={iconClass}
        style={icon(menu ? 1 : look.searchOpacity)}
      >
        <Hit size={button} />
        {drawn("sort", menu) ?? (
          <>
            {/* Phosphor's funnel-simple (MIT; svg/funnel-simple.svg) as the Figma design draws it: 50 × 32 in its 64 box. */}
            <svg viewBox="0 0 64 64" fill="currentColor" className="h-full w-full">
              <path d="M48.07 32c0 .61-.19 1.19-.52 1.62-.34.43-.79.67-1.26.67H17.71c-.47 0-.93-.24-1.26-.67-.33-.43-.52-1.01-.52-1.62s.19-1.19.52-1.62c.33-.43.79-.67 1.26-.67h28.58c.47 0 .92.24 1.26.67.33.43.52 1.01.52 1.62ZM55.21 16H8.79c-.47 0-.93.24-1.26.67-.34.43-.53 1.01-.53 1.62s.19 1.19.53 1.62c.33.43.79.67 1.26.67h46.42c.47 0 .93-.24 1.26-.67.34-.43.53-1.01.53-1.62s-.19-1.19-.53-1.62c-.33-.43-.79-.67-1.26-.67ZM37.36 43.43H26.64c-.47 0-.93.24-1.26.67-.34.43-.52 1.01-.52 1.62s.18 1.19.52 1.62c.33.43.79.67 1.26.67h10.72c.47 0 .93-.24 1.26-.67.34-.43.52-1.01.52-1.62s-.18-1.19-.52-1.62c-.33-.43-.79-.67-1.26-.67Z" />
            </svg>
          </>
        )}
      </button>
      <SortMenu anchor={funnel} under={root} open={menu} value={sort} onChange={onSort} onClose={closeMenu} />
      {/* The title in between is the wheel's own (with circles, the capsule round it is SearchBarGlass). */}
      <div className="min-w-0 flex-1" style={circles ? undefined : { margin: `0 ${parts.gap}px` }} />
      <button type="button" aria-label="Open this song" onMouseDown={keepFocus} onClick={(e) => onGo(e.metaKey || e.ctrlKey)} className={iconClass} style={icon(look.arrowOpacity)}>
        <Hit size={button} />
        {drawn("arrow") ?? (
          <>
            {/* Phosphor's arrow-circle-right (MIT; svg/arrow-circle-right.svg) in its own box, as the design places it. */}
            <svg viewBox="0 0 256 256" fill="currentColor" className="h-full w-full">
              <path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm45.66-93.66a8,8,0,0,1,0,11.32l-32,32a8,8,0,0,1-11.32-11.32L148.69,136H88a8,8,0,0,1,0-16h60.69l-18.35-18.34a8,8,0,0,1,11.32-11.32Z" />
            </svg>
          </>
        )}
      </button>
    </div>
  );
}

/**
 * The bar's glass, with Tune → Icons' Liquid Glass (Tune → Search bar glass): the whole bar with the icons in it, or the
 * capsule round the title between the circles. It's drawn behind the wheel's titles, so the centred title sits on the
 * glass, sharp, rather than frosted over by it; the icons stay in front (SearchBar). Fades with the bar.
 */
export function SearchBarGlass({ size, text = size, titleWidth, look, compact = false, hidden }: Pick<SearchBarProps, "size" | "text" | "titleWidth" | "look" | "compact" | "hidden">) {
  const glass = useGlassIcons();
  const barStyle = useIconBar();
  if (!glass) return null;
  const inBar = iconsInBar(barStyle);
  const box = inBar ? barBox(look, size, compact, titleWidth, text) : circleLayout(look, size, compact, titleWidth, text).capsule;
  const faded = fade(hidden);
  return (
    <BarPane
      height={box.height}
      // Its width follows the wheel as it turns: the lens's map is drawn in 32 px steps, and stretched.
      quantize={32}
      // Between the circles, the title's capsule lights up under the pointer as they do (not while it's faded out).
      hover={inBar ? undefined : !hidden}
      className="pointer-events-none absolute top-1/2 left-1/2"
      style={{ ...box, transform: "translate(-50%, -50%)", ...faded, opacity: FADED, ...(inBar ? {} : { transition: `${faded.transition}, ${PANE_HOVER}` }) }}
    />
  );
}

// The circles' hover, for the capsule (globals.css .glass-disc): frosting over as a card's tile does, its fill a touch lighter.
const PANE_HOVER = "backdrop-filter var(--hover-ms, 600ms) ease, -webkit-backdrop-filter var(--hover-ms, 600ms) ease, background-color var(--hover-ms, 600ms) ease";

// Out quickly once the wheel is travelling, back in gently as it arrives: --bar-fade, which the bar, or with circles each
// glass pane, applies to itself with the page's own fade (FADED). A parent fading would cut the glass in it off from the
// page behind, and it would snap to glass once the fade was over (globals.css --page-fade).
const fade = (hidden: boolean) => ({ "--bar-fade": hidden ? 0 : 1, transition: hidden ? "--bar-fade 120ms ease-out" : "--bar-fade 280ms ease-in" }) as React.CSSProperties & { transition: string };
const FADED = "calc(var(--page-fade, 1) * var(--bar-fade, 1))";

// A click leaves the focus where it was, so the arrow keys still turn the wheel (they do when nothing has focus).
const keepFocus = (e: React.MouseEvent) => e.preventDefault();
