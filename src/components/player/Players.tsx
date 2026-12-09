"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { Neighbours, SongLink } from "@/content/neighbours";
import { GlassEdge, useGlass, useGlassSettings } from "../glass/Glass";
import { glassLook, PLAYER_HEIGHT, PLAYER_INSET } from "../glass/settings";
import { ListenOn } from "./ListenOn";
import { PlayerCover } from "./PlayerCover";
import type { StreamLinks } from "./stream-links";
import { useSoundtrack } from "./Soundtrack";
import { announcePlay, clock, loadYouTube, onOtherPlay, youtubeVideoId, type YTPlayer } from "./youtube";

/**
 * The song's official 30-second preview (iTunes, streamed from the store), on a loop, in a 499×68 glass bar: the
 * cover on the left; in the middle previous / play / next, with the position bar under them; and on the right the song
 * on Spotify, Apple Music and YouTube Music. Every control shows a light circle on hover. The cover links to the song on
 * Apple Music (Apple asks previews to credit the store); on a turn to another song it changes with the backdrop,
 * drifting `coverDrift` px as it does (PlayerCover). Previous and next go to the songs either side of this one, in the
 * landing wheel's order. It plays through the site's soundtrack (Soundtrack.tsx), so music on from the landing page
 * plays on here without a break, and on into the previous or next song. A song with no preview (on neither Apple
 * Music nor Spotify, say) but a YouTube video (`youtubeUrl`) plays that instead, its picture out of sight in the bar
 * (useYouTubeFallback below); with neither, the bar stays, its play button disabled.
 *
 * `row` (Tune → Song page → Player): in one row instead, as the Figma has it (625:9187; the user's, 2026-12-02), where
 * there's room for it (640px wide and up; phones keep the bar): 608×52 (the Figma's was 48 tall), its ends round, the
 * cover (corners 6) 8px from its top and bottom as in the Figma (so 36px, the Figma's 32 grown with the bar) and 16px
 * in, then previous / play / next 16px apart, the position bar 24px on filling the room up to the links, as before 16px
 * from its times, and the links 16px on, the last one's mark 16px from the end, as far as the cover from the other
 * (the user's, 2026-12-02); all of it centred on the bar's middle (the Figma had the controls and the position bar 2px
 * lower, as in the bar; the user saw them sit low).
 */
