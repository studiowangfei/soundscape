"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useArtwork, type Song } from "../backdrops/art";
import { savedSongScene, TunePanel } from "../backdrops/Backdrop";
import { SEARCH_BAR_PARAMS, WHEEL_PARAMS } from "../backdrops/params";
import { Entrance, useStage, useStageScene } from "../backdrops/Stage";
import { TIMING } from "../backdrops/stage-model";
import { landTitleFlight, startTitleFlight, titleReturning, titleTrack } from "../TitleFlight";
import { useCoverSwap } from "../backdrops/cover-swap-trial"; // cover swap trial
import { songCornerBox, SongTitleProbe, useProbeArtistRef, useProbeRef } from "../SongTitle";
import { useSongTop } from "../useSongTop";
import { savedFlightTune, savedTitleMove, useTitleFlightTune } from "../useTitleFlightTune";
import { coverAt } from "../cover";
import { EmojiButton, LANDING_DICE, LANDING_DROP } from "../icon";
import { AutoRotate } from "./AutoRotate";
import { FOG_PLAYED } from "../gesture";
import { askMotion } from "./shake";
import { ShakeDrops } from "./ShakeDrops";
import { burstTick, savedSplash, type Burst } from "../backdrops/splash";
import { useSplashTune } from "../useSplashTune";
import { BackgroundMusic } from "./BackgroundMusic";
import { useSoundtrackActions } from "../player/Soundtrack";
import { Wordmark } from "./Wordmark";
import { TUNING } from "../tuning";
import { COVER_CHANGE_DRIFT, useTurnTune } from "../useTurnTune";
import { landingDrift, wheelWay } from "./drift-trial";
import { useTypeface } from "../useTypeface";
import { useBarGlassTune, useIconsTune } from "../GlassIcon";
import { iconBox, LANDING_FOCUS_KEY, LANDING_FOG_SPECS, landingScene, musicSong, pairShown, searchBarLook, sessionGet, sessionSet, useLandingSettings, wheelSettings, type Shown } from "./settings";
import { SongWheel, type WheelHandle } from "./SongWheel";
import { landingOrder, reshuffleVisit, shuffleSongs, SORT_STORE, sortSongs, visitOrder, type SortKey } from "./sort";
import { useWheelLayout } from "./useWheelLayout";
import { prefetchRows } from "./wheel";

export type LandingSong = {
  slug: string;
  title: string;
  artist: string;
  aliases: string[];
  tags: string[];
  cover: { file: string; kind: "album" | "artist" };
  /** The song's 30-second preview, for the page's music; null if it has none. */
  preview: string | null;
  /** The year it first came out (the sort menu's Year order); null if not known. */
  year: number | null;
};


/**
 * The landing page: a wheel of song titles in the middle of the screen, over the resting song's album art filling the
 * window under the Fog effect (no writing on the glass), a bar round the centred song (a funnel opening the sort menu,
 * an arrow to open the song), the app's name, a 💧 to let a drop fall down the glass, a 🎲 to spin to a random song, and
 * music (the background song's preview) to switch on or off; opening a song switches its music on (placed as the design has them on desktops and on phones: see
 * Wordmark and icon.tsx LANDING_*); while developing, a Tune panel too.
 */
