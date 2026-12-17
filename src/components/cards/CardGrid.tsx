"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CardDetail } from "./CardDetail";
import { CardTile } from "./CardTile";
import type { RowCard } from "./row";
import type { MobileCard } from "./variants";
import { wheelAction } from "../landing/wheel";
import { useStage } from "../backdrops/Stage";
import { holdFog } from "../backdrops/fog-clock";
import { giveFocusBack, openedFromKeyboard } from "../focus-return";

/** A tile's width plus the gap after it: one step along the row. */
const STEP = 250 + 13;

/**
 * The song's cards in one row along the foot of the page, running off its right edge (13px apart, snapping card by
 * card). One card opens at a time: its tile hides while the open card (CardDetail) grows out of it and shrinks back.
 * Fingers and sideways trackpad swipes scroll the row natively; a swipe past either end never turns into the
 * browser's back/forward (overscroll-x-contain). Up and down on it, a finger's or a trackpad's, do nothing (they turn
 * the song elsewhere: useSongTurn), but for a mouse wheel, which has no other way along the row: over it, it moves the
 * row a card per notch. `cards`: the song's own, then visitors' comments, then the end card (row.ts). `mobile`: the cards' variant on
 * phones (Tune → Cards). `style`: the row's own (the page's exit drift). `slug`: the song, for the open card's address.
 * `openOnArrival`: a card to open once the cards have come in (the page was reached by its address: app/songs/[slug]/[card]).
 */