export function PreviewBar({ cover, coverDrift, preview, youtubeUrl, nav, links, onSkip, row: rowAsked = false }: { cover: string; coverDrift: number; preview?: { url: string; link: string }; youtubeUrl?: string | null; nav?: Neighbours | null; links?: StreamLinks; onSkip?: (href: string, to: SongLink, dir: 1 | -1) => void; row?: boolean }) {
  const track = useSoundtrack();
  const roomy = useSyncExternalStore(onRoomChange, hasRoom, () => false);
  const row = rowAsked && roomy;
  // The one-row bar's glass: the player's, its ends round, the lens's bend no wider than half its height.
  const settings = useGlassSettings();
  const rowLook = useMemo(() => {
    if (!row) return undefined;
    const base = glassLook("player", settings);
    const bezel = Math.min(base.bezel, ROW_HEIGHT / 2);
    return { ...base, radius: ROW_HEIGHT / 2, bezel, refraction: base.bezel ? (base.refraction * bezel) / base.bezel : 0 };
  }, [row, settings]);
  const { attach, style, filter, look } = useGlass("player", { look: rowLook });

  const { follow } = track;
  useEffect(() => follow(preview?.url ?? null), [preview?.url, follow]);
  const mine = !!preview && track.src === preview.url;
  // No preview: the song's YouTube video stands in for it (null when there's a preview, or no video either).
  const videoId = !preview && youtubeUrl ? youtubeVideoId(youtubeUrl) : null;
  const fallbackHost = useRef<HTMLDivElement>(null);
  const fallback = useYouTubeFallback(videoId, fallbackHost);
  // The button is the soundtrack's switch too, as it is for a preview: playing switches the music on (so a preview
  // song turned to next plays on), pausing switches it off. The soundtrack itself has nothing to play here (its
  // followed song has no preview), so toggling it only moves the switch.
  const toggleFallback = () => {
    if (fallback.playing ? track.on : !track.on) track.toggle();
    fallback.toggle();
  };

  // The cover's corners follow the bar's: its radius is the bar's less the inset, so the gap stays even round the bend
  // (in one row, the Figma's 6).
  const art = row ? <PlayerCover own={cover} drift={coverDrift} radius={6} box={ROW_COVER} /> : <PlayerCover own={cover} drift={coverDrift} radius={look.radius - PLAYER_INSET} />;

  return (
    <div
      ref={attach}
      style={{ ...style, height: row ? ROW_HEIGHT : PLAYER_HEIGHT, paddingLeft: row ? 16 : PLAYER_INSET }}
      className={`glass relative flex w-full items-center overflow-hidden ${row ? "max-w-[608px] gap-4 pr-3" : "max-w-[499px] justify-between gap-2 pr-4 min-[400px]:gap-4"}`}
    >
      {filter}
      {/* The fallback video's player, out of sight in the bar (200×200, as YouTube asks; the bar clips it). */}
      {videoId && <div ref={fallbackHost} aria-hidden className="pointer-events-none absolute top-0 left-0 size-[200px] opacity-0 [&>iframe]:size-full" />}
      {preview ? (
        <a href={preview.link} target="_blank" rel="noopener noreferrer" title="Open in Apple Music" className="relative shrink-0">
          {art}
        </a>
      ) : (
        <span className="relative shrink-0">{art}</span>
      )}
      {/* The controls and the position bar fill the cover's height, less 4px at the top, so they sit as far in from the
          bar's bottom as it does and 4px further from its top: the icons' and the scrubber's own boxes (their hover
          circles, the touch target) overflow their rows, centred, without moving them. */}
      <div className={`relative flex min-w-0 items-center ${row ? "h-full flex-1 gap-6" : "mt-[4px] h-[44px] w-[240px] flex-col justify-between"}`}>
        <div className={`flex h-5 items-center ${row ? "shrink-0 gap-4" : "gap-3 min-[400px]:gap-6"}`}>
          {nav && <SkipLink to={nav.prev} next={false} onSkip={onSkip} />}
          <PlayButton playing={preview ? track.on && mine : fallback.playing} onClick={preview ? track.toggle : toggleFallback} disabled={!preview && (!videoId || fallback.state === "blocked")} />
          {nav && <SkipLink to={nav.next} next onSkip={onSkip} />}
        </div>
        <div className={`flex h-3 min-w-0 items-center ${row ? "flex-1" : "w-full justify-center"}`}>
          {preview ? (
            <Scrubber value={mine ? track.time : 0} max={mine ? track.duration : 30} onSeek={track.seek} knobOnDrag />
          ) : videoId && fallback.state !== "blocked" ? (
            <Scrubber value={fallback.time} max={fallback.duration} disabled={fallback.state !== "ready"} onSeek={fallback.seek} knobOnDrag />
          ) : videoId ? (
            // The video's owner blocks playback on other sites (CardVideo says the same): link out instead.
            <p className="truncate text-[12px] text-white/55">
              Plays on YouTube only ·{" "}
              <a href={youtubeUrl ?? undefined} target="_blank" rel="noopener noreferrer" className="text-white/80 underline decoration-white/30 underline-offset-4 transition-colors hover:text-white">
                Watch on YouTube
              </a>
            </p>
          ) : (
            <p className="truncate text-[12px] text-white/55">No preview available</p>
          )}
        </div>
      </div>
      {/* Pulled in by the 4px each mark has round it in its target, so the last one meets the padding (in one row, its
          target 12px from the end: the mark 16px, as the cover from the other end). */}
      {links && <ListenOn links={links} className={`relative shrink-0 ${row ? "" : "-mr-1"}`} />}
      <GlassEdge look={look} />
    </div>
  );
}

