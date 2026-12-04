import { CjkMedium } from "./CjkMedium";
import { titleTokens } from "./title-flight";
import { cjkRuns } from "./typeface";

/**
 * A song title as the pages set it (the song page's h1, the landing wheel's rows): each of its pieces (a word, or a
 * Chinese or Japanese character: title-flight.ts titleTokens) in a span of its own (data-word), the spaces between them
 * as they are; `cjkMedium`: Chinese characters at 500, as CjkMedium sets them. The title flying between the pages
 * (TitleFlight.tsx) draws each piece by itself, so the pages draw them so too, and it measures them by these spans: in
 * Safari a run of text drawn whole sets each word up to a pixel off where it's drawn by itself, and a DOM Range
 * round its words measures them up to 1.5px off where they are, so the copy landed a hair off and the title's spacing
 * jumped as it was handed over (the user saw it, 2026-12-03).
 */
export function TitleWords({ text, cjkMedium = false }: { text: string; cjkMedium?: boolean }) {
  const out: React.ReactNode[] = [];
  let at = 0;
  titleTokens(text).forEach((t, i) => {
    if (t.start > at) out.push(text.slice(at, t.start));
    out.push(
      <span key={i} data-word="">
        {cjkMedium ? <CjkMedium text={t.text} /> : t.text}
      </span>,
    );
    at = t.end;
  });
  if (at < text.length) out.push(text.slice(at));
  return <>{out}</>;
}

/** TitleWords' markup, built into `el` (a row set by hand, not by React: TitleFlight's flyBackToWheel). */
export function appendTitleWords(el: HTMLElement, text: string, cjkMedium = false) {
  let at = 0;
  for (const t of titleTokens(text)) {
    if (t.start > at) el.append(text.slice(at, t.start));
    const word = document.createElement("span");
    word.dataset.word = "";
    for (const r of cjkMedium ? cjkRuns(t.text) : [{ text: t.text, cjk: false }]) {
      if (!r.cjk) word.append(r.text);
      else word.append(Object.assign(document.createElement("span"), { className: "font-medium", textContent: r.text }));
    }
    el.append(word);
    at = t.end;
  }
  if (at < text.length) el.append(text.slice(at));
}
