import type { Metadata, Viewport } from "next";
import { Libre_Baskerville } from "next/font/google";
import { glassBoot } from "@/components/glass/settings";
import fs from "node:fs/promises";
import path from "node:path";
import { typefaceBoot } from "@/components/typeface";
import { CJK_FONT_CSS, CJK_FONT_DIR } from "@/content/cjk-font";
import { SoundtrackProvider } from "@/components/player/Soundtrack";
import { StageProvider } from "@/components/backdrops/Stage";
import { TitleFlightLayer } from "@/components/TitleFlight";
import "./globals.css";
import { legacyStorageBoot } from "@/components/legacy-storage";
import { SITE_DESCRIPTION } from "@/content/share-meta";
import { SITE_ORIGIN } from "@/content/site";

// The design's serif (song titles, card headlines, quotes), and the default in Tune → Text.
const libreBaskerville = Libre_Baskerville({
  variable: "--font-libre-baskerville",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

// metadataBase: link previews' addresses are absolute, on the live site (content/site.ts).
export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: "Soundscape",
  description: SITE_DESCRIPTION,
};

// Edge to edge on notched phones (the backdrop runs under the notch and home indicator; controls keep clear of them
// with env(safe-area-inset-*)), the browser's toolbars in the page's own dark, and dark form controls.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0d0b0a",
  colorScheme: "dark",
};

/** The Chinese typeface's @font-face rules, made with its files at build time (scripts/sync-cjk-font.mts); none until then. */
const cjkFontCss = () => fs.readFile(path.join(process.cwd(), "public", CJK_FONT_DIR, CJK_FONT_CSS), "utf8").catch(() => "");

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // While developing only: the other serifs Tune → Text offers, and the saved choice applied before the first paint (the
  // condition is written out so the deployed build leaves both out; it always shows Libre Baskerville).
  const developing = process.env.NODE_ENV === "development";
  const tuneFonts = developing ? (await import("./tune-fonts")).tuneFontVariables : "";
  const cjkFonts = await cjkFontCss();
  return (
    <html
      lang="en"
      className={`${libreBaskerville.variable} ${tuneFonts} h-full antialiased`}
      suppressHydrationWarning // the <head> script below may set --font-serif on <html> before React hydrates
    >
      <head>
        {/* While developing, the serif chosen in Tune, applied before the first paint (components/typeface.ts). */}
        <script dangerouslySetInnerHTML={{ __html: legacyStorageBoot() + (developing ? typefaceBoot() : "") + glassBoot() }} />
        {/* The Chinese typeface, served from this site (content/cjk-font.ts): inline, so no request holds up the page. */}
        {cjkFonts && <style dangerouslySetInnerHTML={{ __html: cjkFonts }} />}
      </head>
      <body className="min-h-full flex flex-col">
        {/* Above the pages, so the music plays on from page to page (components/player/Soundtrack.tsx), and the backdrop
            stays as one window behind them all (components/backdrops/Stage.tsx). */}
        <SoundtrackProvider>
          <StageProvider>
            {children}
            {/* A song's title flying from the landing wheel to its page, over both (components/TitleFlight.tsx). */}
            <TitleFlightLayer />
          </StageProvider>
        </SoundtrackProvider>
      </body>
    </html>
  );
}
