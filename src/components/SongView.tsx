"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { neighbours, type NavSong, type SongLink } from "@/content/neighbours";
import type { Entry } from "@/content/schema";
import type { VisitorComment } from "@/content/visitors";
import type { ShareImages } from "@/content/share-images";
import { BackdropSwitcher, songScene, useBackdropParams, useBackdropVariant } from "./backdrops/Backdrop";
import { Entrance, useStage, useStageScene } from "./backdrops/Stage";
import { TIMING } from "./backdrops/stage-model";
import { CardGrid } from "./cards/CardGrid";
import { rowCards } from "./cards/row";
import { useMobileCard } from "./cards/useMobileCard";
import { GlassProvider, useGlassTune } from "./glass/Glass";
import { DRAWING, Hit, ICON_HOVER, TOP_RIGHT } from "./icon";
import { LANDING_FOCUS_KEY, landingScene, searchBarLook, sessionSet, useLandingSettings, wheelSettings } from "./landing/settings";
import { landingOrder, visitOrder } from "./landing/sort";
import { useWheelLayout } from "./landing/useWheelLayout";
import { ShakeDrops } from "./landing/ShakeDrops";
import { PreviewBar } from "./player/Players";
import { streamLinks } from "./player/stream-links";
import { IconVersions } from "./cards/icon-context";
import type { PageDir } from "./paging";
import { TUNING } from "./tuning";
import { useDevBadgeAt } from "./useDevBadgeAt";
import { useSongClose, useSongSwipeBack, useSongTurn } from "./useSongTurn";
import { useTurnTune } from "./useTurnTune";
import { useTypeface } from "./useTypeface";
import { BarPane, GlyphSvg, useIconGrey, useIconsTune } from "./GlassIcon";
import { greyIconsOf } from "./icon-grey";
import { glyphSize, type Glyph } from "./icon-style";
import { cornerEntrance, cornerExitKeyframes, cornerKeyframes } from "./song-top";
import { useSongTop } from "./useSongTop";
import { savedTitleMove, useTitleFlightTune } from "./useTitleFlightTune";
import { useTitleFit } from "./useTitleFit";
import { songArtistClass, SongTitle, songCornerBox, songHeaderClass, songHeaderStyle, songTopKinds, songTopVars } from "./SongTitle";
import { flyBackToWheel, landTitleFlight, startTurnFlight, titleFlying, titleLandsAt, type Line } from "./TitleFlight";
import { useCoverSwap } from "./backdrops/cover-swap-trial"; // cover swap trial
import { arrivalPending, markArrived } from "./share/arrival";
import { songPath, type ShareSubject } from "./share/share";
import { ShareContext, type ShareApi } from "./share/ShareContext";
import { ShareSheet } from "./share/ShareSheet";
import { useSplashTune } from "./useSplashTune";

/**
 * One song, laid out after the Figma song page: the title, artist and preview player at the top left, and the cards in
 * a row along the foot of the window, over the cover backdrop; on phones (the Figma's mobile frame) the player joins
 * the cards at the foot, above them (the Figma) or below (Tune → Cards). (Spacing in px: 64 from the left and the header 40 from the top on desktops and tablets, the
 * cards 28 from the bottom, 13 on phones, their own gap. The design's wordmark is hidden for now.) Up and down turn to the next and previous song (useSongTurn: a swipe, the
 * wheel, ↑ / ↓; docs/plans/2026-11-17-song-paging-design.md), as ⏮ / ⏭ do; Escape goes back to all songs, as Close does.
 */
