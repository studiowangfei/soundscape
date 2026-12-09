import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { missingCardScript } from "@/components/share/share";
import { loadEntries } from "@/content/load";

export default async function NotFound() {
  const slugs = (await loadEntries()).map((e) => e.slug);
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5 pt-10 pb-28">
      {/* A card's address whose card is gone (replaced, or a visitor's comment taken down) goes on to its song's page,
          before this page shows (components/share/share.ts missingCardTarget). */}
      <script dangerouslySetInnerHTML={{ __html: missingCardScript(slugs) }} />
      <div className="mb-10">
        <SiteHeader />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-5 pb-16 text-center">
        <p className="text-lg font-medium">We don&apos;t have that song</p>
        <p className="max-w-sm text-[15px] leading-relaxed text-white/55">The page you asked for isn&apos;t here. It may have moved, or the link has a typo.</p>
        <Link href="/" className="rounded-full bg-amber-300 px-5 py-2.5 text-sm font-medium text-black">
          See all songs
        </Link>
      </div>
    </main>
  );
}
