"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { siteCopy } from "./copy";
import { ToolLink } from "./ToolLink";

/** One header shortcut: where it goes, its look (`.mp-shortcut` and the category hue) and its content, drawn on the server. */
export type Shortcut = { slug: string; runtime: "client" | "server"; look: string; body: ReactNode };

/**
 * Up to 5 usable-tool links (3 below 1024 px, none below 768 px). Never a planned tool (AC-31).
 * This part only marks the current page; `SiteHeader` draws each link's icon disc and name (`ToolShortcutBody`),
 * so the icons never ship as JS.
 */
export function HeaderShortcuts({ links }: { links: Shortcut[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={siteCopy.shortcutsLabel} className="hidden md:block">
      <ul className="flex items-center max-lg:[&>:nth-child(n+4)]:hidden">
        {links.map((l) => (
          <li key={l.slug}>
            <ToolLink tool={l} aria-current={pathname === `/${l.slug}` ? "page" : undefined} className={l.look}>
              {l.body}
            </ToolLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
