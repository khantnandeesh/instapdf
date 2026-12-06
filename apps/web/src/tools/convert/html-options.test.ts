import { describe, expect, it } from "vitest";
import { serverToolSpec } from "@/lib/server-tools/job-tools";
import { HTML_PAGE_DEFAULTS, HTML_PAGE_OPTIONS } from "./html-options";

describe("HTML to PDF's options (spec f14-html-to-pdf.md §2, AC-1846)", () => {
  it("lists the six options with the spec's names and values", () => {
    expect(Object.keys(HTML_PAGE_OPTIONS)).toEqual(["size", "orientation", "margin", "marginMm", "styles", "pages"]);
    expect(HTML_PAGE_OPTIONS.size).toEqual(["a4", "letter", "a3", "legal"]);
    expect(HTML_PAGE_OPTIONS.orientation).toEqual(["portrait", "landscape"]);
    expect(HTML_PAGE_OPTIONS.margin).toEqual(["small", "none", "large", "custom"]);
    expect(HTML_PAGE_OPTIONS.styles).toEqual(["print", "screen"]);
    expect(HTML_PAGE_OPTIONS.pages).toEqual(["paged", "long"]);
  });

  it("lists the custom margin as the 51 whole millimetres from 0 to 50, each written one way", () => {
    const mm = HTML_PAGE_OPTIONS.marginMm;
    expect(mm).toHaveLength(51);
    expect(mm[0]).toBe("0");
    expect(mm[50]).toBe("50");
    expect(new Set(mm).size).toBe(51);
    for (const value of mm) expect(value).toMatch(/^(0|[1-9]\d?)$/);
    for (const not of ["51", "05", "-1", "10.5", "", "10mm"]) expect(mm).not.toContain(not);
  });

  it("defaults: a4, portrait, small, 10 mm, print, paged, each a listed value", () => {
    expect(HTML_PAGE_DEFAULTS).toEqual({ size: "a4", orientation: "portrait", margin: "small", marginMm: "10", styles: "print", pages: "paged" });
    for (const [key, value] of Object.entries(HTML_PAGE_DEFAULTS)) expect(HTML_PAGE_OPTIONS[key as keyof typeof HTML_PAGE_OPTIONS], key).toContain(value);
  });

  it("is the list the job API checks: one list for the page's controls and the server", () => {
    expect(serverToolSpec("html-to-pdf")?.options).toBe(HTML_PAGE_OPTIONS);
    expect(serverToolSpec("word-to-pdf")?.options).toBeUndefined();
  });
});