export function Landing({ songs: catalogue }: { songs: LandingSong[] }) {
  const router = useRouter();
  const tune = useLandingSettings();
  const typeface = useTypeface();
  const icons = useIconsTune();
  const barGlass = useBarGlassTune();
  // The catalogue shuffled for this visit (the Shuffled order), and the wheel's songs in the order chosen in the sort
  // menu (remembered in this browser); every index below is into them.
  const [shuffled, setShuffled] = useState(catalogue);
  const [sort, setSort] = useState<SortKey>("default");
  // Each new order chosen (a sort, or Shuffled again), so the wheel comes up afresh on the same song (rather than rolling
  // from where the song was in the old order to where it is in the new).
  const [orders, setOrders] = useState(0);
  const songs = useMemo(() => sortSongs(shuffled, sort), [shuffled, sort]);
  const titles = useMemo(() => songs.map((s) => s.title), [songs]);
  const wheel = wheelSettings(tune.settings.wheel);
  const look = searchBarLook(tune.settings.bar);
  const layout = useWheelLayout(titles, typeface.key, wheel, look);
  // Where an opened song's title goes on its page, laid out unseen (SongTitle.tsx), so it flies there at once (open).
  const songTop = useSongTop().top;
  const titleFlight = useTitleFlightTune();
  const splashTune = useSplashTune();
  // 💧 taps so far in a burst: enough of them quickly send the splash instead of a drop (backdrops/splash.ts).
  const burst = useRef<Burst | null>(null);
  const dropTap = (at: number) => {
    askMotion();
    window.dispatchEvent(new Event(FOG_PLAYED));
    if (stage.splashing("landing")) return; // its water on the glass: nothing, not counted
    const tune = savedSplash();
    const r = burstTick(burst.current, at, tune);
    burst.current = r.state;
    if (r.splash && tune.on && stage.splash("landing")) return;
    stage.drip("landing");
  };
  const coverSwap = useCoverSwap(); // cover swap trial: Tune → Covers
  const probeRef = useProbeRef();
  const probeArtistRef = useProbeArtistRef();
  const [probe, setProbe] = useState<{ title: string; artist: string } | null>(null);
  const wheelRef = useRef<WheelHandle>(null);
  // When the visitor last turned the wheel themselves (AutoRotate stops for a while after).
  const userAt = useRef(0);
  const onUser = () => void (userAt.current = performance.now());
  const box = layout.ready ? iconBox(look, layout.geo.centerSize) : null;
  // The wheel mounts once the starting song is known (it lives in sessionStorage, so not in the static HTML).
  const [start, setStart] = useState<number | null>(null);
  const [wanted, setWanted] = useState<number | null>(null); // where the wheel should be (rest)
  const [focus, setFocus] = useState<number | null>(null); // nearest the centre right now
  const [aim, setAim] = useState<number | null>(null); // where it's heading: drives the background
  const [arrived, setArrived] = useState<number | null>(null); // all but there: the background may change
  const [rested, setRested] = useState<number | null>(null); // where it came to rest
  const index = wanted ?? start ?? 0;
  const focused = focus ?? start ?? 0;
  const rest = rested ?? start ?? 0;
  const heading = aim ?? rest;

  useLayoutEffect(() => {
    // The order, the shuffle and the start position are only known after mount (localStorage and sessionStorage), and
    // together, so the wheel comes up already in order: before the page is first drawn (a layout effect), so back from
    // a song its rows set off sweeping in at once, not a frame or two on, when the fog's next frames may be drawing.
    const { sort: order, seed } = visitOrder();
    const mixed = shuffleSongs(catalogue, seed);
    const slug = sessionGet(LANDING_FOCUS_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    setShuffled(mixed);
    setSort(order);
    setStart(Math.max(0, landingOrder(catalogue, seed, order).findIndex((s) => s.slug === slug)));
  }, [catalogue]);

  // A new order (or Shuffled chosen again: shuffled anew): the song in focus stays in focus (the wheel comes back up on
  // it, now among other neighbours), and so does the background. The rows go in turn (never both at once): a still copy
  // of the old ones fades out at once, then the new ones sweep in as they do back from a song, but from only a little way
  // out, fading in as they come (SongWheel's sweep, as Tune → Title move sets it, Sort: rows come in from; the user's,
  // 2026-12-03), the focused song and the bar staying put.
  const wheelBox = useRef<HTMLDivElement>(null);
  const ghostBox = useRef<HTMLDivElement>(null);
  const reordered = useRef<Animation | null>(null); // the old rows fading, a new order just chosen
  useLayoutEffect(() => {
    const fade = reordered.current;
    if (!fade) return;
    reordered.current = null;
    // Held beyond the edges till the old rows have gone.
    const wait = Math.max(0, FADE_OUT_MS - (typeof fade.currentTime === "number" ? fade.currentTime : 0));
    const tune = savedFlightTune();
    if ((wheelRef.current?.sweep("in", wait, tune, null, tune.sortReach) ?? 0) > 0) return;
    // With less motion asked for, no sweep: hidden till the old rows have gone, then up to its own opacity.
    for (const row of wheelBox.current?.querySelectorAll<HTMLElement>("[data-row]:not([aria-selected='true'])") ?? []) {
      row.animate([{ opacity: 0, offset: 0 }], { duration: FADE_IN_MS, delay: wait, easing: "ease-out", fill: "backwards" });
    }
  }, [sort, shuffled]);
  const reorder = (next: SortKey) => {
    const reshuffle = next === "default";
    if (next === sort && !reshuffle) return;
    onUser();
    const old = wheelBox.current?.querySelector("[role='listbox']");
    if (old && ghostBox.current) {
      reordered.current = fadeOutCopy(old, ghostBox.current);
    }
    const mixed = reshuffle ? shuffleSongs(catalogue, reshuffleVisit()) : shuffled;
    const nextSongs = sortSongs(mixed, next);
    const at = (i: number) => nextSongs.indexOf(songs[i]);
    setShuffled(mixed);
    setSort(next);
    setOrders((n) => n + 1);
    setStart(at(focused));
    setWanted(null);
    setFocus(null);
    setAim(null);
    setArrived(null);
    setRested(null);
    setShown((s) => s && { ...s, i: at(s.i) });
    try {
      localStorage.setItem(SORT_STORE, next);
    } catch {
      // Not remembered; fine.
    }
  };

  // The background moves to the song the wheel is heading for, song and cover together: its cover loads and its fog is
  // made while the wheel turns, and goes up as the wheel arrives (never for a song it only passes on the way).
  const coverOf = (i: number) => `/covers/${songs[i].cover.file}`;
  const art = useArtwork(coverOf(heading), songs[heading].cover.kind);
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    setShown((prev) => pairShown(prev, heading, art, (i) => `/covers/${songs[i].cover.file}`));
  }, [art, heading, songs]);
  const shownSong = shown ? songs[shown.i] : null;
  // The music follows the background, once the wheel has come to rest on its song (musicSong).
  const music = musicSong(shown ? shown.i : null, rest, heading);
  const song: Song | null = shownSong && { title: shownSong.title, artist: shownSong.artist, cover: `/covers/${shownSong.cover.file}`, coverKind: shownSong.cover.kind };
  // The backdrop is the site's one window (backdrops/Stage.tsx): the landing's pane on it, one for the whole visit, its
  // cover changing in place as the wheel rests.
  useStageScene(shown && song ? landingScene(song, tune.settings.fog, (arrived ?? rest) !== shown.i, coverSwap.swap, coverSwap.middle) : null); // cover swap trial: coverSwap
  // Drift trial (landing/drift-trial.ts): which way the cover drifts as it changes, the way the wheel went.
  const coverDrift = useTurnTune({ store: "soundscape.landing.drift", title: "Cover change", spec: COVER_CHANGE_DRIFT });
  const lastShown = useRef<number | null>(null);
  useEffect(() => {
    if (!shown) return;
    const was = lastShown.current;
    lastShown.current = shown.i;
    landingDrift.next = was === null || was === shown.i ? 0 : wheelWay(was, shown.i, songs.length) * coverDrift.drift;
  }, [shown, songs.length, coverDrift.drift]);

  // Covers either side of the focused song load ahead, so wherever the wheel stops its background is ready sooner.
  const fetched = useRef(new Set<string>());
  useEffect(() => {
    for (const i of prefetchRows(focused, songs.length)) {
      const src = `/covers/${songs[i].cover.file}`;
      if (fetched.current.has(src)) continue;
      fetched.current.add(src);
      new Image().src = coverAt(src);
    }
  }, [focused, songs]);

  // Opening a song: the cover starts moving to its place on the song page at once (backdrops/Stage.tsx), and the wheel
  // and buttons fade out before the page goes over.
  const stage = useStage();
  // Back from a song with its title flying back into the wheel (TitleFlight.tsx): the wheel's centred title is held back
  // (globals.css [data-title-returning]) until the copy lands on it, once the page has come up (its entrance over). The
  // page comes up at once then, its wheel's other rows sweeping in, rather than partway into the cover's move: the title
  // is nearly there by the time this page is (the user's, 2026-12-03).
  const [returning, setReturning] = useState(() => titleReturning());
  const [cameBack] = useState(() => returning !== null);
  const [returnAt] = useState(() => (cameBack ? 0 : stage.entranceDelay()) + TIMING.entrance + 50);
  useEffect(() => {
    if (!returning) return;
    let live = true;
    const show = () => live && setReturning(null);
    const meet = window.setTimeout(() => {
      const row = document.querySelector<HTMLElement>('[data-wheel] [role="option"][aria-selected="true"]');
      const title = songs.find((s) => s.slug === returning)?.title;
      if (!row || !title || !landTitleFlight(returning, [{ el: row, text: title }], () => {}, show)) show();
    }, returnAt);
    const anyway = window.setTimeout(show, returnAt + 6000); // should it never land (a slow flight, Tune → Title move, can take 4s and more)
    return () => {
      live = false;
      clearTimeout(meet);
      clearTimeout(anyway);
    };
  }, [returning, returnAt, songs]);
  // Back from a song with its title flying (Tune → Title move), the wheel's other rows sweep back in from beyond the
  // window's edges as the page comes up (SongWheel's sweep), once the wheel's there.
  const [sweepIn] = useState(() => stage.lastMode() === "song" && savedTitleMove() === "fly");
  const [enterAt] = useState(() => performance.now() + (cameBack ? 0 : stage.entranceDelay()));
  const sweptIn = useRef(false);
  useLayoutEffect(() => {
    if (!sweepIn || sweptIn.current || start === null || !wheelRef.current) return;
    const t = savedFlightTune();
    if (wheelRef.current.sweep("in", Math.max(0, enterAt - performance.now()), t, null) > 0) sweptIn.current = true;
  });
  const [leaving, setLeaving] = useState(false);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true); // gone already (Back): don't navigate after all
  }, []);
  // Its actions only: the page isn't re-rendered as the music plays (that slowed the wheel).
  const soundtrack = useSoundtrackActions();
  const open = (i: number, newTab: boolean) => {
    const s = songs[i];
    const url = `/songs/${s.slug}/`;
    if (newTab) return void window.open(url, "_blank", "noopener");
    if (leaving) return;
    // Its music starts now, in the click (the only time browsers let sound start).
    soundtrack.open(s.preview);
    // The page changes once the wheel has faded and the cover is moving (its rendering then can't hold the move up).
    const target = { title: s.title, artist: s.artist, cover: `/covers/${s.cover.file}`, coverKind: s.cover.kind };
    // The song page's fog starts building now, under the moving cover, so it's ready to mist over as the cover lands.
    const moving = stage.leave({ mode: "song", song: target, scene: savedSongScene(s.slug, target) });
    // Its title flies to the song page (Tune → Title move), off the wheel at once: the page's title laid out
    // unseen first (now, before the click's done), so it knows where it's going.
    const row = document.querySelector<HTMLElement>('[data-wheel] [role="option"][aria-selected="true"]');
    const fly = titleFlight.move === "fly";
    if (row && fly) {
      flushSync(() => setProbe({ title: s.title, artist: s.artist }));
      if (probeRef.current && probeArtistRef.current)
        startTitleFlight(
          s.slug,
          [{ el: row, text: s.title }],
          [
            { el: probeRef.current, text: s.title },
            { el: probeArtistRef.current, text: s.artist, whole: true },
          ],
        );
    }
    // The wheel's other rows sweep out of the window, rather than fading, keeping clear of the title as it flies, carried
    // over the page change (SongWheel's sweep): the page goes over as it would without them, so the song page's cards
    // come in with the title (the user's, 2026-12-03), the rows going on over it.
    if (fly) wheelRef.current?.sweep("out", 0, savedFlightTune(), titleTrack());
    setLeaving(true);
    void Promise.all([moving, new Promise((r) => window.setTimeout(r, TIMING.landingExit))]).then(() => !gone.current && router.push(url));
  };
  const onRest = (i: number) => {
    setRested(i);
    setWanted(i);
    sessionSet(LANDING_FOCUS_KEY, songs[i].slug);
    router.prefetch(`/songs/${songs[i].slug}/`); // so opening it goes over at once
  };
  // The whole page is the wheel's to touch (touch-none: no page scrolling, zooming or pull-to-refresh to fight with).
  return (
    <main data-title-returning={returning ? "" : undefined} className="fixed inset-0 touch-none overflow-hidden select-none">
      {/* Everything on the page fades up as it arrives (partway into the cover's move, coming from a song), and out on
          the way to one: each piece by itself (--page-fade, globals.css), so the search bar's glass stays glass all the
          while. */}
      <Entrance className="absolute inset-0" holdsGlass now={cameBack}>
        <div className={`absolute inset-0 transition-[scale] duration-200 ease-out ${leaving ? "page-leaving pointer-events-none scale-[0.98]" : ""}`}>
          <div ref={wheelBox} className="absolute inset-x-0 top-1/2 -translate-y-1/2">
            {/* The old order's rows fading out after a new one is chosen (filled in by fadeOutCopy, not React). */}
            <div ref={ghostBox} aria-hidden inert className="pointer-events-none absolute inset-0" />
            {start !== null && (
              // A new order (a sort, or Shuffled again) brings the wheel up afresh on the same song.
              <SongWheel
                key={orders}
                titles={titles}
                index={index}
                settings={wheel}
                onFocus={setFocus}
                onAim={setAim}
                onArrive={setArrived}
                onRest={onRest}
                onOpen={open}
                onUser={onUser}
                layout={layout}
                bar={{ look, sort, onSort: reorder }}
                ref={wheelRef}
              />
            )}
          </div>

          {/* The emoji, placed for desktops and phones (icon.tsx LANDING_*). A drop: one of the big droplets on the glass
              falls, clearing a trail (backdrops/variants.tsx, FogHandle.drip), and a quick burst of taps sends the splash
              down the glass instead (dropTap); on an iPhone its first tap also asks for the motion sensor, so shaking the
              phone lets drops fall too (ShakeDrops); like wiping, it holds the wheel still a while (AutoRotate). A random
              song. */}
          <EmojiButton emoji="💧" box={start !== null ? box : null} pop onClick={(e) => dropTap(e.timeStamp)} aria-label="Make it drop" title="Make it drop" className={`${LANDING_DROP} page-faded`} />
          <EmojiButton emoji="🎲" box={start !== null ? box : null} pop onClick={() => (onUser(), wheelRef.current?.roll())} aria-label="It sounds lucky" title="It sounds lucky" className={`${LANDING_DICE} page-faded`} />
          <BackgroundMusic src={music === null ? undefined : songs[music].preview} box={box} />
          <Wordmark />
          <ShakeDrops ready={start !== null && !leaving} onDrop={() => stage.drip("landing")} onSplash={() => stage.splash("landing")} busy={() => stage.splashing("landing")} />
          <AutoRotate wheel={wheelRef} ready={start !== null && !leaving} song={rest} preview={songs[rest].preview} userAt={userAt} />
        </div>
      </Entrance>
      {probe !== null && <SongTitleProbe title={probe.title} artist={probe.artist} top={songTop} box={songCornerBox(layout, look, icons.glass).box} titleRef={probeRef} artistRef={probeArtistRef} />}

      {TUNING && (
        <TunePanel
          sections={[
            { title: "Fog", specs: LANDING_FOG_SPECS, values: tune.settings.fog, onParam: tune.setFog },
            { title: "Wheel", specs: WHEEL_PARAMS, values: tune.settings.wheel, onParam: tune.setWheel },
            { title: "Search bar", specs: SEARCH_BAR_PARAMS, values: tune.settings.bar, onParam: tune.setBar },
            typeface.section,
            icons.section,
            // The search bar's glass, while it's glass.
            ...(icons.glass ? [barGlass] : []),
            coverDrift.section, // drift trial
            titleFlight.section, // the title flying to the song page and back, or fading in
            coverSwap.section, // cover swap trial
            splashTune.section,
          ]}
          onReset={tune.reset}
        />
      )}
    </main>
  );
}

