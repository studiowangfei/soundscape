/**
 * The share sheet's targets (docs/plans/2026-12-04-share-design.md): what each one opens, and which ones a device gets.
 * Pure (the device comes in as values: ShareSheet's readDevice), so it's tested in Node.
 */
export type TargetKey = "copy" | "messages" | "whatsapp" | "email" | "x" | "facebook" | "instagram" | "tiktok" | "more";

/** The first row: sending a link to someone. */
export const SEND: TargetKey[] = ["copy", "messages", "whatsapp", "email"];
/** The second row: posting where followers see it. */
export const POST: TargetKey[] = ["x", "facebook", "instagram", "tiktok"];

export const TARGET_LABEL: Record<TargetKey, string> = {
  copy: "Copy link",
  messages: "Messages",
  whatsapp: "WhatsApp",
  email: "Email",
  x: "X",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  more: "More…",
};

/** What the sheet needs to know about the device it's on. */
export type Device = { ua: string; maxTouchPoints: number; coarse: boolean; canShare: boolean; canShareFiles: boolean };

/** Messages (an sms: link) opens something on Apple devices and Android only. */
export const hasMessages = (d: Device) => /iPhone|iPad|iPod|Macintosh|Android/.test(d.ua);

/** A phone or tablet: a finger is the main pointer, or it's iPadOS Safari, which says it's a Mac but has touch points. */
export const touchFirst = (d: Device) => d.coarse || (/Macintosh/.test(d.ua) && d.maxTouchPoints > 1);

/**
 * Instagram and TikTok take a picture, not a link. Phones and tablets that can share files hand it to the system's sheet,
 * where those apps are; computers (whose sheets have neither, even where they can share files) save it instead.
 */
export const pictureMode = (d: Device): "system-sheet" | "download" => (touchFirst(d) && d.canShareFiles ? "system-sheet" : "download");

/** The targets this device gets: Messages only where it opens something, More… only where there's a system share sheet. */
export function shownTargets(d: Device): { send: TargetKey[]; post: TargetKey[]; more: boolean } {
  return { send: SEND.filter((k) => k !== "messages" || hasMessages(d)), post: POST, more: d.canShare };
}

/** The link a target opens, the shared text and link already written in. */
export function linkHref(key: "messages" | "whatsapp" | "email" | "x" | "facebook", text: string, url: string): string {
  const e = encodeURIComponent;
  switch (key) {
    case "messages":
      return `sms:?&body=${e(`${text}\n${url}`)}`;
    case "whatsapp":
      return `https://wa.me/?text=${e(`${text}\n${url}`)}`;
    case "email":
      return `mailto:?subject=${e(text)}&body=${e(`${text}\n\n${url}`)}`;
    case "x":
      return `https://x.com/intent/post?text=${e(text)}&url=${e(url)}`;
    case "facebook":
      return `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`;
  }
}
