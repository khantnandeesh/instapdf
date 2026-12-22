import Link from "next/link";
import { shortcutTools } from "@/tools/registry";
import { ToolIcon } from "@/tools/tool-icons";
import { shortcutLook, ToolShortcutBody } from "../catalogue/ToolCard";
import { Wordmark } from "./BrandMark";
import { siteCopy } from "./copy";
import { HeaderShortcuts } from "./HeaderShortcuts";
import { ThemeSwitch } from "./ThemeSwitch";
import { ToolMenu } from "./ToolMenu";
import "./site-header.css";

/**
 * Site header on every page (spec F2 §3c, H-4): a full-width frosted bar, 72px from 768px (owner
 * 2026-11-24: edge to edge, not an inset pill). Logo (the berry mark + "BerryPDF" in Fredoka 600), the "All tools" pill chip
 * (cream with a sand outline), then up to 5 shortcuts, each its tool's icon disc and name (3 below 1024 px, none below 768 px).
 * Sticky, so the menu opens without scrolling back up (F2 AC-32/AC-38). The theme switch ends the bar (spec U8);
 * below 360 px the row's gutter and the logo's margin are 4 px tighter each, so the three fit a 320 px screen.
 * The logo's margins are ranges that do not overlap (4 px, 8 px from 360 px, 20 px from 640 px, 32 px from
 * 1024 px): `max-sm:` beside `max-[360px]:` left the order to the build, and the wider one won.
 * The row keeps spare room at 768 px (the gap between its parts is 4 px until 1024 px, the logo's margin 20 px,
 * a shortcut's end padding 12 px): a few px of wider text on another machine once put the switch 1 px past the gutter.
 * The logo link is not prefetched, like every other site link: in a production build a prefetched
 * "/" fetched the home page's JS on every tool page at idle, which counts against the phone budget.
 */
export function SiteHeader() {
  const links = shortcutTools(5).map((t) => ({
    slug: t.slug,
    runtime: t.runtime,
    look: shortcutLook(t.category),
    body: <ToolShortcutBody item={{ name: t.name, icon: <ToolIcon name={t.icon} /> }} />,
  }));
  return (
    <header className="ip-site-header mp-header sticky top-0 z-(--ip-z-header) h-(--ip-header-h) data-[menu-open]:z-(--ip-z-header-open)">
      <div className="mx-auto flex h-full max-w-[1280px] items-center gap-1 px-4 max-[360px]:px-3 md:px-6 lg:gap-2 lg:px-8">
        <Link href="/" prefetch={false} aria-label={siteCopy.logoLabel} className="me-1 inline-flex items-center rounded-sm min-[360px]:max-sm:me-2 sm:max-lg:me-5 lg:me-8">
          <Wordmark className="md:text-[23px]" size={36} />
        </Link>
        <ToolMenu />
        {links.length > 0 && <HeaderShortcuts links={links} />}
        <ThemeSwitch />
      </div>
    </header>
  );
}