/** A new order: how long the old list takes to fade out, ms, and then (with less motion asked for, not sweeping) the new
 * one to fade in. */
const FADE_OUT_MS = 160;
const FADE_IN_MS = 220;

/**
 * Puts a still copy of the wheel `listbox` into `into` and fades it out: its rows only, without the bar or the focused
 * song (the new wheel shows the same song in the same place), inert, each where it is now (should it be sweeping or
 * fading in still: animations aren't copied). A copy still fading from before goes at once. Returns its fading.
 */
function fadeOutCopy(listbox: Element, into: HTMLElement) {
  into.replaceChildren();
  const rows = [...listbox.children] as HTMLElement[];
  const copy = listbox.cloneNode(true) as HTMLElement;
  for (const attr of ["id", "role", "tabindex", "aria-label", "aria-activedescendant", "data-backdrop-ui"]) copy.removeAttribute(attr);
  ([...copy.children] as HTMLElement[]).forEach((child, n) => {
    if (!child.hasAttribute("data-row") || child.getAttribute("aria-selected") === "true") return child.remove();
    for (const attr of ["id", "role", "aria-selected", "aria-setsize", "aria-posinset", "data-row"]) child.removeAttribute(attr);
    const now = getComputedStyle(rows[n]);
    Object.assign(child.style, { pointerEvents: "none", translate: now.translate, opacity: now.opacity });
  });
  into.append(copy);
  const fade = copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_OUT_MS, easing: "ease-in", fill: "forwards" });
  fade.onfinish = () => copy.remove();
  return fade;
}
