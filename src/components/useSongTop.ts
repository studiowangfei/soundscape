"use client";

import type { TuneSection } from "./backdrops/Backdrop";
import { useSavedChoice } from "./cards/useMobileCard";
import { COVER_PLACE_PARAM, COVER_PLACE_STORE, coverPlaceAt, coverPlaceIndex, DEFAULT_COVER_PLACE, DEFAULT_PLAYER, DEFAULT_SONG_TOP, PLAYER_PARAM, PLAYER_STORE, playerAt, playerIndex, readCoverPlace, readPlayer, readSongTop, SONG_TOP_PARAM, SONG_TOP_STORE, songTopAt, songTopIndex, type CoverPlace, type PlayerLook, type SongTop } from "./song-top";

/** The song page's layout, its player and where its cover sits (song-top.ts), remembered in this browser, and the Tune
 * panel's "Song page" group. (How its title arrives: useTitleFlightTune.) */
export function useSongTop(): { top: SongTop; player: PlayerLook; cover: CoverPlace; section: TuneSection } {
  const [top, setTop] = useSavedChoice(SONG_TOP_STORE, DEFAULT_SONG_TOP, readSongTop);
  const [player, setPlayer] = useSavedChoice(PLAYER_STORE, DEFAULT_PLAYER, readPlayer);
  const [cover, setCover] = useSavedChoice(COVER_PLACE_STORE, DEFAULT_COVER_PLACE, readCoverPlace);
  return {
    top,
    player,
    cover,
    section: {
      title: "Song page",
      specs: [SONG_TOP_PARAM, PLAYER_PARAM, COVER_PLACE_PARAM],
      values: { songTop: songTopIndex(top), player: playerIndex(player), coverPlace: coverPlaceIndex(cover) },
      onParam: (key, v) =>
        key === PLAYER_PARAM.key ? setPlayer(playerAt(v)) : key === COVER_PLACE_PARAM.key ? setCover(coverPlaceAt(v)) : setTop(songTopAt(v)),
    },
  };
}
