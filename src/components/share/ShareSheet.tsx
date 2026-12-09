"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ShareImages } from "@/content/share-images";
import { COARSE_QUERY, matches, PHONE_LAYOUT_QUERY } from "../env";
import { GlassEdge, useGlassSettingsOrSaved } from "../glass/Glass";
import { fallbackFilter, fillColor, glassLook } from "../glass/settings";
import { shareText, shareUrl, type ShareSubject } from "./share";
import { SHARE_ICONS } from "./share-icons";
import { linkHref, pictureMode, shownTargets, TARGET_LABEL, type Device, type TargetKey } from "./targets";

/** The panel's width on wider screens, its corners (the sort menu's, Apple's Liquid Glass menu), and its gap from its
 *  button and least room from the window's edges, px. */
const PANEL = { width: 320, radius: 32, gap: 8, margin: 8 };

/** What the sheet needs to know about the browser it's in (targets.ts decides with it). */
export function readDevice(): Device {
  let canShareFiles = false;
  try {
    canShareFiles = !!navigator.canShare?.({ files: [new File([""], "probe.jpg", { type: "image/jpeg" })] });
  } catch {
    // No file sharing.
  }
  return { ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints ?? 0, coarse: matches(COARSE_QUERY), canShare: typeof navigator.share === "function", canShareFiles };
}

type Props = {
  /** What's shared (the song, or one of its cards), or null when the sheet is closed. */
  subject: ShareSubject | null;
  /** The button it was opened from: on wider screens it grows out of it; focus goes back to it on closing. */
  anchor: HTMLElement | null;
  /** The song's share pictures (content/share-images.ts): the one for posting is also the sheet's little cover. */
  images: ShareImages;
  onClose: () => void;
};

/**
 * The share sheet (docs/plans/2026-12-04-share-design.md): the song or card at the top, then sending a link (Copy link,
 * Messages, WhatsApp, Email) and posting (X, Facebook, Instagram, TikTok), and More… for the system's own sheet where
 * there is one. In the cards' glass, as the sort menu is: on wider screens a panel growing out of its button, on phones
 * a sheet coming up from the window's foot over a dim. Above an open card. Closes on a choice, Escape, or a press
 * anywhere else; focus goes into it and back to its button.
 */
export function ShareSheet(props: Props) {
  if (typeof document === "undefined") return null;
  const { subject, anchor } = props;
  return createPortal(<AnimatePresence>{subject && anchor && <Sheet key={`${subject.song.slug} ${subject.card?.id ?? ""}`} {...props} subject={subject} anchor={anchor} />}</AnimatePresence>, document.body);
}

