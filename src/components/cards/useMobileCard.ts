"use client";

import { useEffect, useState } from "react";
import type { TuneSection } from "../backdrops/Backdrop";
import {
  DEFAULT_MOBILE_CARD,
  DEFAULT_MOBILE_PLAYER,
  MOBILE_CARD_PARAM,
  MOBILE_CARD_STORE,
  MOBILE_PLAYER_PARAM,
  MOBILE_PLAYER_STORE,
  mobileCardAt,
  mobileCardIndex,
  mobilePlayerAt,
  mobilePlayerIndex,
  readMobileCard,
  readMobilePlayer,
  type MobileCard,
  type MobilePlayer,
} from "./variants";
import { OPEN_CARD_MARGIN_PHONE, OPEN_CARD_MARGIN_PHONE_STORE, OPEN_CARD_MARGIN_WIDE, OPEN_CARD_MARGIN_WIDE_STORE, readMargin } from "./open-card";
import type { Param } from "../backdrops/params";

/** A choice remembered in this browser (`store` in localStorage): the default until it's read, then what was saved. */
export function useSavedChoice<K extends string>(store: string, fallback: K, read: (saved: unknown) => K): [K, (next: K) => void] {
  const [value, setValue] = useState<K>(fallback);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(store);
    } catch {
      // Blocked storage: the default it is.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
    setValue(read(saved));
  }, [store, read]);
  const choose = (next: K) => {
    setValue(next);
    try {
      localStorage.setItem(store, next);
    } catch {
      // Not remembered; fine.
    }
  };
  return [value, choose];
}

/** A margin remembered in this browser (`store` in localStorage), within `spec`'s range: the default until it's read. */
function useSavedMargin(store: string, spec: Param): [number, (next: number) => void] {
  const [value, setValue] = useState(spec.value);
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(store);
    } catch {
      // Blocked storage: the default it is.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
    setValue(readMargin(saved, spec));
  }, [store, spec]);
  const set = (next: number) => {
    setValue(next);
    try {
      localStorage.setItem(store, String(next));
    } catch {
      // Not remembered; fine.
    }
  };
  return [value, set];
}

/**
 * The cards on phones: the collapsed cards' variant and where the player sits, above them or below (both remembered in
 * this browser), and the Tune panel's "Cards" group, which also holds the open card's margins above and below (on
 * phones and wider; open-card.ts; read by each card as it opens, cards/CardDetail.tsx). Its Reset resets the margins.
 */
export function useMobileCard(): { variant: MobileCard; player: MobilePlayer; section: TuneSection } {
  const [variant, setVariant] = useSavedChoice(MOBILE_CARD_STORE, DEFAULT_MOBILE_CARD, readMobileCard);
  const [player, setPlayer] = useSavedChoice(MOBILE_PLAYER_STORE, DEFAULT_MOBILE_PLAYER, readMobilePlayer);
  const [marginPhone, setMarginPhone] = useSavedMargin(OPEN_CARD_MARGIN_PHONE_STORE, OPEN_CARD_MARGIN_PHONE);
  const [marginWide, setMarginWide] = useSavedMargin(OPEN_CARD_MARGIN_WIDE_STORE, OPEN_CARD_MARGIN_WIDE);
  const section: TuneSection = {
    title: "Cards",
    specs: [MOBILE_CARD_PARAM, MOBILE_PLAYER_PARAM, OPEN_CARD_MARGIN_PHONE, OPEN_CARD_MARGIN_WIDE],
    values: {
      mobileCard: mobileCardIndex(variant),
      mobilePlayer: mobilePlayerIndex(player),
      [OPEN_CARD_MARGIN_PHONE.key]: marginPhone,
      [OPEN_CARD_MARGIN_WIDE.key]: marginWide,
    },
    onParam: (key, v) => {
      if (key === OPEN_CARD_MARGIN_PHONE.key) setMarginPhone(v);
      else if (key === OPEN_CARD_MARGIN_WIDE.key) setMarginWide(v);
      else if (key === MOBILE_PLAYER_PARAM.key) setPlayer(mobilePlayerAt(v));
      else setVariant(mobileCardAt(v));
    },
    onReset: () => {
      setMarginPhone(OPEN_CARD_MARGIN_PHONE.value);
      setMarginWide(OPEN_CARD_MARGIN_WIDE.value);
    },
  };
  return { variant, player, section };
}
