"use client";

import type { TuneSection } from "./backdrops/Backdrop";
import { useEffect, useState } from "react";
import { useSavedChoice } from "./cards/useMobileCard";
import { DEFAULT_TITLE_MOVE, readTitleMove, TITLE_MOVE_PARAM, TITLE_MOVE_STORE, titleMoveAt, titleMoveIndex, type TitleMove } from "./song-top";
import { FLIGHT_DEFAULTS, readFlightTune, TITLE_FLIGHT_PARAMS, TITLE_FLIGHT_STORE, type FlightTune } from "./title-flight";

/** The title flight's settings as saved in this browser (title-flight.ts), the defaults if none or blocked storage. */
export function savedFlightTune(): FlightTune {
  try {
    return readFlightTune(localStorage.getItem(TITLE_FLIGHT_STORE));
  } catch {
    return FLIGHT_DEFAULTS;
  }
}

/** Tune → Title move's switch as saved in this browser (read as a page starts, before its own hook has it). */
export function savedTitleMove(): TitleMove {
  try {
    return readTitleMove(localStorage.getItem(TITLE_MOVE_STORE));
  } catch {
    return DEFAULT_TITLE_MOVE;
  }
}

/**
 * How a song's title arrives (song-top.ts TITLE_MOVE_STORE: flying from the wheel, or fading in) and the Tune panel's
 * "Title move" group, on the landing page and the song page: its switch, and while it flies, how (title-flight.ts),
 * remembered in this browser; each flight reads those as it starts (TitleFlight.tsx). Its Reset puts the settings back,
 * not the switch.
 */
export function useTitleFlightTune(): { move: TitleMove; section: TuneSection } {
  const [move, setMove] = useSavedChoice(TITLE_MOVE_STORE, DEFAULT_TITLE_MOVE, readTitleMove);
  const [values, setValues] = useState<FlightTune>(FLIGHT_DEFAULTS);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
  useEffect(() => setValues(savedFlightTune()), []);
  const save = (next: FlightTune) => {
    setValues(next);
    try {
      localStorage.setItem(TITLE_FLIGHT_STORE, JSON.stringify(next));
    } catch {
      // Not remembered; fine.
    }
  };
  return {
    move,
    section: {
      title: "Title move",
      specs: [TITLE_MOVE_PARAM, ...TITLE_FLIGHT_PARAMS],
      values: { [TITLE_MOVE_PARAM.key]: titleMoveIndex(move), ...values },
      onParam: (key, v) => (key === TITLE_MOVE_PARAM.key ? setMove(titleMoveAt(v)) : save({ ...values, [key]: v })),
      onReset: () => save(FLIGHT_DEFAULTS),
    },
  };
}