export function SongView({ entry, visitors = [], songs, titles, icons = {}, shareImages, openCard }: { entry: Entry; visitors?: VisitorComment[]; songs: NavSong[]; titles: string[]; icons?: Record<string, string>; shareImages: ShareImages; openCard?: string }) {
  // Previous and next step through the songs as the landing wheel lists them this visit (its shuffle and the sort
  // chosen), which only the browser knows: until it's read, as the catalogue lists them.
  const [nav, setNav] = useState(() => neighbours(songs, entry.slug));
  useEffect(() => {
    const { sort, seed } = visitOrder();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the order lives in the browser's storage
    setNav(neighbours(landingOrder(songs, seed, sort), entry.slug));
  }, [songs, entry.slug]);
  const [variant, setVariant] = useBackdropVariant();
  const tune = useBackdropParams();
  const typeface = useTypeface();
  const iconsTune = useIconsTune();
  // On the few song pages too bright for white icons, the top's are grey (icon-grey.ts, Tune → Icons).
  const iconGrey = useIconGrey();
  const greyWhere = iconGrey.greyIcons ? greyIconsOf(entry.slug) : null;
  const glass = useGlassTune();
  const mobileCard = useMobileCard();
  const playerBelow = mobileCard.player === "below";
  const turnTune = useTurnTune({ cover: true });
  // Tune → Song page: Close in the top right corner (as it was), or Back and Share in the two top corners (song-top.ts).
  const songTop = useSongTop();
  const titleFlight = useTitleFlightTune();
  const splashTune = useSplashTune();
  const coverSwap = useCoverSwap(); // cover swap trial: Tune → Covers
  const top = songTop.top;
  // The title between Back and Share (Tune → Song page): at the left on wider screens, or centred (with the player
  // under it, or under the cards).
  const { flanked, centred } = songTopKinds(top);
  // The player under the cards, at the window's foot, on every screen (Tune → Song page, the Figma's 622:9100).
  const foot = top === "foot";
  // Close is drawn as big as the landing page's sort and arrow, so it's sized from the landing wheel's text, measured here
  // too (SongTitle.tsx songCornerBox), as Back and Share, which take the same sizes.
  const landing = useLandingSettings().settings;
  const look = searchBarLook(landing.bar);
  const layout = useWheelLayout(titles, typeface.key, wheelSettings(landing.wheel), look);
  const { disc, box } = songCornerBox(layout, look, iconsTune.glass);
  // There, on phones, set as big as fits it in two lines (useTitleFit): fitted again as the buttons' size comes (the
  // room beside them), before that's painted.
  const titleRef = useRef<HTMLHeadingElement>(null);
  useTitleFit(titleRef, flanked ? `${top} ${entry.title} ${box}` : null);
  // The artist's text, which flies with the title (TitleFlight.tsx).
  const artistRef = useRef<HTMLSpanElement>(null);
  // The title and artist as laid out on this page, for their flights (the artist as one, not word by word).
  const pageLines = (): Line[] | null =>
    titleRef.current && artistRef.current
      ? [
          { el: titleRef.current, text: entry.title },
          { el: artistRef.current, text: entry.artist, whole: true },
        ]
      : null;
  const backdrop = { title: entry.title, artist: entry.artist, cover: `/covers/${entry.cover.file}`, coverKind: entry.cover.kind };
  // The backdrop is the site's one window (backdrops/Stage.tsx): this song's pane on it (a new one per style while tuning,
  // so switching styles crossfades).
  const scene = songScene(entry.slug, backdrop, variant, tune.params[variant], songTop.cover, coverSwap.swap); // cover swap trial: coverSwap
  const sceneKey = scene.key;
  const stage = useStage();
  // Turned to as the next song (1) or the previous (-1): its title comes up from below, or down from above.
  const [turnedIn] = useState(() => stage.turnOf(sceneKey));
  // Leaving this song: its title and cards (and, back to all songs, the player) fade out, then the next page comes;
  // to another song, they drift the way the songs turn (up to the next one, down to the previous).
  const [out, setOut] = useState<"landing" | "song" | null>(null);
  const [outDir, setOutDir] = useState<PageDir | 0>(0);
  // (Not once it's on its way out: song to song, the next song's scene is already up, see go; nor before its saved
  // settings are read, so its fog is built once, with them.)
  useStageScene(out || !tune.ready ? null : scene);
  // Coming from another song, the title and cards wait (their entrances held at the start, hidden) until the cover's
  // crossfade is over, then come up.
  const [held, setHeld] = useState(() => stage.lastMode() === "song");
  useEffect(() => {
    if (held) return stage.afterShown(sceneKey, () => setHeld(false));
  }, [held, stage, sceneKey]);
  // Opened from the landing wheel with its title flying here (Tune → Title move: TitleFlight.tsx), its artist with it;
  // or turned to from another song with the title flying (the user's, 2026-12-03), its title and artist coming in word by
  // word from below (the next song) or above, once the cover's crossfade is over (as their entrance did): laid out at once,
  // without their entrance, but hidden until the flying copy lands on them: once the buttons' size is in (it waits for the
  // typefaces: until then the title is laid out beside 40px ones, at another size, its lines broken elsewhere, which the
  // copy would land on), two frames on, once its fit on phones is in.
  const [flewIn] = useState(() => titleFlying(entry.slug));
  const [turnIn] = useState(() => !flewIn && turnedIn !== 0 && savedTitleMove() === "fly");
  const [flying, setFlying] = useState(flewIn || turnIn);
  const sized = box !== null;
  useEffect(() => {
    if (!flying || !sized || (turnIn && held)) return;
    let live = true;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (!live) return;
        const lines = pageLines();
        const done = () => live && setFlying(false);
        if (!lines || !(turnIn ? startTurnFlight(entry.slug, lines, turnedIn as PageDir, "in", done) : landTitleFlight(entry.slug, lines, () => {}, done))) setFlying(false);
      });
    });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pageLines reads the refs and this song's text
  }, [flying, sized, held, turnIn, turnedIn, entry.slug, entry.title, entry.artist]);
  // (Hidden by visibility: the hand-over fades them in from unseen to their own opacity.)
  const titleHidden = flying ? { visibility: "hidden" as const } : undefined;
  // Entering from the wheel (or by the song's address), Back and Share (or Close) fade in and rise, finishing as the
  // title comes to rest: with it flying, as it lands; else with its own entrance (song-top.ts cornerEntrance, the
  // user's, 2026-12-04). From when they can first be shown (their size comes from the wheel's measures). Song to song
  // they stay where they are (asked as the page arrives, as the title's entrance is).
  const [fromSong] = useState(() => stage.lastMode() === "song");
  const corners = useRef<HTMLElement[]>([]);
  const corner = (el: HTMLElement | null) => {
    if (el && !corners.current.includes(el)) corners.current.push(el);
  };
  const cornersIn = useRef(false);
  useLayoutEffect(() => {
    if (!sized || cornersIn.current) return;
    cornersIn.current = true;
    const t = cornerEntrance({ now: performance.now(), landsAt: flewIn ? titleLandsAt(entry.slug) : null, title: entranceLeft(titleRef.current?.parentElement), fromSong, reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches });
    if (!t) return;
    const anims = corners.current.filter((el) => el.isConnected).map((el) => el.animate(cornerKeyframes(t.delay, t.ms), { duration: t.delay + t.ms, fill: "backwards" }));
    return () => {
      for (const a of anims) a.cancel();
      cornersIn.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as they can first be shown
  }, [sized]);
  const router = useRouter();
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true); // gone already (Back): don't navigate after all
  }, []);
  // Back to all songs (Close, or Back after turning through songs), the landing wheel comes up on the song last shown.
  useEffect(() => {
    sessionSet(LANDING_FOCUS_KEY, entry.slug);
  }, [entry.slug]);
  // Reached by a card's address (app/songs/[slug]/[card]): the entry it arrived on becomes the song's own, and the card,
  // opening once the cards are in (CardGrid), adds its step over it as a tap does, so Back closes the card and stays here.
  // Once: the entry is marked (share/arrival.ts), so coming back to it later shows the song page without the card again.
  // Decided as the page first renders, before any effect marks it (React runs effects twice while developing).
  const [arriving] = useState(() => !!openCard && typeof window !== "undefined" && arrivalPending());
  useEffect(() => {
    if (arriving) markArrived(songPath(entry.slug));
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // `dir`: to the next or previous song, which way the page turns (⏮ / ⏭ and the gestures); `replace`: in place of this
  // page in the history (the gestures: Back goes to the page before the songs, not through each).
  const go = (href: string, to: "landing" | "song", next?: SongLink, how: { dir?: PageDir; replace?: boolean } = {}) => {
    if (out) return;
    // This page's exit, from now (BACK_EXIT, quicker back to all songs with the title flying); Back and Share go with it.
    const flies = to === "landing" && titleFlight.move === "fly";
    if (to === "landing") cornersOut(corners.current, flies ? BACK_EXIT : TIMING.songExit);
    const exited = new Promise((r) => window.setTimeout(r, flies ? BACK_EXIT : TIMING.songExit));
    // Back to all songs, the cover moves: the page changes once it's moving (its rendering then can't hold it up), but
    // with the title flying, as soon as this page's exit is over: the wheel's rows sweep in sooner (the user's,
    // 2026-12-03), the cover's move setting off a moment later if the wheel's page is quick to come. The landing page's
    // fog starts building now, under the moving cover, so it's ready to mist over as the cover lands.
    const moving = to === "landing" ? stage.leave({ mode: "landing", song: backdrop, scene: landingScene(backdrop, landing.fog, false, coverSwap.swap, coverSwap.middle) }) /* cover swap trial: coverSwap */ : Promise.resolve();
    // Back to all songs, the title flies back into the wheel (Tune → Title move), where the wheel will show it.
    const at = titles.indexOf(entry.title);
    const lines = pageLines();
    if (to === "landing" && titleFlight.move === "fly" && lines && layout.ready && at >= 0) flyBackToWheel(entry.slug, lines, entry.title, layout.widthsAt100[at], layout.geo.textSize, layout.geo.maxText);
    // To the next or previous song, the title leaves word by word, the way the songs turn, and the artist with it.
    if (to === "song" && how.dir && titleFlight.move === "fly" && lines) startTurnFlight(entry.slug, lines, how.dir, "out");
    setOut(to);
    setOutDir(how.dir ?? 0);
    // To another song: its backdrop starts building now, while this page fades out and the next one loads, and
    // crossfades in as soon as it has drawn, drifting the way the songs turn (the next page shows the very same scene,
    // so it's kept).
    if (next) {
      const song = { title: next.title, artist: next.artist, cover: next.cover, coverKind: next.coverKind };
      stage.show(songScene(next.slug, song, variant, tune.params[variant], songTop.cover, coverSwap.swap), { drift: (how.dir ?? 0) * turnTune.drift });
    }
    void Promise.all([flies ? null : moving, exited]).then(() => !gone.current && (how.replace ? router.replace(href) : router.push(href)));
  };
  const turnTo = (dir: PageDir) => {
    const to = nav && (dir === 1 ? nav.next : nav.prev);
    if (to) go(`/songs/${to.slug}/`, "song", to, { dir, replace: true });
  };
  useSongTurn(turnTo);
  // Escape, as Close (the landing wheel comes up on this song: LANDING_FOCUS_KEY, set above).
  useSongClose(() => go("/", "landing"));
  // A two-finger swipe to the right, likewise (the browser's own Back swipe left this song ahead of the wheel).
  useSongSwipeBack(() => go("/", "landing"));
  useDevBadgeAt(DEV_BADGE_LEFT_MIDDLE);
  // How far the title and cards drift as they fade out to another song (px; the incoming title's own rise: globals.css
  // page-enter).
  const outShift = out === "song" && outDir ? { translate: `0 ${-outDir * 8}px` } : undefined;
  // (Quicker back to all songs with the title flying: BACK_EXIT.)
  const fadeMs = out === "landing" && titleFlight.move === "fly" ? "duration-[100ms]" : "duration-[180ms]";
  const fade = `transition-[opacity,translate] ${fadeMs} ease-out`;
  // The cards and the player are glass, so they fade out by --page-fade (each applies it to itself: globals.css
  // .page-faded), not by their wrapper's opacity: that cut their glass off from the page behind, and the frost dropped
  // out as the fade began (the user saw the row of cards flash, 2026-12-10).
  const glassFade = `transition-[translate,--page-fade] ${fadeMs} ease-out`;
  // Share: the share sheet (share/ShareSheet.tsx), for the song from the corner button, or for a card from its own (an
  // open card's source line: share/CardShareButton.tsx, through ShareContext).
  const [sharing, setSharing] = useState<{ subject: ShareSubject; anchor: HTMLElement } | null>(null);
  const shareSong = { slug: entry.slug, title: entry.title, artist: entry.artist };
  const shareApi: ShareApi = { song: shareSong, open: (subject, anchor) => setSharing({ subject, anchor }) };
  // The landing search bar arrow's colour and opacity (Tune → Search bar), so the top's buttons and it read as one set of
  // icons; hidden until the landing wheel has been measured (their size comes from it).
  const iconStyle = { width: box ?? 0, height: box ?? 0, "--icon": look.iconColor, "--icon-a": look.arrowOpacity, "--icon-grey": `${iconGrey.grey} ${iconGrey.grey} ${iconGrey.grey}` } as React.CSSProperties;
  const iconClass = `${iconsTune.glass ? "" : ICON_HOVER} text-[rgb(var(--icon))] ${box ? "" : "invisible"}`;
  // Back and Share stand in the two top corners as the title stood (the page's margin in, its top as the title's was:
  // --head-top), their boxes 3/32 wider than their circles each side.
  const cornerTop = "calc(var(--head-top) - var(--corner-box, 40px) * 3 / 32)";
  const cornerSide = (side: "left" | "right") => `calc(max(var(--page-x), env(safe-area-inset-${side})) - var(--corner-box, 40px) * 3 / 32)`;
  const leave = {
    href: "/",
    onClick: () => sessionSet(LANDING_FOCUS_KEY, entry.slug),
    onNavigate: (e: { preventDefault: () => void }) => {
      e.preventDefault();
      go("/", "landing");
    },
  };

  return (
    // The fingerprints of the cards' icons, for their addresses (cards/Attribution).
    <IconVersions.Provider value={icons}>
    <ShareContext.Provider value={shareApi}>
    <GlassProvider value={glass.settings}>
    {/* The top's corners and margins (SongTitle.tsx songTopVars; the title's caps stay level with the close button's
        circle on phones: the header's phone padding). */}
    <main data-song-page className={`flex min-h-dvh w-full flex-col ${songTopVars(centred)} ${held ? "entrance-hold" : ""}`} style={{ "--corner-box": box ? `${box}px` : undefined, "--enter-y": turnedIn < 0 ? "-8px" : undefined } as React.CSSProperties}>
      {/* Back to all songs: the landing page, its wheel on this song. In the top right corner, and drawn as
          big as the search bar's sort and arrow (barIcon; Phosphor's x-circle, svg/x-circle.svg, its ring 13/16 of its box); with Tune
          → Icons a circle of the search bar's glass (Tune → Search bar glass) 80% as big as its sort and arrow, and lit, swelling
          under a press, as they are (globals.css .glass-disc). */}
      {top === "close" ? (
        <Link {...leave} ref={corner} aria-label="Close, back to song wheel" title="Back to song wheel" className={`${TOP_RIGHT} ${iconClass}`} style={iconStyle} data-icons={greyWhere ?? undefined}>
          {box && <Hit size={box} />}
          {disc ? (
            <CornerIcon glyph="close" disc={disc} box={box ?? 0} />
          ) : (
            <svg viewBox="0 0 256 256" className="size-full" fill="currentColor" aria-hidden style={{ opacity: "var(--icon-in, 1)" }}>
              <path d="M165.66,101.66,139.31,128l26.35,26.34a8,8,0,0,1-11.32,11.32L128,139.31l-26.34,26.35a8,8,0,0,1-11.32-11.32L116.69,128,90.34,101.66a8,8,0,0,1,11.32-11.32L128,116.69l26.34-26.35a8,8,0,0,1,11.32,11.32ZM232,128A104,104,0,1,1,128,24,104.11,104.11,0,0,1,232,128Zm-16,0a88,88,0,1,0-88,88A88.1,88.1,0,0,0,216,128Z" />
            </svg>
          )}
        </Link>
      ) : (
        <>
          {/* The Figma's options (Tune → Song page): Back, the same way back as Close, in the top left corner, and
              Share in the top right, drawn as Close is (iOS's chevron.left and square.and.arrow.up). */}
          <Link {...leave} ref={corner} aria-label="Back to song wheel" title="Back to song wheel" className={`fixed z-30 grid place-items-center ${iconClass}`} style={{ ...iconStyle, top: cornerTop, left: cornerSide("left") }} data-icons={greyWhere ?? undefined}>
            {box && <Hit size={box} />}
            <CornerIcon glyph="back" disc={disc} box={box ?? 0} />
          </Link>
          <button type="button" ref={corner} onClick={(e) => shareApi.open({ song: shareSong }, e.currentTarget)} aria-label="Share this song" title="Share" className={`fixed z-30 grid cursor-pointer place-items-center ${iconClass}`} style={{ ...iconStyle, top: cornerTop, right: cornerSide("right") }} data-icons={greyWhere ?? undefined}>
            {box && <Hit size={box} />}
            <CornerIcon glyph="share" disc={disc} box={box ?? 0} />
          </button>
        </>
      )}
      {/* The title and artist at the top left of the window on every screen (on phones as the Figma's mobile frame has
          them, 20px in from the left). With Close (as it was) the title runs as wide as there's room for, on one line
          where it fits: on the right it stops short of the close button's circle (px-beside-close, which keeps clear of a
          notch too). Its box starts at its capitals (text-box trim), so the gap above the letters is --head-top (the
          line height had put them 6-8px lower). With Back and Share, as the Figma's options have them (611:5726,
          612:6125): the title and artist under the buttons, the title's line box (the font's own line height, untrimmed)
          20px below them; or between them: on phones smaller (25px and 16px) and centred, the title's line box 0.56 of
          its size above the buttons' middle (so its capitals are about level with their middle), the artist 8px under
          it, a long title breaking onto a second line, balanced; on wider screens (the user's, 2026-12-01) at 40 and
          24px, at the left, the close button's gap right of Back, the title's capitals level with the top of its circle
          (--head-top, trimmed as with Close), then lower by as much as its tallest letters stand above the capitals
          (titleInkDrop: the ascenders, or Chinese characters), so their tops are level with it, and 8px more (the
          user's, 2026-12-01); the player at the page's margin under Back. Or (the 4th top, the user's, 2026-12-02)
          centred, at 40 and 24px (25 and 16 on phones), the title as high as beside Back (its tallest letters 0.2 em,
          8px at 40, below the circles' tops) on every screen, the player centred under it. Either way the lines stop
          that gap short of the buttons. On phones, a title that would wrap past two lines there is set smaller until it
          fits in two, down to 18px (useTitleFit, the user's, 2026-12-02). */}
      <header style={{ ...songHeaderStyle(flanked), ...outShift }} className={`${fade} ${out ? "opacity-0" : ""} ${songHeaderClass(top)}`}>
        <Entrance still={flewIn || turnIn}>
          <SongTitle title={entry.title} top={top} titleRef={titleRef} style={titleHidden} />
        </Entrance>
        {/* Set for the visible gap: 15px from the title's descenders to the artist (13.5 on phones, where it's 21px). */}
        {/* With the title flying in, the artist flies with it (hidden till then). */}
        <Entrance as="p" still={flewIn || turnIn} className={songArtistClass(flanked)}>
          <span ref={artistRef} style={titleHidden}>
            {entry.artist}
          </span>
        </Entrance>
      </header>

      {/* The cards sit at the foot of the window, with either card size (Tune → Cards): pushed down by the space above
          them, and held there (sticky) when the window is too short for everything, so the top of the page slides under
          them. The player goes under the song's name, 50px from the artist's descenders; on phones it joins the cards,
          at their own gap (13px, CardGrid) above them, or below them (Tune → Cards: Player on phones), the window's foot
          then under the player. One player either way: elsewhere its group is see-through to the page's layout
          (contents), and the order puts it under the header and the cards at the foot; on phones the group is one column,
          after the space, held at the foot, its order putting the player above the cards or below. With the player under
          the cards (Tune → Song page, the Figma's 622:9100) it's that column on every screen: on wider ones 20px under
          the cards and 24px above the window's bottom (the user's, 2026-12-02; the Figma had 16), centred. */}
      <div className={foot ? "sticky bottom-0 order-3 flex flex-col phone:order-2" : "contents phone:sticky phone:bottom-0 phone:order-2 phone:flex phone:flex-col"}>
        {/* The player stays put from song to song (no entrance coming from another song's page); its cover changes with
            the backdrop (PlayerCover). A finger wipes the fog behind it only after holding still (data-wipe-hold:
            backdrops/variants.tsx), as it's mostly controls. */}
        <div data-wipe-hold className={`${glassFade} ${out === "landing" ? "[--page-fade:0]" : ""} px-page ${foot ? "order-4 pb-[max(24px,env(safe-area-inset-bottom))] phone:pb-[max(13px,env(safe-area-inset-bottom))]" : `order-1 mt-[45px] phone:mt-0 ${playerBelow ? "phone:order-4 phone:pb-[max(13px,env(safe-area-inset-bottom))]" : ""}`}`}>
          {/* With a centred title (Tune → Song page: title between, centred; or at the left, on phones), centred too. Its
              glass fades itself up (holdsGlass, PreviewBar's page-faded): this wrapper fading up cut it off from the page
              for the whole fade, and it snapped to glass as the fade ended (the user saw a flash, 2026-12-05). */}
          <Entrance stayFrom="song" holdsGlass className={centred ? "flex justify-center" : top === "between" ? "phone:flex phone:justify-center" : ""}>
            <PreviewBar cover={backdrop.cover} coverDrift={turnTune.coverDrift} preview={entry.preview} nav={nav} links={streamLinks(entry)} onSkip={(href, to, dir) => go(href, "song", to, { dir })} row={songTop.player === "row"} />
          </Entrance>
        </div>
        <CardGrid
          cards={rowCards(entry.cards, visitors, entry.slug)}
          slug={entry.slug}
          openOnArrival={arriving ? openCard : undefined}
          mobile={mobileCard.variant}
          style={outShift}
          // On phones the row ends the cards' own gap (13px) above the window's bottom, clear of the home indicator, or
          // above the player under them; with the player under them everywhere, 20px above it on wider screens. With the
          // player under them, the cards rise into place from only that gap below (--rise-from: globals.css glass-rise),
          // not from behind the player.
          className={`${glassFade} ${out === "landing" ? "translate-y-1.5" : ""} ${out ? "[--page-fade:0]" : ""} order-3 ${foot ? "pb-5 [--rise-from:20px] phone:pb-[13px] phone:[--rise-from:13px]" : `sticky bottom-0 pb-[max(28px,env(safe-area-inset-bottom))] phone:static ${playerBelow ? "phone:pb-[13px] phone:[--rise-from:13px]" : "phone:pb-[max(13px,env(safe-area-inset-bottom))]"}`}`}
        />
      </div>
      <div className="order-2 min-h-10 flex-1 phone:order-1" />

      {/* Shaking the phone lets drops fall down this song's glass, as on the landing page (landing/ShakeDrops; on an
          iPhone once the motion sensor has been allowed, which the landing page's 💧 asks for). */}
      <ShakeDrops ready={!out && tune.ready} onDrop={() => stage.drip(sceneKey)} onSplash={() => stage.splash(sceneKey)} busy={() => stage.splashing(sceneKey)} />

      {TUNING && (
        <BackdropSwitcher
          value={variant}
          onChange={setVariant}
          params={tune.params[variant]}
          onParam={(key, v) => tune.setParam(variant, key, v)}
          onReset={() => tune.reset(variant)}
          lead={[typeface.section, iconsTune.section, songTop.section, titleFlight.section, coverSwap.section /* cover swap trial */, splashTune.section]}
          extra={[glass.section, mobileCard.section, turnTune.section]}
          // At the left edge's middle, clear of the top's buttons whichever top (useDevBadgeAt: Next's badge just above
          // it), its panel opening to its right, in the middle of the window.
          className="top-[calc(50%_+_2px)] left-[max(18px,calc(env(safe-area-inset-left)_-_2px))]"
          panelClassName="fixed top-1/2 left-[max(62px,calc(env(safe-area-inset-left)_+_42px))] -translate-y-1/2 max-h-[calc(100dvh-2rem)]"
        />
      )}
    </main>
      <ShareSheet subject={sharing?.subject ?? null} anchor={sharing?.anchor ?? null} images={shareImages} onClose={() => setSharing(null)} />
    </GlassProvider>
    </ShareContext.Provider>
    </IconVersions.Provider>
  );
}

/**
 * Leaving for the wheel, Back and Share (or Close: `els`) fade out and sink over `ms`, with the page's own exit, so
 * they're gone as the wheel's page and its emoji come (song-top.ts cornerExitKeyframes). As copies, set where they are
 * on a layer of their own over the next page, the buttons themselves hidden: the page changes under them as their
 * fade ends, and they'd be cut off. None with less motion asked for.
 */
function cornersOut(els: HTMLElement[], ms: number) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const shown = els.filter((el) => el.isConnected && el.getBoundingClientRect().width > 0);
  if (!shown.length) return;
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  Object.assign(host.style, { position: "fixed", inset: "0", zIndex: "30", pointerEvents: "none" });
  const anims = shown.map((el) => {
    const b = el.getBoundingClientRect();
    const copy = el.cloneNode(true) as HTMLElement;
    for (const a of [...copy.attributes]) if (a.name !== "class" && a.name !== "style") copy.removeAttribute(a.name);
    // In the colour it shows (a bright song's grey comes from its data-icons, which the copy doesn't keep).
    Object.assign(copy.style, { position: "fixed", left: `${b.left}px`, top: `${b.top}px`, right: "auto", bottom: "auto", width: `${b.width}px`, height: `${b.height}px`, margin: "0", color: getComputedStyle(el).color });
    host.append(copy);
    el.style.visibility = "hidden";
    return copy.animate(cornerExitKeyframes(), { duration: ms, fill: "forwards" });
  });
  document.body.append(host);
  void Promise.allSettled(anims.map((a) => a.finished)).then(() => host.remove());
}

