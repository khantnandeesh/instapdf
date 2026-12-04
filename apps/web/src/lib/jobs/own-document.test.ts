import { describe, expect, it } from "vitest";
import { arrivedInside, leavesPage } from "./own-document";

describe("a server tool's page is its own document (F14 AC-1808)", () => {
  it("knows a document that was loaded for another page", () => {
    expect(arrivedInside("https://berrypdf.example/", "https://berrypdf.example/word-to-pdf")).toBe(true);
    expect(arrivedInside("https://berrypdf.example/merge-pdf", "https://berrypdf.example/word-to-pdf")).toBe(true);
  });

  it("is at home in a document loaded for this page, whatever the query, hash or closing slash", () => {
    expect(arrivedInside("https://berrypdf.example/word-to-pdf", "https://berrypdf.example/word-to-pdf")).toBe(false);
    expect(arrivedInside("https://berrypdf.example/word-to-pdf/?ref=1", "https://berrypdf.example/word-to-pdf#guide")).toBe(false);
    // A browser that reports no navigation entry: nothing to compare, so no reload loop.
    expect(arrivedInside(undefined, "https://berrypdf.example/word-to-pdf")).toBe(false);
  });

  const here = { origin: "https://berrypdf.example", pathname: "/word-to-pdf" };
  const link = (href: string, attrs: Record<string, string> = {}) => {
    const url = new URL(href, "https://berrypdf.example/word-to-pdf");
    return { origin: url.origin, pathname: url.pathname, target: attrs.target ?? "", hasAttribute: (name: string) => name in attrs };
  };

  it("leaves an in-site link to another page to the browser", () => {
    expect(leavesPage(link("/"), here)).toBe(true);
    expect(leavesPage(link("/merge-pdf"), here)).toBe(true);
    expect(leavesPage(link("/privacy#files"), here)).toBe(true);
  });

  it("does not touch a link within the page, to another site, to a new tab, a download, or no link at all", () => {
    expect(leavesPage(link("#guide-about"), here)).toBe(false);
    expect(leavesPage(link("/word-to-pdf/"), here)).toBe(false);
    expect(leavesPage(link("https://example.com/"), here)).toBe(false);
    expect(leavesPage(link("/licenses", { target: "_blank" }), here)).toBe(false);
    expect(leavesPage(link("/api/jobs/j1/result", { download: "letter.pdf" }), here)).toBe(false);
    expect(leavesPage(null, here)).toBe(false);
  });
});