/**
 * A song with no preview, played from its YouTube video instead: the player sits out of sight in the bar (the host
 * PreviewBar renders for it) and only its sound is wanted, so the bar's own button and position bar drive it. It
 * starts only from that button (a click, as a card video does), never by itself on arrival. Starting it stops a card video,
 * and a card video (or a preview) starting stops it: it announces itself as the soundtrack, since for this song it
 * is, which also keeps the soundtrack switched on. At the end it starts over, as the preview loops. A video whose
 * owner blocks playback on other sites reports "blocked", and the bar links out instead.
 */
function useYouTubeFallback(id: string | null, host: React.RefObject<HTMLDivElement | null>) {
  const player = useRef<YTPlayer | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "blocked">("loading");
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  // Pressed before the player was ready: start as soon as it is.
  const wantPlay = useRef(false);
  // Announcing is synchronous, so this tells our own announcement from another player's.
  const announcing = useRef(false);
  const announce = useCallback(() => {
    announcing.current = true;
    announcePlay("soundtrack");
    announcing.current = false;
  }, []);
  // Another song's video: afresh, stopped, at 0:00.
  const [seenId, setSeenId] = useState(id);
  if (seenId !== id) {
    setSeenId(id);
    setState("loading");
    setPlaying(false);
    setTime(0);
    setDuration(0);
  }

  useEffect(() => {
    if (!id || !host.current) return;
    let alive = true;
    wantPlay.current = false;
    // YouTube swaps this element for its iframe, so React never manages it.
    const el = document.createElement("div");
    host.current.appendChild(el);
    // Captions are unloaded as they load, as in a card video (CardVideo): there's no picture to read them on anyway.
    const noCaptions = () => player.current?.unloadModule?.("captions");
    loadYouTube().then(
      (YT) => {
        if (!alive) return;
        player.current = new YT.Player(el, {
          videoId: id,
          host: "https://www.youtube-nocookie.com",
          width: 200,
          height: 200,
          playerVars: { controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, cc_load_policy: 0, origin: window.location.origin, enablejsapi: 1 },
          events: {
            onReady: () => {
              if (!alive) return;
              setDuration(player.current?.getDuration() ?? 0);
              setState("ready");
              if (wantPlay.current) {
                wantPlay.current = false;
                announce();
                player.current?.playVideo();
              }
            },
            onApiChange: noCaptions,
            onStateChange: (e) => {
              setPlaying(e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING);
              if (e.data === YT.PlayerState.PLAYING) {
                announce(); // a card video stops
                noCaptions();
                setDuration(player.current?.getDuration() ?? 0);
              } else if (e.data === YT.PlayerState.ENDED) {
                player.current?.seekTo(0, true); // and round again, as the preview loops
                player.current?.playVideo();
              }
            },
            // 101/150: blocked on other sites; 100: removed or private; 2/5: bad id or HTML5 trouble.
            onError: () => alive && setState("blocked"),
          },
        });
      },
      () => alive && setState("blocked"), // the player script didn't load (offline, blocked): link out instead
    );
    return () => {
      alive = false;
      player.current?.destroy();
      player.current = null;
      el.remove();
    };
  }, [id, host, announce]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setTime(player.current?.getCurrentTime() ?? 0), 250);
    return () => clearInterval(t);
  }, [playing]);

  // A card video or a preview starting stops it; its own announcement doesn't.
  useEffect(() => onOtherPlay("fallback", () => !announcing.current && player.current?.pauseVideo?.()), []);

  const toggle = () => {
    if (playing) {
      player.current?.pauseVideo();
      return;
    }
    announce();
    if (player.current && state === "ready") player.current.playVideo();
    else wantPlay.current = true;
  };
  const seek = (s: number) => {
    player.current?.seekTo(s, true);
    setTime(s);
  };
  return { state, playing, time, duration, toggle, seek };
}

/** The one-row player's height, px (the Figma's 625:9187 had 48; the user's 52, 2026-12-02). */
const ROW_HEIGHT = 52;
/** Its cover, px: 8px from the bar's top and bottom, as in the Figma (its 32 in 48). */
const ROW_COVER = ROW_HEIGHT - 16;
/** Room for the one-row player: 640px wide and up, as the page's own wider layouts (phones keep the bar). */
const ROOM = "(min-width: 640px)";
const hasRoom = () => matchMedia(ROOM).matches;
function onRoomChange(change: () => void) {
  const m = matchMedia(ROOM);
  m.addEventListener("change", change);
  return () => m.removeEventListener("change", change);
}

