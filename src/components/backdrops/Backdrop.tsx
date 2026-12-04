"use client";

import { AnimatePresence, motion } from "motion/react";
import { lazy, useEffect, useState, type ComponentType } from "react";
import type { Song } from "./art";
import { defaults, PARAMS, shownIn, type Param, type Params } from "./params";
import type { Scene } from "./stage-model";
import { Fog, type V } from "./variants";
import { TUNING } from "../tuning";
import { tunedValuesText } from "../tuned-values";
import { COVER_PLACE_STORE, readCoverPlace, sceneLayout, type CoverPlace } from "../song-top";
import { readCoverSwap } from "./cover-swap-trial";

/**
 * A style offered only in Tune (tune-variants.tsx), loaded when picked while developing. The deployed site never shows
 * one, so it never downloads them (the condition is written out so the build drops the import altogether).
 */
const tuneOnly = (name: "Mosaic" | "Halftone" | "Blur" | "Zoom" | "Glass" | "PixelGlass" | "Echo"): ComponentType<V> =>
  process.env.NODE_ENV === "development" ? lazy(() => import("./tune-variants").then((m) => ({ default: m[name] }))) : () => null;
const [Mosaic, Halftone, Blur, Zoom, Glass, PixelGlass, Echo] = (["Mosaic", "Halftone", "Blur", "Zoom", "Glass", "PixelGlass", "Echo"] as const).map(tuneOnly);

export const VARIANTS = [
  { key: "mosaic", label: "Mosaic", C: Mosaic },
  { key: "halftone", label: "Halftone", C: Halftone },
  { key: "blur", label: "Blur", C: Blur },
  { key: "zoom", label: "Zoom", C: Zoom },
  { key: "glass", label: "Glass", C: Glass },
  { key: "pixelglass", label: "Pixel glass", C: PixelGlass },
  { key: "fog", label: "Fog", C: Fog },
  { key: "echo", label: "Echo", C: Echo },
] as const;
export type VariantKey = (typeof VARIANTS)[number]["key"];
export type AllParams = Record<VariantKey, Params>;

const STORE = "soundscape.backdrop";
const PARAM_STORE = "soundscape.backdrop.params";

const initialParams = () => Object.fromEntries(VARIANTS.map((v) => [v.key, defaults(PARAMS[v.key])])) as AllParams;

/** The song pages' background style in the deployed site (and the starting one while developing). */
export const SHIPPED_VARIANT: VariantKey = "fog";

/** The style in use: the shipped one; while developing, the one remembered (browser only). */
export function readVariant(): VariantKey {
  if (!TUNING) return SHIPPED_VARIANT;
  const saved = localStorage.getItem(STORE) as VariantKey | null;
  return saved && VARIANTS.some((x) => x.key === saved) ? saved : SHIPPED_VARIANT;
}

/** Every style's settings: the remembered ones over the defaults (browser only; unreadable ones: the defaults). */
export function readBackdropParams(): AllParams {
  const base = initialParams();
  try {
    const saved = JSON.parse(localStorage.getItem(PARAM_STORE) ?? "{}") as Partial<AllParams>;
    for (const v of VARIANTS) base[v.key] = { ...base[v.key], ...saved[v.key] };
  } catch {
    // Unreadable settings: keep the defaults.
  }
  return base;
}

/**
 * A song page's scene on the backdrop stage: SongView shows it, and the landing page asks for it ahead as a song opens.
 * `place`: where its cover sits (Tune → Song page → Cover, song-top.ts).
 */
export function songScene(slug: string, song: Song, variant: VariantKey, params: Params, place: CoverPlace, swap = false): Scene {
  return { mode: "song", key: `${slug}|${variant}`, song, variant, params, layout: sceneLayout(variant, place, swap) }; // cover swap trial: swap
}

/** Where the song pages' cover sits, as remembered in this browser (browser only; blocked storage: the default). */
function readSavedCoverPlace(): CoverPlace {
  try {
    return readCoverPlace(localStorage.getItem(COVER_PLACE_STORE));
  } catch {
    return readCoverPlace(null);
  }
}

