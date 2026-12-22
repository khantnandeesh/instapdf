import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { BerrySprite } from "@/components/berry/Berry";
import { ToolIndexProvider } from "@/components/catalogue/ToolIndexProvider";
import { buildToolIndex } from "@/components/catalogue/toolIndex";
import { siteCopy } from "@/components/site/copy";
import { CloudPrepaintScript } from "@/components/site/CloudPrepaintScript";
import { EarlyIntakeScript } from "@/components/site/EarlyIntakeScript";
import { EnginePrefetch } from "@/components/site/EnginePrefetch";
import { InputModalityScript } from "@/components/site/InputModalityScript";
import { LazySiteExtras } from "@/components/site/LazySiteExtras";
import { RecentPrepaintScript } from "@/components/site/RecentPrepaintScript";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SkipLink } from "@/components/site/SkipLink";
import { ThemeScript } from "@/components/site/ThemeScript";
import { rootMetadata } from "@/lib/seo/metadata";
import { THEME_GROUND } from "@/lib/theme/theme";
import "./globals.css";

/**
 * Fredoka (BerryPDF's one family), self-hosted from @fontsource-variable/fredoka (SIL OFL 1.1, see
 * THIRD-PARTY-NOTICES.md) as one variable-weight face (300-700), split in two by
 * scripts/fonts/subset-fredoka.py so the first load carries only what our copy uses:
 * - core (~20 kB, preloaded): printable ASCII and our punctuation; the only font on the first-load path.
 * - rest (~13 kB, never preloaded): accented letters and the rest of latin, behind a unicode-range, so
 *   it is fetched only when a page shows one of them (an accented file name, say). It comes first in
 *   the stack (tokens.css): its range skips it for everything else, and the core face's metric-matched
 *   fallback never takes an accented letter it should draw.
 * No request leaves our origin. Falls back to the system stack, metric-adjusted so the swap does not shift.
 */
const fredoka = localFont({
  src: [{ path: "../fonts/fredoka-core.woff2", weight: "300 700", style: "normal" }],
  variable: "--font-fredoka",
  display: "swap",
  preload: true,
  adjustFontFallback: "Arial",
  fallback: ["system-ui", "sans-serif"],
});
const fredokaRest = localFont({
  src: [{ path: "../fonts/fredoka-rest.woff2", weight: "300 700", style: "normal" }],
  variable: "--font-fredoka-rest",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  // Keep in step with src/lib/perf/fonts.test.ts (it checks this range against the file).
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+00A1-00A8,U+00AA-00AC,U+00AE-00AF,U+00B1-00B6,U+00B8-00D6,U+00D8-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,U+0300-0301,U+0303-0304,U+0308,U+201A,U+201E,U+2044,U+20AC,U+2122",
    },
  ],
});

export const metadata: Metadata = {
  ...rootMetadata,
  title: { absolute: siteCopy.homeTitle },
  description: siteCopy.homeDescription,
};

/** The browser's own bar takes the default theme's ground; ThemeScript re-colours it for a light choice. */
export const viewport: Viewport = { themeColor: THEME_GROUND.dark };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // Dark is the default theme (spec U8); ThemeScript puts a stored light choice on data-theme before
    // first paint. The pre-paint scripts may also add data-recent and the like to <html> before hydration.
    <html lang="en" data-theme="dark" className={`${fredoka.variable} ${fredokaRest.variable}`} suppressHydrationWarning>
      <head>
        <ThemeScript />
        <RecentPrepaintScript />
        <CloudPrepaintScript />
        <InputModalityScript />
        <EarlyIntakeScript />
      </head>
      <body className="flex min-h-dvh flex-col antialiased">
        <BerrySprite />
        <SkipLink />
        <ToolIndexProvider index={buildToolIndex()}>
          <SiteHeader />
          <div className="flex-1 pb-(--space-8)" data-ip-page="">
            {children}
          </div>
          <SiteFooter />
        </ToolIndexProvider>
        <EnginePrefetch />
        <LazySiteExtras />
      </body>
    </html>
  );
}