/**
 * Previous or next song (⏮ / ⏭): a quiet icon link either side of the play button. `onSkip` takes the in-app
 * navigation over (the page plays its way out first, turning the way it goes: 1 to the next song, -1 to the previous);
 * a ⌘-click or middle click still opens a new tab.
 */
function SkipLink({ to, next, onSkip }: { to: SongLink; next: boolean; onSkip?: (href: string, to: SongLink, dir: 1 | -1) => void }) {
  const label = `${next ? "Next" : "Previous"} song: ${to.title}`;
  const href = `/songs/${to.slug}/`;
  return (
    <Link
      href={href}
      onNavigate={(e) => {
        if (!onSkip) return;
        e.preventDefault();
        onSkip(href, to, next ? 1 : -1);
      }}
      aria-label={label}
      title={label}
      className="hit relative grid size-8 shrink-0 place-items-center rounded-full text-white/70 transition-colors hover:bg-white/15 hover:text-white"
    >
      <svg viewBox="0 0 16 16" className={`size-6 ${next ? "" : "-scale-x-100"}`} fill="currentColor" aria-hidden>
        <path d="M3 3.6v8.8a.7.7 0 0 0 1.1.6l6.6-4.4a.7.7 0 0 0 0-1.2L4.1 3a.7.7 0 0 0-1.1.6Z" />
        <rect x="11.6" y="3" width="1.8" height="10" rx=".6" />
      </svg>
    </Link>
  );
}

/** The player's play/pause button: a plain white triangle, two bars while playing; a light circle shows on hover. */
export function PlayButton({ playing, onClick, disabled }: { playing: boolean; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={playing ? "Pause" : "Play"}
      className="hit relative grid size-9 shrink-0 place-items-center rounded-full text-white transition-colors hover:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent"
    >
      <svg viewBox="0 0 24 24" className="size-8" fill="currentColor" aria-hidden>
        {playing ? (
          <>
            <rect x="6" y="5" width="4" height="14" rx="1.2" />
            <rect x="14" y="5" width="4" height="14" rx="1.2" />
          </>
        ) : (
          <path d="M8 5.6v12.8a1 1 0 0 0 1.53.85l10.1-6.4a1 1 0 0 0 0-1.7L9.53 4.75A1 1 0 0 0 8 5.6Z" />
        )}
      </svg>
    </button>
  );
}

/**
 * The players' slim position bar, elapsed time on the left and the length on the right. `knobOnDrag`: its knob shows
 * only while it's pressed and dragged (or focused from the keyboard).
 */
export function Scrubber({ value, max, onSeek, disabled, knobOnDrag }: { value: number; max: number; onSeek: (s: number) => void; disabled?: boolean; knobOnDrag?: boolean }) {
  const end = max || 1;
  const at = Math.min(value, end);
  const [dragging, setDragging] = useState(false);
  // Let go anywhere (the pointer can leave the bar mid-drag).
  useEffect(() => {
    if (!dragging) return;
    const up = () => setDragging(false);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [dragging]);
  return (
    <div className={`flex min-w-0 flex-1 items-center gap-2 text-[12px] text-white/55 tabular-nums min-[400px]:gap-4 ${disabled ? "opacity-40" : ""}`}>
      <span>{clock(value)}</span>
      <input
        type="range"
        min={0}
        max={end}
        step={0.1}
        value={at}
        disabled={disabled}
        onChange={(e) => onSeek(Number(e.target.value))}
        aria-label="Position"
        onPointerDown={knobOnDrag ? () => setDragging(true) : undefined}
        data-knob={knobOnDrag ? (dragging ? "shown" : "hidden") : undefined}
        className="scrub min-w-0 flex-1"
        style={{ "--p": `${(at / end) * 100}%` } as CSSProperties}
      />
      <span>{clock(max)}</span>
    </div>
  );
}
