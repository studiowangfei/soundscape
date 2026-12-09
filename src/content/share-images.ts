// The pictures a share needs, made from each cover when the covers are (scripts/sync-covers.mts, at build and dev start;
// docs/plans/2026-12-04-share-design.md): the link preview, 1200 × 630, the whole cover in the middle of a blurred,
// darkened copy of itself filling the frame (X and Facebook show previews as a wide strip, so a plain square cover would
// lose its top and bottom), kept under 300 KB, as WhatsApp drops bigger ones; and the picture for posting to Instagram
// or TikTok, the plain cover at most 1080 px a side. JPEG, as not every platform takes WebP. Their names carry a
// fingerprint of the cover (and of this recipe), so a replaced cover gets a new address.
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { CONTENT_DIR } from "./load";

/** Where they're served from: public/share. */
export const SHARE_DIR = "share";
/** Changes every name when the recipe below changes (platforms keep a preview by its address). */
export const SHARE_IMAGE_VERSION = 1;
export const SHARE_WIDE = { width: 1200, height: 630, margin: 60, blur: 40, brightness: 0.55, qualities: [82, 72, 62, 52], maxBytes: 307200 };
export const SHARE_SQUARE = { size: 1080, quality: 88 };

/** A song's two pictures, as site paths ("/share/<slug>-wide.<hash>.jpg"). */
export type ShareImages = { wide: string; square: string };
export type BuiltImage = { file: string; width: number; height: number; bytes: number };

/** The two file names for a cover's bytes. */
export function shareImageNames(slug: string, cover: Buffer): { wide: string; square: string } {
  const hash = createHash("sha256").update(`v${SHARE_IMAGE_VERSION}:`).update(cover).digest("hex").slice(0, 12);
  return { wide: `${slug}-wide.${hash}.jpg`, square: `${slug}-square.${hash}.jpg` };
}

/** A song's pictures' addresses, from its cover (content/covers/<coverFile>), as the build names them. */
export async function shareImagesFor(slug: string, coverFile: string, dir: string = CONTENT_DIR): Promise<ShareImages> {
  const names = shareImageNames(slug, await fs.readFile(path.join(dir, "covers", coverFile)));
  return { wide: `/${SHARE_DIR}/${names.wide}`, square: `/${SHARE_DIR}/${names.square}` };
}

/** Makes both pictures for one cover in `outDir`. Throws if the preview can't be brought under its size limit. */
export async function buildShareImages(original: string, outDir: string, slug: string): Promise<{ wide: BuiltImage; square: BuiltImage }> {
  const input = await fs.readFile(original);
  const names = shareImageNames(slug, input);
  const { width: W, height: H, margin, blur, brightness, qualities, maxBytes } = SHARE_WIDE;
  const backdrop = await sharp(input).resize(W, H, { fit: "cover" }).blur(blur).modulate({ brightness }).toBuffer();
  // As tall as the frame less its margins (a landscape cover wider, never past the side margins).
  const front = await sharp(input).resize(W - 2 * margin, H - 2 * margin, { fit: "inside" }).toBuffer({ resolveWithObject: true });
  const framed = await sharp(backdrop)
    .composite([{ input: front.data, left: Math.round((W - front.info.width) / 2), top: Math.round((H - front.info.height) / 2) }])
    .toBuffer();
  let wide: Buffer | null = null;
  for (const quality of qualities) {
    const jpeg = await sharp(framed).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (jpeg.length <= maxBytes) {
      wide = jpeg;
      break;
    }
  }
  if (!wide) throw new Error(`${slug}: the share preview stays over ${maxBytes} bytes even at quality ${qualities.at(-1)}`);
  await fs.writeFile(path.join(outDir, names.wide), wide);
  const square = await sharp(input)
    .resize(SHARE_SQUARE.size, SHARE_SQUARE.size, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: SHARE_SQUARE.quality, mozjpeg: true })
    .toFile(path.join(outDir, names.square));
  return {
    wide: { file: names.wide, width: W, height: H, bytes: wide.length },
    square: { file: names.square, width: square.width, height: square.height, bytes: square.size },
  };
}