function Sheet({ subject, anchor, images, onClose }: Props & { subject: ShareSubject; anchor: HTMLElement }) {
  const pane = useRef<HTMLDivElement | null>(null);
  const look = glassLook("card", useGlassSettingsOrSaved());
  const [phone] = useState(() => matches(PHONE_LAYOUT_QUERY));
  const [device] = useState(readDevice);
  const targets = shownTargets(device);
  const url = shareUrl(subject, location.origin);
  const text = shareText(subject);
  const [copied, setCopied] = useState(false);
  // Said in the header a moment after Instagram or TikTok on a computer.
  const [note, setNote] = useState<string | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number; origin: string } | null>(null);
  const closing = useRef(false);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    onClose();
  };

  // On wider screens, placed by its button before the first paint (and again if the window changes size): under it, or
  // over it if there's no room; lined up with its right edge when it's in the window's right half, else its left.
  useLayoutEffect(() => {
    if (phone) return;
    const measure = () => {
      const a = anchor.getBoundingClientRect();
      const m = pane.current;
      if (!m) return;
      const { width, gap, margin } = PANEL;
      const wanted = a.left + a.width / 2 > window.innerWidth / 2 ? a.right - width : a.left;
      const left = Math.min(Math.max(margin, wanted), window.innerWidth - width - margin);
      const below = a.bottom + gap + m.offsetHeight <= window.innerHeight - margin;
      const top = below ? a.bottom + gap : Math.max(margin, a.top - gap - m.offsetHeight);
      setPlace({ left, top, origin: `${a.left + a.width / 2 - left}px ${below ? 0 : m.offsetHeight}px` });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [anchor, phone]);

  // The picture for posting (Instagram, TikTok), fetched as the sheet opens and never before (the sheet's little cover
  // is the same file), so it's at hand when one is pressed: Safari only lets a share start straight from the press.
  const picture = useRef<{ blob: Blob; file: File } | null>(null);
  const pictureName = `${subject.song.title} – ${subject.song.artist}.jpg`.replace(/[/\\:*?"<>|]/g, "");
  useEffect(() => {
    let gone = false;
    fetch(images.square)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`${r.status}`))))
      .then((blob) => {
        if (!gone) picture.current = { blob, file: new File([blob], pictureName, { type: "image/jpeg" }) };
      })
      .catch(() => {});
    return () => void (gone = true);
  }, [images.square, pictureName]);

  // Focus goes to the first target, and back to the button once it's closed.
  useEffect(() => {
    pane.current?.querySelector<HTMLElement>("[data-target]")?.focus({ preventScroll: true });
    return () => anchor.focus({ preventScroll: true });
  }, [anchor]);

  // Escape closes it; Tab goes round its own targets. A press anywhere else closes it, and goes no further (as the
  // sort menu's: it doesn't also press what's under it, an open card's backdrop included).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === "Tab" && pane.current) {
        const all = [...pane.current.querySelectorAll<HTMLElement>("[data-target]")];
        const i = all.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        all[(i + (e.shiftKey ? all.length - 1 : 1)) % all.length]?.focus();
      }
    };
    const press = (e: PointerEvent) => {
      if (e.target instanceof Node && pane.current?.contains(e.target)) return;
      e.stopPropagation();
      swallowNextClick();
      close();
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", press, true);
    };
    // `close` only reads a ref and onClose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      copyByHand(url);
    }
    setCopied(true);
    window.setTimeout(close, 1000);
  };
  const more = () => {
    navigator.share({ title: text, text, url }).catch(() => {}); // dismissed: fine
    close();
  };
  // Instagram and TikTok take a picture, not a link. On phones and tablets that can share files, the system's sheet gets
  // the picture, straight from the press (no waiting first, or Safari refuses), and the person picks Instagram (Story,
  // Post, Message) or TikTok there; dismissing it leaves this sheet open. Refused, or the picture not here yet, or on a
  // computer: it's saved instead, and the link copied, and the sheet says so (targets.ts pictureMode).
  const sharePicture = () => {
    const ready = picture.current;
    if (pictureMode(device) === "system-sheet" && ready) {
      navigator.share({ files: [ready.file] }).then(close, (e: unknown) => {
        if ((e as { name?: string })?.name !== "AbortError") void saveAndCopy(copyLink());
      });
      return;
    }
    void saveAndCopy(copyLink()); // the copy started in the press itself, as Safari wants
  };
  /** The link onto the clipboard; whether it got there (Safari refuses one that doesn't come straight from a press). */
  const copyLink = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      return copyByHand(url);
    }
  };
  /** Saves the picture, and says so, and that the link was copied only if it was (`copying`: copyLink, under way). */
  const saveAndCopy = async (copying: Promise<boolean>) => {
    try {
      const ready = picture.current;
      const blob: Blob = ready ? ready.blob : await fetch(images.square).then((r) => r.blob());
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = pictureName;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
    } catch {
      // No picture to save; the link is still copied.
    }
    setNote((await copying) ? "Picture saved · link copied" : "Picture saved");
    window.setTimeout(close, 1600);
  };

  const target = (k: TargetKey): ReactNode => {
    const label = k === "copy" && copied ? "Copied" : TARGET_LABEL[k];
    if (k === "messages" || k === "whatsapp" || k === "email" || k === "x" || k === "facebook") {
      const away = k === "x" || k === "facebook" || k === "whatsapp";
      return (
        <Target key={k} k={k} label={label} href={linkHref(k, text, url)} away={away} onClick={() => window.setTimeout(close, 0)} />
      );
    }
    return <Target key={k} k={k} label={label} onClick={k === "copy" ? copy : k === "more" ? more : sharePicture} />;
  };

  const glassStyle = {
    borderRadius: PANEL.radius,
    "--glass-fill": fillColor(look.fill),
    "--glass-fill-hover": fillColor(look.fill),
    "--hover-ms": `${look.hoverMs}ms`,
    "--glass-fallback": fallbackFilter(look),
    "--glass-fallback-hover": fallbackFilter(look),
  } as React.CSSProperties;

  const body = (
    <>
      <div className="flex items-center gap-3 px-2 pt-1 pb-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- a little cover, the picture for posting (fetched for it anyway) */}
        <img src={images.square} alt="" className="size-12 shrink-0 rounded-lg object-cover" />
        <div className="min-w-0">
          {subject.card ? (
            <p className="line-clamp-2 text-[15px] leading-[18px] text-white">{subject.card.words}</p>
          ) : (
            <p className="truncate text-[15px] leading-[18px] text-white">{subject.song.title}</p>
          )}
          <p aria-live="polite" className={`mt-0.5 truncate text-[13px] leading-4 ${note ? "text-white/90" : "text-white/60"}`}>
            {note ?? (subject.card ? `${subject.song.title} – ${subject.song.artist}` : subject.song.artist)}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-x-1 gap-y-3 border-t border-white/10 pt-4">
        {targets.send.map(target)}
        {targets.send.length < 4 && <span aria-hidden />}
        {targets.post.map(target)}
        {targets.more && (
          <>
            <span aria-hidden className="col-span-3" />
            {target("more")}
          </>
        )}
      </div>
      <GlassEdge look={look} />
    </>
  );

  if (phone)
    return (
      <>
        <motion.div
          aria-hidden
          data-share-sheet
          className="fixed inset-0 z-[1100] bg-black/40"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        />
        <motion.div
          ref={pane}
          data-share-sheet
          role="dialog"
          aria-modal="true"
          aria-label="Share"
          initial={{ y: "110%" }}
          animate={{ y: 0 }}
          exit={{ y: "110%", transition: { duration: 0.2, ease: "easeIn" } }}
          transition={{ duration: 0.26, ease: [0.22, 0.75, 0.25, 1] }}
          style={{ ...glassStyle, bottom: "max(8px, env(safe-area-inset-bottom))" }}
          className="glass-plain fixed inset-x-2 z-[1101] overflow-hidden p-4 font-sans text-white outline-none select-none"
        >
          {body}
        </motion.div>
      </>
    );
  return (
    <motion.div
      ref={pane}
      data-share-sheet
      role="dialog"
      aria-modal="true"
      aria-label="Share"
      initial={{ opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92, transition: { duration: 0.14 } }}
      transition={{ type: "spring", stiffness: 600, damping: 38, mass: 0.7 }}
      // Placed before the first paint (above), so never seen anywhere else.
      style={{ ...glassStyle, left: place?.left ?? 0, top: place?.top ?? 0, transformOrigin: place?.origin, width: PANEL.width }}
      className="glass-plain fixed z-[1100] overflow-hidden p-4 font-sans text-white outline-none select-none"
    >
      {body}
    </motion.div>
  );
}

