"use client";

import type { CSSProperties } from "react";
import type { RowCard } from "../cards/row";
import { CornerIcon, useGlassIcons } from "../GlassIcon";
import { ICON_HOVER } from "../icon";
import { cardShareDisc, cardWords } from "./share";
import { useShare } from "./ShareContext";

/**
 * Share on an open card (docs/plans/2026-12-04-share-design.md): at the right end of its source line, at the card's foot
 * (every card has one, and nothing may sit over a video's player at its top), drawn as the song page's corner Share is
 * (the user, 2026-12-17: "circled and glass-looking"): with Tune → Icons' Liquid Glass a circle of the search bar's glass
 * (Tune → Search bar glass), as big as the corner's up to what the foot holds (share.ts cardShareDisc), lit under the
 * pointer and swelling under a press; else the glyph in a ring, brightening under the pointer. Either way in the icons'
 * colour (Tune → Search bar). It opens the share sheet for the card, its own address and words. Its 44px target reaches
 * past the card's padding without making the foot taller. None on the end card (the form).
 */
export function CardShareButton({ card }: { card: RowCard }) {
  const { song, open, corner } = useShare();
  const glass = useGlassIcons();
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
      className={`relative -my-2.5 -mr-3 size-11 shrink-0 cursor-pointer rounded-full text-[rgb(var(--icon))] ${glass ? "" : ICON_HOVER}`}
      style={{ "--icon": corner.color } as CSSProperties}
    >
      <CornerIcon glyph="share" disc={cardShareDisc(corner.disc, glass)} box={44} />
    </button>
  );
}
