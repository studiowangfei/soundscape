"use client";

import type { TuneSection } from "./backdrops/Backdrop";
import { useSavedChoice } from "./cards/useMobileCard";
import { DEFAULT_PLAYER, DEFAULT_SONG_TOP, PLAYER_PARAM, PLAYER_STORE, playerAt, playerIndex, readPlayer, readSongTop, SONG_TOP_PARAM, SONG_TOP_STORE, songTopAt, songTopIndex, type PlayerLook, type SongTop } from "./song-top";

/** The song page's layout and its player (song-top.ts), remembered in this browser, and the Tune panel's "Song page" group. */
export function useSongTop(): { top: SongTop; player: PlayerLook; section: TuneSection } {
  const [top, setTop] = useSavedChoice(SONG_TOP_STORE, DEFAULT_SONG_TOP, readSongTop);
  const [player, setPlayer] = useSavedChoice(PLAYER_STORE, DEFAULT_PLAYER, readPlayer);
  return {
    top,
    player,
    section: {
      title: "Song page",
      specs: [SONG_TOP_PARAM, PLAYER_PARAM],
      values: { songTop: songTopIndex(top), player: playerIndex(player) },
      onParam: (key, v) => (key === PLAYER_PARAM.key ? setPlayer(playerAt(v)) : setTop(songTopAt(v))),
    },
  };
}