/**
 * What's left of an entrance (globals.css page-enter) running on `el`: ms till its rise starts (below zero once it has)
 * and till it's over. Null if none is running.
 */
function entranceLeft(el: Element | null | undefined): { startIn: number; endIn: number } | null {
  const a = el?.getAnimations().find((x) => x instanceof CSSAnimation && x.animationName.startsWith("page-enter"));
  const t = a?.effect?.getComputedTiming();
  if (!t || t.localTime === null || t.localTime === undefined) return null;
  const local = Number(t.localTime);
  const end = Number(t.endTime);
  return local < end ? { startIn: (t.delay ?? 0) - local, endIn: end - local } : null;
}

/**
 * A top button's drawing, centred in its box (`box` px): with Tune → Icons' Liquid Glass a circle of the search bar's
 * glass `disc` px across with the glyph on it (lit, swelling under a press: globals.css .glass-disc, so it must be the
 * button's own child); else the glyph in a ring as the outline icons' (13/16 of the box), in the icon colour.
 */
function CornerIcon({ glyph, disc, box }: { glyph: Glyph; disc: number | null; box: number }) {
  if (disc)
    return (
      <BarPane height={disc} disc className="absolute top-1/2 left-1/2" style={{ width: disc, height: disc, translate: "-50% -50%", opacity: "var(--icon-in, 1)" }}>
        <GlyphSvg glyph={glyph} size={glyphSize(disc)} frame={disc} />
      </BarPane>
    );
  return (
    <span aria-hidden className="absolute inset-0 grid place-items-center" style={{ opacity: "var(--icon-in, 1)" }}>
      <span className="absolute inset-[9.375%] rounded-full border-[1.5px] border-current" />
      <GlyphSvg glyph={glyph} size={glyphSize(box * DRAWING)} frame={box * DRAWING} />
    </span>
  );
}

/**
 * The dev tools on a song page (dev only), out of the way of the top's buttons (Tune → Song page): at the left edge's
 * middle, Next's badge (32px) above the Tune button (36px), 8px apart, the pair centred on the middle (the badge's top
 * 38px above it, the button's 2px below), the two centred on one line 36px in, as they are side by side in the top left
 * corner elsewhere.
 */
/** Back to all songs with the title flying back (Tune → Title move), how long (ms) the page's own text and cards fade
 * out before the landing page comes (else TIMING.songExit, 180): sooner, so the landing's wheel and buttons come in as
 * the title arrives rather than after (the user's, 2026-12-03). */
const BACK_EXIT = 100;
const DEV_BADGE_LEFT_MIDDLE = "#devtools-indicator { top: calc(50% - 38px) !important; left: max(20px, env(safe-area-inset-left)) !important; right: auto !important; bottom: auto !important; }";
