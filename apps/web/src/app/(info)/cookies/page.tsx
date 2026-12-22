/*
 * NEEDS OWNER / LEGAL REVIEW before the first production release.
 * Our own plain-language text. Placeholders (<Fill>): effective date, contact email.
 * Verified against the code on 2026-11-23 (backlog Q1): the app sets no cookies
 * (e2e AC-54) and uses exactly the three storage keys listed below (src/lib/recent-tools.ts,
 * src/lib/theme/theme.ts since 22 Dec 2026, src/components/tool-flow/ToolFlow.tsx), plus the service worker's caches of the site's own pages
 * and code (scripts/sw/, 28 Nov). Update this page if that changes.
 */
import type { Metadata } from "next";
import "./stack-table.css";
import { pageMetadata } from "@/lib/seo/metadata";
import { Code, Fill, LegalPage, Section, Summary, TextLink } from "@/components/legal/Legal";
import { legalFacts as f } from "@/components/legal/facts";

export const metadata: Metadata = pageMetadata({
  path: "/cookies",
  title: "Cookies | BerryPDF",
  description: "BerryPDF sets no cookies and runs no analytics or ads. It keeps only a short list of recently used tools and your theme choice in your browser, and you can clear them.",
});

const cell = "border-b border-border px-3 py-2 align-top text-start";

export default function CookiesPage() {
  return (
    <LegalPage title="Cookies and browser storage" intro={<p>BerryPDF doesn&apos;t use cookies. Here is the little we do keep in your browser, and how to remove it.</p>}>
      <Summary>
        <li>No cookies: not ours, and not from advertisers or analytics services.</li>
        <li>Three small browser-storage entries that make the site easier to use, and a copy of our own pages and code so they open faster. None of it leaves your device.</li>
        <li>Nothing here tracks you, so there is no consent banner.</li>
      </Summary>

      <Section id="cookies" title="Cookies">
        <p>
          Our pages don&apos;t set cookies and don&apos;t load anything from other websites that could set them. We use no analytics, advertising or social media
          services.
        </p>
      </Section>

      <Section id="storage" title="What we keep in your browser">
        <p>
          Web browsers let a site keep small notes on your device (&quot;local storage&quot; and &quot;session storage&quot;). Unlike cookies, they are not sent to
          our servers with each request. A site can also keep a copy of its own pages (&quot;cache storage&quot;). We use them for these conveniences:
        </p>
        {/* Stacks on phones (ip-stack-table) instead of scrolling sideways. */}
        <div>
          <table className="ip-stack-table w-full border-collapse text-sm">
            <caption className="sr-only">Browser storage used by BerryPDF</caption>
            <thead>
              <tr className="text-ink">
                <th scope="col" className={`${cell} font-bold`}>
                  Name
                </th>
                <th scope="col" className={`${cell} font-bold`}>
                  Type
                </th>
                <th scope="col" className={`${cell} font-bold`}>
                  What it holds and why
                </th>
                <th scope="col" className={`${cell} font-bold`}>
                  How long
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className={cell} data-label="Name">
                  <Code>{f.recentKey}</Code>
                </td>
                <td className={cell} data-label="Type">Local storage</td>
                <td className={cell} data-label="What it holds and why">
                  The names of up to {f.recentMax} tools you opened, newest first, so the home page and menu can list them under &quot;Recently used&quot;. No file
                  names or contents.
                </td>
                <td className={cell} data-label="How long">Until you clear it</td>
              </tr>
              <tr>
                <td className={cell} data-label="Name">
                  <Code>{f.themeKey}</Code>
                </td>
                <td className={cell} data-label="Type">Local storage</td>
                <td className={cell} data-label="What it holds and why">
                  The word &quot;light&quot;, once you turn on the light theme with the button in the top bar, so the site opens in it next time. Nothing is kept
                  while you use the dark theme.
                </td>
                <td className={cell} data-label="How long">Until you switch back to dark or clear it</td>
              </tr>
              <tr>
                <td className={cell} data-label="Name">
                  <Code>{f.thumbKey}</Code>
                </td>
                <td className={cell} data-label="Type">Session storage</td>
                <td className={cell} data-label="What it holds and why">The page-preview size you picked with the size slider in a tool, so it stays the same while you work.</td>
                <td className={cell} data-label="How long">Until you close the tab</td>
              </tr>
              <tr>
                <td className={cell} data-label="Name">
                  <Code>{f.pageCache}</Code>, <Code>{f.staticCache}</Code>
                </td>
                <td className={cell} data-label="Type">Cache storage</td>
                <td className={cell} data-label="What it holds and why">
                  A copy of our own pages and code that you loaded, so they open at once next time and a tool you used still works offline. Never your files.
                </td>
                <td className={cell} data-label="How long">Pages until our next update; code until it is replaced or you clear it</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          The files you open in a tool are held in your browser&apos;s memory only while the tool page is open. They are not written to any storage and are gone when you
          close or leave the page.
        </p>
      </Section>

      <Section id="clear" title="How to clear it">
        <p>
          To clear the list of recently used tools, use the <strong className="font-bold text-ink">Clear</strong> button next to &quot;Recently used&quot; on
          the <TextLink href="/">home page</TextLink> or in the All tools menu. To forget the theme, switch back to dark with the button in the top bar. To remove everything, clear this site&apos;s data in your browser&apos;s settings
          (often under Privacy, then Cookies and site data). Private or incognito windows discard it when you close them.
        </p>
      </Section>

      <Section id="more" title="More information">
        <p>
          The <TextLink href="/privacy">privacy policy</TextLink> covers everything else, including what our servers receive when you load a page. Questions:{" "}
          <Fill>contact email</Fill>.
        </p>
      </Section>
    </LegalPage>
  );
}
