import { describe, expect, it } from "vitest";
import { serverToolSpec } from "@/lib/server-tools/job-tools";
import { HTML_ADDRESS_OPTIONS, HTML_DAY_OPTION, HTML_LANGUAGES, HTML_PAGE_DEFAULTS, HTML_PAGE_OPTIONS } from "./html-options";
import { HTML_ROW_OPTIONS } from "./html-row-options";

describe("HTML to PDF's options (spec f14-html-to-pdf.md §2, §4.1; AC-1846, AC-1886)", () => {
  it("lists the options with the spec's names and values, the default first", () => {
    expect(Object.keys(HTML_PAGE_OPTIONS)).toEqual(["size", "orientation", "margin", "marginUnit", "marginMm", "marginIn", "styles", "pages", "width", "widthPx", "lang", "notices", "stamp"]);
    expect(HTML_PAGE_OPTIONS.size).toEqual(["a4", "letter", "a3", "a2", "legal"]);
    expect(HTML_PAGE_OPTIONS.orientation).toEqual(["portrait", "landscape", "auto"]);
    expect(HTML_PAGE_OPTIONS.margin).toEqual(["small", "none", "large", "custom"]);
    expect(HTML_PAGE_OPTIONS.marginUnit).toEqual(["mm", "in"]);
    expect(HTML_PAGE_OPTIONS.styles).toEqual(["print", "screen"]);
    expect(HTML_PAGE_OPTIONS.pages).toEqual(["paged", "long"]);
    expect(HTML_PAGE_OPTIONS.width).toEqual(["auto", "390", "768", "1280", "1920", "custom"]);
    expect(HTML_PAGE_OPTIONS.notices).toEqual(["skip", "show"]);
    expect(HTML_PAGE_OPTIONS.stamp).toEqual(["off", "on"]);
    expect(HTML_PAGE_OPTIONS.lang).toBe(HTML_LANGUAGES);
  });

  it("the row's three fields are the first three, from the list the page's first load holds", () => {
    for (const key of ["size", "orientation", "margin"] as const) expect(HTML_PAGE_OPTIONS[key]).toBe(HTML_ROW_OPTIONS[key]);
  });

  it("lists the custom margin in millimetres with one decimal (501) and in inches with two (201), and yesterday's whole millimetres are among them", () => {
    const mm: readonly string[] = HTML_PAGE_OPTIONS.marginMm;
    expect(mm).toHaveLength(501);
    expect(HTML_PAGE_OPTIONS.marginIn).toHaveLength(201);
    for (let whole = 0; whole <= 50; whole++) expect(mm).toContain(String(whole));
    for (const listed of ["2.5", "0.1", "49.9"]) expect(mm).toContain(listed);
    for (const not of ["51", "05", "-1", "2.55", "2,5", "2.50", "", "10mm", "50.1"]) expect(mm).not.toContain(not);
    for (const listed of ["0.25", "0.39", "2", "1.5"]) expect(HTML_PAGE_OPTIONS.marginIn).toContain(listed);
    for (const not of ["2.01", "0.255", "0,25", ".25"]) expect(HTML_PAGE_OPTIONS.marginIn).not.toContain(not);
  });

  it("lists the screen width's own pixels as the whole numbers from 320 to 3840", () => {
    const px: readonly string[] = HTML_PAGE_OPTIONS.widthPx;
    expect([px.length, px[0], px[px.length - 1]]).toEqual([3521, "320", "3840"]);
    for (const not of ["319", "3841", "1440.5", "0320"]) expect(px).not.toContain(not);
  });

  it("lists 62 languages by tag, English (United States) first and each once", () => {
    expect(HTML_LANGUAGES).toHaveLength(62);
    expect(new Set(HTML_LANGUAGES).size).toBe(62);
    expect(HTML_LANGUAGES[0]).toBe("en-US");
    const spec =
      "ar am bg bn ca cs da de el en-AU en-GB en-US es es-419 et fa fi fil fr gu he hi hr hu id it ja kn ko lt lv ml mr ms nl nb pl pt-BR pt-PT ro ru sk sl sr sv sw ta te th tr uk vi zh-CN zh-TW en-IN en-CA fr-CA de-CH ur pa ne si";
    expect([...HTML_LANGUAGES].sort()).toEqual(spec.split(" ").sort());
    for (const tag of HTML_LANGUAGES) expect(tag).toMatch(/^[a-z]{2,3}(-([A-Z]{2}|\d{3}))?$/);
  });

  it("defaults: what the page printed before this change, plus the new names' own", () => {
    expect(HTML_PAGE_DEFAULTS).toEqual({ size: "a4", orientation: "portrait", margin: "small", marginUnit: "mm", marginMm: "10", marginIn: "0.39", styles: "print", pages: "paged", width: "auto", widthPx: "1280", lang: "en-US", notices: "skip", stamp: "off" });
    for (const [key, value] of Object.entries(HTML_PAGE_DEFAULTS)) expect(HTML_PAGE_OPTIONS[key as keyof typeof HTML_PAGE_OPTIONS], key).toContain(value);
  });

  it("names the four that only a web address has, `day` among them with its own rule", () => {
    expect(HTML_ADDRESS_OPTIONS).toEqual(["lang", "notices", "stamp", "day"]);
    expect(HTML_DAY_OPTION).toEqual({ name: "day", with: ["stamp", "on"] });
    expect(Object.keys(HTML_PAGE_OPTIONS)).not.toContain("day");
  });

  it("is the list the job API checks: one list for the page's controls and the server", () => {
    const spec = serverToolSpec("html-to-pdf");
    expect(spec?.options).toBe(HTML_PAGE_OPTIONS);
    expect(spec?.addressOptions).toBe(HTML_ADDRESS_OPTIONS);
    expect(spec?.day).toBe(HTML_DAY_OPTION);
    expect(serverToolSpec("word-to-pdf")?.options).toBeUndefined();
  });
});