/** The scene the song page will show, with the style, settings and cover placement it will read (browser only). */
export const savedSongScene = (slug: string, song: Song) => {
  const variant = readVariant();
  return songScene(slug, song, variant, readBackdropParams()[variant], readSavedCoverPlace(), readCoverSwap()); // cover swap trial: readCoverSwap
};

/** The backdrop style: the shipped one; while developing, the one chosen and remembered, with the number keys as shortcuts. */
export function useBackdropVariant(): [VariantKey, (v: VariantKey) => void] {
  const [v, setV] = useState<VariantKey>(SHIPPED_VARIANT);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
    setV(readVariant());
  }, []);
  const set = (next: VariantKey) => {
    setV(next);
    localStorage.setItem(STORE, next);
  };
  useEffect(() => {
    if (!TUNING) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey) return;
      const n = Number(e.key);
      if (n >= 1 && n <= VARIANTS.length) {
        setV(VARIANTS[n - 1].key);
        localStorage.setItem(STORE, VARIANTS[n - 1].key);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return [v, set];
}

/**
 * Persisted per-style settings from the Tune panel; saved values are merged over the defaults (new keys appear).
 * `ready` once they've been read (after mount), so a page shows its scene once, with them (not the defaults first).
 */
export function useBackdropParams() {
  const [all, setAll] = useState<AllParams>(initialParams);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from localStorage after mount
    setAll(readBackdropParams());
    setReady(true);
  }, []);
  const save = (next: AllParams) => {
    setAll(next);
    localStorage.setItem(PARAM_STORE, JSON.stringify(next));
  };
  const setParam = (variant: VariantKey, key: string, value: number) => save({ ...all, [variant]: { ...all[variant], [key]: value } });
  const reset = (variant: VariantKey) => save({ ...all, [variant]: defaults(PARAMS[variant]) });
  return { params: all, ready, setParam, reset };
}

type SwitcherProps = {
  value: VariantKey;
  onChange: (v: VariantKey) => void;
  params: Params;
  onParam: (key: string, value: number) => void;
  onReset: () => void;
  /** Tune groups before the style's own settings, right under the style picker (e.g. the app's typefaces). */
  lead?: TuneSection[];
  /** More Tune groups after the style's own (e.g. the glass). */
  extra?: TuneSection[];
  /** Where the Tune button sits (fixed-position classes). */
  className?: string;
  /** Where its panel opens and how tall it may be (classes), if not under the button. */
  panelClassName?: string;
};

/** The Tune button and its panel: the background style picker, then sliders for the selected style's settings. */
export function BackdropSwitcher({ value, onChange, params, onParam, onReset, lead = [], extra = [], className, panelClassName }: SwitcherProps) {
  const current = VARIANTS.find((x) => x.key === value)!;
  return (
    <TunePanel sections={[...lead, { title: current.label, specs: PARAMS[value], values: params, onParam, onReset }, ...extra]} className={className} panelClassName={panelClassName}>
      <p className="mb-3 font-medium text-white">Background</p>
      <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Background style">
        {VARIANTS.map((x, i) => (
          <button
            key={x.key}
            role="radio"
            aria-checked={value === x.key}
            title={`${x.label} (press ${i + 1})`}
            onClick={() => onChange(x.key)}
            className="relative rounded-full px-3 py-1.5 font-medium text-white/60 transition-colors hover:text-white aria-checked:text-black"
          >
            {value === x.key && <motion.span layoutId="backdrop-pill" className="absolute inset-0 rounded-full bg-white" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
            <span className="relative">{x.label}</span>
          </button>
        ))}
      </div>
    </TunePanel>
  );
}

/** A headed group in the Tune panel. A group with its own `onReset` shows a Reset; the first group otherwise shows the panel's (if any). */
export type TuneSection = { title: string; specs: Param[]; values: Params; onParam: (key: string, value: number) => void; onReset?: () => void };

/** Which of Tune's groups are open, by title: for this tab (sessionStorage, so not among the tuned values Copy all
 * tuned values hands on), on every page. */
const OPEN_STORE = "soundscape.tuneOpen";
function useOpenSections(): [string[], (title: string) => void] {
  const [open, setOpen] = useState<string[]>(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem(OPEN_STORE) ?? "[]");
      return Array.isArray(v) ? v.filter((t) => typeof t === "string") : [];
    } catch {
      return [];
    }
  });
  const toggle = (title: string) => {
    const next = open.includes(title) ? open.filter((t) => t !== title) : [...open, title];
    setOpen(next);
    try {
      sessionStorage.setItem(OPEN_STORE, JSON.stringify(next));
    } catch {
      // Blocked storage: open for now only.
    }
  };
  return [open, toggle];
}

