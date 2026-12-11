/**
 * The share sheet's targets (docs/plans/2026-12-04-share-design.md): what each one opens, and which ones a device gets.
 * Pure (the device comes in as values: ShareSheet's readDevice), so it's tested in Node.
 */
export type TargetKey = "copy" | "messages" | "whatsapp" | "x" | "threads" | "reddit" | "facebook" | "instagram" | "tiktok" | "more";

/** Sending a link to someone. */
export const SEND: TargetKey[] = ["copy", "messages", "whatsapp"];
/** Posting where followers see it. */
export const POST: TargetKey[] = ["x", "threads", "reddit", "facebook", "instagram", "tiktok"];

/**
 * The targets that copy the link and nothing else: Copy link, and Instagram and TikTok, which take no link from a website
 * (neither has an address that starts a post, and Instagram's posts can't hold a link), so it's copied for pasting there.
 */
export const COPIES_LINK: TargetKey[] = ["copy", "instagram", "tiktok"];

export const TARGET_LABEL: Record<TargetKey, string> = {
  copy: "Copy link",
  messages: "Messages",
  whatsapp: "WhatsApp",
  x: "X",
  threads: "Threads",
  reddit: "Reddit",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  more: "More…",
};

/** What the sheet needs to know about the device it's on. */
export type Device = { ua: string; canShare: boolean };

/** Messages (an sms: link) opens something on Apple devices and Android only. */
export const hasMessages = (d: Device) => /iPhone|iPad|iPod|Macintosh|Android/.test(d.ua);

/** The targets this device gets: Messages only where it opens something, More… only where there's a system share sheet. */
export function shownTargets(d: Device): { send: TargetKey[]; post: TargetKey[]; more: boolean } {
  return { send: SEND.filter((k) => k !== "messages" || hasMessages(d)), post: POST, more: d.canShare };
}

/** The sheet's targets in its two rows of five, in reading order: sending, then posting, then More… last. */
export function gridCells(t: { send: TargetKey[]; post: TargetKey[]; more: boolean }): TargetKey[] {
  return [...t.send, ...t.post, ...(t.more ? (["more"] as const) : [])];
}

/** The link a target opens, the shared text and link already written in. */
export function linkHref(key: "messages" | "whatsapp" | "x" | "threads" | "reddit" | "facebook", text: string, url: string): string {
  const e = encodeURIComponent;
  switch (key) {
    case "messages":
      return `sms:?&body=${e(`${text}\n${url}`)}`;
    case "whatsapp":
      return `https://wa.me/?text=${e(`${text}\n${url}`)}`;
    case "x":
      return `https://x.com/intent/post?text=${e(text)}&url=${e(url)}`;
    case "facebook":
      return `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`;
    case "threads":
      return `https://www.threads.com/intent/post?text=${e(text)}&url=${e(url)}`;
    case "reddit":
      return `https://www.reddit.com/submit?url=${e(url)}&title=${e(text)}`;
  }
}