/** One target: its glyph in a circle, its name under it; a link (`href`, a new tab when `away`) or a button. */
function Target({ k, label, href, away, onClick }: { k: TargetKey; label: string; href?: string; away?: boolean; onClick: () => void }) {
  const inner = (
    <>
      <span className="grid size-[52px] place-items-center rounded-full bg-white/10 ring-1 ring-white/15 ring-inset transition-colors group-hover:bg-white/[0.18] group-focus-visible:bg-white/[0.18]">
        <svg viewBox="0 0 256 256" className="size-6" fill="currentColor" aria-hidden>
          <path d={SHARE_ICONS[k]} />
        </svg>
      </span>
      <span aria-live={k === "copy" ? "polite" : undefined} className="text-[12px] leading-4 whitespace-nowrap text-white/70">
        {label}
      </span>
    </>
  );
  const cls = "group flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl py-1 outline-none";
  return href ? (
    <a data-target={k} href={href} target={away ? "_blank" : undefined} rel={away ? "noopener noreferrer" : undefined} onClick={onClick} className={cls}>
      {inner}
    </a>
  ) : (
    <button data-target={k} type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  );
}

/** The link copied without the clipboard API (an old or locked-down browser): a selected, hidden field. Whether it worked. */
function copyByHand(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;opacity:0;pointer-events:none";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

/** The click that follows a press which closed the sheet goes nowhere (as the sort menu's). */
function swallowNextClick() {
  const stop = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  window.addEventListener("pointerdown", () => window.removeEventListener("click", stop, true), { capture: true, once: true });
}
