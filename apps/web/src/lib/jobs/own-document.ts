"use client";
/**
 * A server tool's page must be its own document (F14 §3 "CSP"). The Content Security Policy that lets
 * it reach the upload storage is fixed when a document loads, and so is every other page's stricter
 * one. An in-site transition keeps the document, so it would carry the wrong policy across:
 *
 * - arriving that way, the upload would be blocked: the page loads itself again, once;
 * - leaving that way, a browser tool would run under this page's wider policy: every in-site link
 *   here is left to the browser (a full load), and Back or Forward loads the page it lands on.
 *
 * Links to a server tool are plain links already (`ToolLink`), and the "Leave this tool?" dialog
 * goes through `leaveTo`; the rest is the net under them, for every other way in or out.
 */
import { useEffect } from "react";

const trim = (pathname: string) => pathname.replace(/\/$/, "");
const pathOf = (url: string) => trim(new URL(url).pathname);

/** True when this document was loaded for another page than the one showing. */
export function arrivedInside(loadedUrl: string | undefined, currentUrl: string): boolean {
  return loadedUrl !== undefined && pathOf(loadedUrl) !== pathOf(currentUrl);
}

/** An in-site link to another page: the click is the browser's, not the router's. */
export function leavesPage(link: { origin: string; pathname: string; target: string; hasAttribute(name: string): boolean } | null, here: { origin: string; pathname: string }): boolean {
  return !!link && link.origin === here.origin && trim(link.pathname) !== trim(here.pathname) && !link.hasAttribute("download") && (link.target === "" || link.target === "_self");
}

const MARK = "ownDocument";
/** True in a document that a server tool's page was loaded in: it carries the wider policy until it is replaced. */
export const inOwnDocument = (): boolean => typeof document !== "undefined" && MARK in document.documentElement.dataset;

/**
 * Go to another page of the site from code (the "Leave this tool?" dialog). From a server tool's
 * document that is a full load, so the next page gets its own policy; anywhere else, the router's.
 */
export function leaveTo(router: { push(href: string): void }, href: string): void {
  if (inOwnDocument()) location.assign(href);
  else router.push(href);
}

export function useOwnDocument(): void {
  useEffect(() => {
    const loaded = performance.getEntriesByType("navigation")[0]?.name;
    const moved = () => arrivedInside(loaded, location.href);
    if (moved()) {
      location.reload();
      return;
    }
    document.documentElement.dataset[MARK] = "";
    // Capture, on the document: the router's own click handler never hears of it, so the browser follows the link.
    const onClick = (event: MouseEvent) => {
      if (leavesPage((event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null, location)) event.stopPropagation();
    };
    // Back or Forward to another page: the router has already begun its transition; the new address is
    // loaded whole instead. (A link within the page, the skip link for one, also fires this: nothing to do.)
    const onPop = () => {
      if (moved()) location.reload();
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop);
      // The net under all of the above: the page was taken down by an in-site transition some other
      // way (code that asked the router). Once the address has changed, load it whole.
      setTimeout(() => {
        if (moved()) location.reload();
      }, 0);
    };
  }, []);
}
