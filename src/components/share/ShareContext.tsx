"use client";

import { createContext, useContext } from "react";
import type { ShareSong, ShareSubject } from "./share";

/**
 * The song page's share sheet (ShareSheet), for whatever wants to share: the corner Share button (the song) and an open
 * card's Share button (the card). SongView provides it and draws the sheet.
 */
export type ShareApi = { song: ShareSong; open: (subject: ShareSubject, anchor: HTMLElement) => void };

export const ShareContext = createContext<ShareApi | null>(null);

export function useShare(): ShareApi {
  const api = useContext(ShareContext);
  if (!api) throw new Error("useShare: no song page's share sheet here (SongView provides it)");
  return api;
}
