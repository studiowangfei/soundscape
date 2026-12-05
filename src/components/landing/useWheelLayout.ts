"use client";

import { useLayoutEffect, useMemo, useState } from "react";
import { useGlassIcons, useIconBar } from "../GlassIcon";
import { iconsInBar } from "../icon-style";
import { barChromeOf, type SearchBarLook } from "./settings";
import { centreFloor, wheelGeometry, type WheelSettings } from "./wheel";

export type WheelLayout = ReturnType<typeof useWheelLayout>;

/**
 * The landing wheel's measurements for this window: the window itself, the titles' widths at 100 px in the serif
 * typeface (measured again on resizing, once the faces have loaded, and when the serif is switched: `fontKey`), and from
 * them the wheel's geometry (wheelGeometry). Its centre text size sizes every icon on the site (barIcon, iconBox), so
 * the song pages use this too; it's set for the bar with its icons in it, whatever Tune → Icons draws (the circles' wider bar only
 * takes room from the longest titles). `ready` once measured in the loaded face.
 */
export function useWheelLayout(titles: string[], fontKey: string | undefined, settings: WheelSettings, look: SearchBarLook) {
  const [view, setView] = useState({ w: 0, h: 0, font: "", loads: 0 });
  const sample = titles.join(" ") || " ";
  useLayoutEffect(() => {
    const probe = document.createElement("span");
    probe.className = "font-serif";
    document.body.append(probe);
    const font = getComputedStyle(probe).fontFamily;
    probe.remove();
    // Loaded already (a song page opened from the wheel): counted as loaded now, before it's first drawn, so what's sized
    // from it (a song page's Back and Share) is there from its first frame, not one load-promise later.
    const loaded = document.fonts.check(`400 100px ${font}`, sample) ? 1 : 0;
    const measure = () => setView((v) => ({ ...v, w: window.innerWidth, h: window.innerHeight, font, loads: Math.max(v.loads, loaded) }));
    measure();
    // Measure again once the typefaces have loaded (until then the fallback's widths would be measured): the titles'
    // own text, so the Chinese typeface (limited to Chinese characters) loads too.
    void document.fonts
      .load(`400 100px ${font}`, sample)
      .catch(() => [])
      .then(() => setView((v) => ({ ...v, loads: v.loads + 1 })));
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [fontKey, sample]);
  const widthsAt100 = useMemo(() => {
    if (!view.font) return titles.map(() => 1000);
    const g = document.createElement("canvas").getContext("2d")!;
    g.font = `400 100px ${view.font}`;
    return titles.map((t) => g.measureText(t).width);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-measure once the typeface has loaded
  }, [titles, view.font, view.loads]);
  const size = view.w ? view : { w: 1440, h: 900 };
  const compact = size.w < 640;
  const bar = barChromeOf(look, compact);
  const glass = useGlassIcons();
  const barStyle = useIconBar();
  const circles = glass && !iconsInBar(barStyle);
  const geo = wheelGeometry(settings, size, Math.max(...widthsAt100), bar.em, bar.px, centreFloor(size), circles ? barChromeOf(look, compact, true) : undefined);
  return { view, widthsAt100, compact, geo, ready: view.w > 0 && view.loads > 0 };
}