export function CardGrid({ cards, slug, openOnArrival, mobile = "standard", className = "", style }: { cards: RowCard[]; slug: string; openOnArrival?: string; mobile?: MobileCard; className?: string; style?: React.CSSProperties }) {
  const short = mobile === "short";
  // The cards rise once the page's arrival has got going (partway into the cover's move, coming from another page).
  const { entranceDelay } = useStage();
  const [delay] = useState(entranceDelay);
  // The open card, and the side it came in from when it was swiped to (0: opened from its tile), with where the last
  // card was then (so the two keep a step apart) and how fast the swipe that moved on was going as it let go (`fling`,
  // px/s: both set off at it; none for the arrow keys). Each opening is its own CardDetail (`uid`).
  const [opened, setOpened] = useState<{ id: string; uid: number; enter: -1 | 0 | 1; from: number; fling?: number } | null>(null);
  // The cards on their way out, beside the one coming in (still the same CardDetail, so nothing redraws).
  const [leaving, setLeaving] = useState<{ id: string; uid: number; enter: -1 | 0 | 1; dir: -1 | 1; fling?: number }[]>([]);
  const uid = useRef(0);
  const openId = opened?.id ?? null;
  const at = cards.findIndex((c) => c.id === openId);
  const open = at >= 0 ? cards[at] : undefined;
  const row = useRef<HTMLDivElement>(null);
  const tiles = useRef(new Map<string, HTMLElement>());
  // Whether the open card was opened from the keyboard: closing, its tile gets focus back with a ring only then.
  const fromKeyboard = useRef(false);
  // The tile a card that just closed goes back to.
  const focusBack = useRef<HTMLElement | null>(null);

  // A tile pressed: its card opens. The same function every render, so the tiles (memo) aren't drawn again for it.
  const openTile = useCallback((id: string, el: HTMLElement) => {
    tiles.current.set(id, el);
    fromKeyboard.current = openedFromKeyboard();
    setOpened({ id, uid: ++uid.current, enter: 0, from: 0 });
  }, []);

  // The fog behind holds still from a card starting to grow out of its tile until the last one is back in it, moving on
  // from card to card included (backdrops/fog-clock.ts), and goes on from there. Before the first frame of the opening.
  const cardUp = opened !== null || leaving.length > 0;
  useLayoutEffect(() => (cardUp ? holdFog() : undefined), [cardUp]);

  // A card closed: focus back to its tile once the tile shows again, in the commit that unhides it (a frame's wait, as
  // before, could come first, and a hidden tile can't take focus: it went to the page instead).
  useEffect(() => {
    if (opened || !focusBack.current) return;
    giveFocusBack(focusBack.current, fromKeyboard.current);
    focusBack.current = null;
  }, [opened]);

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || wheelAction(e) !== "notch") return; // sideways, or a trackpad's
      e.preventDefault(); // a mouse wheel's notch: the row's, even at its ends (not a turn)
      const atEnd = e.deltaY > 0 ? el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 : el.scrollLeft <= 0;
      if (!atEnd) el.scrollBy({ left: Math.sign(e.deltaY) * STEP, behavior: "smooth" });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Reached by a card's address: once that card's tile has risen into place (the cards' entrance), it opens as a tap
  // opens it, growing out of its tile, brought into view in the row first (the row only, never the page). Once.
  useEffect(() => {
    const tile = openOnArrival ? row.current?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(openOnArrival)}"]`) : null;
    if (!tile || !openOnArrival) return;
    let gone = false;
    void Promise.all(tile.getAnimations().map((a) => a.finished)).then(() => {
      const el = row.current;
      if (gone || !el) return;
      const [r, t] = [el.getBoundingClientRect(), tile.getBoundingClientRect()];
      el.scrollBy({ left: t.left - r.left - (r.width - t.width) / 2, behavior: "instant" });
      tiles.current.set(openOnArrival, tile);
      fromKeyboard.current = false;
      setOpened({ id: openOnArrival, uid: ++uid.current, enter: 0, from: 0 });
    }, () => {});
    return () => void (gone = true);
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Where the open card's tile is, and its frost if a hover has changed it (data-frost: glass/Glass.tsx frostTo).
  const tileBox = () => {
    const el = openId ? tiles.current.get(openId) : undefined;
    const r = el?.getBoundingClientRect() ?? new DOMRect(0, 0, 250, 250);
    const frost = el?.dataset.frost ? Number(el.dataset.frost) : undefined;
    return { left: r.left, top: r.top, width: r.width, height: r.height, frost };
  };

  return (
    <>
      {/* The row starts about the cards' own gap under the player (12px; 13 on phones), and on phones the cards between
          the first and the last come to rest in the middle of the screen (CardTile's snap). A finger moves it sideways
          only: up and down on it, nothing moves (touch-pan-x, overflow-y-hidden: no page or row scrolling under it), and
          the song doesn't turn, by finger or trackpad, nor the fog wipe (data-card-row: useSongTurn, backdrops/variants.tsx). */}
      <div
        ref={row}
        data-card-row
        style={style}
        className={`scrollbar-hide flex snap-x snap-mandatory scroll-px-page gap-[13px] overflow-x-auto overflow-y-hidden overscroll-x-contain touch-pan-x touch-pinch-zoom px-page py-3 phone:pt-[13px] ${className}`}
      >
        {cards.map((card, i) => (
          <CardTile
            key={card.id}
            card={card}
            index={i}
            delay={delay}
            snap={i === 0 ? "first" : i === cards.length - 1 ? "last" : "middle"}
            short={short}
            hidden={card.id === openId}
            onOpen={openTile}
          />
        ))}
      </div>
      {/* One list, so a card going from open to on its way out stays the same CardDetail (keyed by its opening). */}
      {[...leaving, ...(open && opened ? [opened] : [])].map((o) => {
        const card = cards.find((c) => c.id === o.id);
        if (!card) return null;
        if ("dir" in o)
          return (
            <CardDetail
              key={o.uid}
              card={card}
              slug={slug}
              tile={tileBox}
              short={short}
              enter={o.enter}
              leaving={o.dir}
              fling={o.fling}
              onGone={() => setLeaving((ls) => ls.filter((x) => x.uid !== o.uid))}
              onClosed={() => {}}
            />
          );
        return (
          <CardDetail
            key={o.uid}
            card={card}
            slug={slug}
            tile={tileBox}
            short={short}
            enter={o.enter}
            from={o.from}
            fling={o.fling}
            step={{
              prev: at > 0,
              next: at < cards.length - 1,
              // On to the card either side: its tile is brought into view in the row (behind the open card), so closing
              // goes back to it. This card stays on, on its way out beside the next one coming in (none, reduced motion).
              go: (dir, from, fling) => {
                const to = cards[at + dir];
                const el = row.current?.children[at + dir];
                if (!to) return;
                if (el instanceof HTMLElement && row.current) {
                  tiles.current.set(to.id, el);
                  const [r, t] = [row.current.getBoundingClientRect(), el.getBoundingClientRect()];
                  row.current.scrollBy({ left: t.left - r.left - (r.width - t.width) / 2, behavior: "instant" });
                }
                if (from !== undefined) setLeaving((ls) => [...ls, { id: o.id, uid: o.uid, enter: o.enter, dir, fling }]);
                setOpened({ id: to.id, uid: ++uid.current, enter: dir, from: from ?? 0, fling });
              },
            }}
            onClosed={() => {
              focusBack.current = tiles.current.get(o.id) ?? null;
              setOpened(null);
            }}
          />
        );
      })}
    </>
  );
}
