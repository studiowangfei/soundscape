"use client";

import type { RowCard } from "../cards/row";
import { GlyphSvg } from "../GlassIcon";
import { cardWords } from "./share";
import { useShare } from "./ShareContext";

/**
 * Share on an open card (docs/plans/2026-12-04-share-design.md): at the right end of its source line, at the card's foot
 * (every card has one, and nothing may sit over a video's player at its top), drawn as the corner Share is (iOS's
 * square.and.arrow.up) in the source line's colour; it opens the share sheet for the card, its own address and words.
 * Its 44px target reaches past the card's padding without making the foot taller. None on the end card (the form).
 */
export function CardShareButton({ card }: { card: RowCard }) {
  const { song, open } = useShare();
  const words = cardWords(card);
  if (words == null) return null;
  return (
    <button
      type="button"
      aria-label="Share this card"
      title="Share"
      onClick={(e) => {
        e.stopPropagation();
        open({ song, card: { id: card.id, words } }, e.currentTarget);
      }}
      className="relative -my-2.5 -mr-3 size-11 shrink-0 cursor-pointer rounded-full text-[#777] transition-colors outline-none hover:text-white/80 focus-visible:text-white/80"
    >
      <GlyphSvg glyph="share" size={40} frame={44} />
    </button>
  );
}
