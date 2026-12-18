"use client";

import { createContext, useContext } from "react";
import type { ShareSong, ShareSubject } from "./share";

/**
 * The song page's share sheet (ShareSheet), for whatever wants to share: the corner Share button (the song) and an open
 * card's Share button (the card). SongView provides it and draws the sheet. `corner`: how the corner Share is drawn, so
 * the card's is drawn the same: its glass circle (px across; null with Liquid Glass icons off, or before it's measured)
 * and the icons' colour (an "r g b" triplet, Tune → Search bar's icon colour).
 */
export type ShareApi = { song: ShareSong; open: (subject: ShareSubject, anchor: HTMLElement) => void; corner: { disc: number | null; color: string } };

export const ShareContext = createContext<ShareApi | null>(null);

export function useShare(): ShareApi {
  const api = useContext(ShareContext);
  if (!api) throw new Error("useShare: no song page's share sheet here (SongView provides it)");
  return api;
}