/** A chevron, down (a closed group: open it) or up (an open one: close it). */
const Chevron = ({ up }: { up: boolean }) => (
  <svg viewBox="0 0 16 16" className={`size-3.5 transition-transform duration-150 ${up ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 6l4 4 4-4" />
  </svg>
);

/**
 * The Tune button, small and round (top left, just right of Next's dev-tools button, a 32 px circle 20 px into the
 * corner, its middle level with it; unless `className` places it elsewhere), and the panel it opens below it: the page's own picker first if it has one (`children`, e.g. the background styles), then headed groups of
 * settings (a slider, dropdown, radio buttons or switch each; see params.ts), a setting hidden while the switch it
 * depends on is off. Each group opens and closes by its heading and its chevron (the user's, 2026-12-03, as the panel
 * had got long), closed at first; its Reset shows while it's open.
 */
export function TunePanel({ sections, onReset, children, className = "top-[18px] left-[60px]", panelClassName = "max-h-[calc(100vh-8rem)]" }: { sections: TuneSection[]; onReset?: () => void; children?: React.ReactNode; className?: string; panelClassName?: string }) {
  const [tuning, setTuning] = useState(false);
  const [open, toggle] = useOpenSections();
  return (
    <div data-backdrop-ui className={`fixed z-30 flex flex-col items-start gap-2 text-[12px] ${className}`}>
      <button
        onClick={() => setTuning(!tuning)}
        aria-expanded={tuning}
        aria-controls="backdrop-tune"
        aria-label="Tune"
        title="Tune"
        className="grid size-9 place-items-center rounded-full bg-black/45 text-white/70 outline outline-1 outline-white/10 backdrop-blur-xl transition-colors hover:text-white aria-expanded:bg-white/15 aria-expanded:text-white"
      >
        <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
          <rect x="2" y="4.25" width="12" height="1.5" rx="0.75" />
          <rect x="2" y="10.25" width="12" height="1.5" rx="0.75" />
          <circle cx="10.5" cy="5" r="2.25" />
          <circle cx="5.5" cy="11" r="2.25" />
        </svg>
      </button>
      <AnimatePresence>
        {tuning && (
          <motion.div
            id="backdrop-tune"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.15 }}
            className={`${panelClassName} w-72 overflow-y-auto rounded-2xl bg-black/60 p-4 outline outline-1 outline-white/10 backdrop-blur-xl`}
          >
            <CopyTuned />
            {children && <div className="mb-5 border-b border-white/10 pb-4">{children}</div>}
            {sections.map((section, i) => {
              const shown = open.includes(section.title);
              const reset = section.onReset ?? (i === 0 ? onReset : undefined);
              return (
                <section key={section.title} className={i > 0 ? "mt-3 border-t border-white/10 pt-3" : ""}>
                  <div className={`flex items-center gap-3 ${shown ? "mb-3" : ""}`}>
                    <button onClick={() => toggle(section.title)} aria-expanded={shown} className="flex-1 py-0.5 text-left font-medium text-white">
                      {section.title}
                    </button>
                    {reset && shown && (
                      <button onClick={reset} className="text-white/45 hover:text-white">
                        Reset
                      </button>
                    )}
                    <button onClick={() => toggle(section.title)} tabIndex={-1} aria-hidden className="text-white/45 hover:text-white">
                      <Chevron up={shown} />
                    </button>
                  </div>
                  {shown && (
                    <div className="space-y-3">
                      {section.specs
                        .filter((spec: Param) => shownIn(spec, section.values))
                        .map((spec: Param) => (
                          <Slider key={spec.key} spec={spec} value={section.values[spec.key] ?? spec.value} onChange={(v) => section.onParam(spec.key, v)} />
                        ))}
                    </div>
                  )}
                </section>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Copy all tuned values: every setting saved in this browser, the landing page's and the song pages' alike, as JSON
 * (tuned-values.ts), to hand on (the user's, 2026-12-02). Says so once it's copied, or that it couldn't.
 */
function CopyTuned() {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    const entries: [string, string][] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key !== null) entries.push([key, localStorage.getItem(key) ?? ""]);
      }
    } catch {
      // The store is blocked: nothing saved to copy.
    }
    setState((await copyText(tunedValuesText(entries))) ? "copied" : "failed");
    window.setTimeout(() => setState("idle"), 1600);
  };
  return (
    <button onClick={copy} aria-live="polite" className="mb-5 w-full rounded-lg bg-white/10 py-1.5 text-white/80 transition-colors hover:bg-white/15 hover:text-white">
      {state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy" : "Copy all tuned values"}
    </button>
  );
}

/**
 * Puts `text` on the clipboard: the Clipboard API where the page is secure (localhost, https); over plain http (a
 * phone on the Wi-Fi, at this Mac's address) browsers withhold it, so the old way, a selected text box copied.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    if (window.isSecureContext && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused: try the old way.
  }
  const box = document.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  box.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.appendChild(box);
  box.select();
  box.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    // No clipboard at all.
  }
  box.remove();
  return ok;
}

function Slider({ spec, value, onChange }: { spec: Param; value: number; onChange: (v: number) => void }) {
  if (spec.color) {
    return (
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-white/60">{spec.label}</span>
        <input
          type="color"
          value={`#${Math.round(value).toString(16).padStart(6, "0")}`}
          onChange={(e) => onChange(parseInt(e.target.value.slice(1), 16))}
          className="h-6 w-9 shrink-0 cursor-pointer rounded-md bg-transparent"
        />
      </label>
    );
  }
  if (spec.options && spec.radio) {
    return (
      <fieldset>
        <legend className="mb-1.5 text-white/60">{spec.label}</legend>
        <div className="space-y-1.5">
          {spec.options.map((o, i) => (
            <label key={o} className="flex cursor-pointer items-center gap-2 text-white/85">
              <input type="radio" name={spec.key} checked={value === i} onChange={() => onChange(i)} className="size-3.5 accent-white" />
              {o}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (spec.options) {
    return (
      <label className="block">
        <span className="mb-1 block text-white/60">{spec.label}</span>
        <select
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-full rounded-lg bg-white/10 px-2 py-1.5 text-white outline outline-1 outline-white/10"
        >
          {spec.options.map((o, i) => (
            <option key={o} value={i} className="bg-[#1a1714]">
              {o}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (spec.min === 0 && spec.max === 1 && spec.step === 1) {
    return (
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-white/60">{spec.label}</span>
        <button
          role="switch"
          aria-checked={value === 1}
          onClick={() => onChange(value === 1 ? 0 : 1)}
          className="relative h-5 w-9 shrink-0 rounded-full bg-white/15 outline outline-1 outline-white/10 transition-colors aria-checked:bg-white"
        >
          <span className={`absolute top-0.5 left-0.5 size-4 rounded-full shadow transition-transform ${value === 1 ? "translate-x-4 bg-black" : "bg-white/80"}`} />
        </button>
      </label>
    );
  }
  const decimals = spec.step < 1 ? Math.max(0, -Math.floor(Math.log10(spec.step))) : 0;
  const shown = `${value.toFixed(decimals)}${spec.unit ? ` ${spec.unit}` : ""}`;
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-white/60">
        {spec.label}
        <span className="text-white/85 tabular-nums">{shown}</span>
      </span>
      <input
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-white"
      />
    </label>
  );
}
