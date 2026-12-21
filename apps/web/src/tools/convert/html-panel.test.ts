/** HTML to PDF's panel part (spec f14-html-to-pdf.md §4.1, §4.2; AC-1886, AC-1887, AC-1900): what is sent, what holds Convert back, and what a remembered set becomes. */
import { describe, expect, it } from "vitest";
import { HTML_ADDRESS_OPTIONS, HTML_PAGE_OPTIONS } from "@/lib/jobs/html-options";
import { changed, inUnit, jobOptions, problem, tidy } from "./html-panel";

const NOON = new Date(2026, 11, 7, 12);
const listed = (sent: Record<string, string>) => Object.entries(sent).every(([key, value]) => key === "day" || (HTML_PAGE_OPTIONS[key as keyof typeof HTML_PAGE_OPTIONS] as readonly string[]).includes(value));

describe("jobOptions: the job's `options` as the page sends them", () => {
  it("with nothing chosen: the six every source has, at their defaults, and no length", () => {
    expect(jobOptions({}, false, NOON)).toEqual({ size: "a4", orientation: "portrait", margin: "small", styles: "print", pages: "paged", width: "auto" });
  });

  it("a web address adds its own three, and `day` only with the address and date line on", () => {
    expect(jobOptions({}, true, NOON)).toEqual({ size: "a4", orientation: "portrait", margin: "small", styles: "print", pages: "paged", width: "auto", lang: "en-US", notices: "skip", stamp: "off" });
    expect(jobOptions({ lang: "pt-BR", notices: "show", stamp: "on" }, true, NOON)).toMatchObject({ lang: "pt-BR", notices: "show", stamp: "on", day: "2026-12-07" });
  });

  it("the four address-only names are never sent for a file or pasted code, whatever is remembered", () => {
    const sent = jobOptions({ lang: "de", notices: "show", stamp: "on" }, false, NOON);
    for (const name of HTML_ADDRESS_OPTIONS) expect(sent, name).not.toHaveProperty(name);
  });

  it("`day` is the browser's own calendar day, not UTC's", () => {
    // Late evening and early morning local time: the local date, whatever the day is in UTC.
    expect(jobOptions({ stamp: "on" }, true, new Date(2026, 0, 1, 0, 5)).day).toBe("2026-01-01");
    expect(jobOptions({ stamp: "on" }, true, new Date(2026, 11, 31, 23, 55)).day).toBe("2026-12-31");
  });

  it.each([
    ["2.5", "2.5"],
    ["2,5", "2.5"],
    ["2.50", "2.5"],
    ["05", "5"],
    ["0", "0"],
  ])("a custom margin typed as %j is sent as %j, in millimetres, and only its unit's length goes", (typed, sent) => {
    const out = jobOptions({ margin: "custom", marginMm: typed, marginIn: "1" }, false, NOON);
    expect(out).toMatchObject({ margin: "custom", marginUnit: "mm", marginMm: sent });
    expect(out).not.toHaveProperty("marginIn");
  });

  it("a custom margin in inches is sent as `marginIn` with `marginUnit: in`", () => {
    const out = jobOptions({ margin: "custom", marginUnit: "in", marginIn: "0,25", marginMm: "7" }, false, NOON);
    expect(out).toMatchObject({ marginUnit: "in", marginIn: "0.25" });
    expect(out).not.toHaveProperty("marginMm");
  });

  it("no length is sent beside a margin or a width that is not Custom", () => {
    const out = jobOptions({ margin: "large", marginMm: "7", width: "768", widthPx: "1440" }, false, NOON);
    for (const name of ["marginUnit", "marginMm", "marginIn", "widthPx"]) expect(out, name).not.toHaveProperty(name);
    expect(out.width).toBe("768");
  });

  it("a custom screen width is sent with its pixels", () => {
    expect(jobOptions({ width: "custom", widthPx: "1440" }, false, NOON)).toMatchObject({ width: "custom", widthPx: "1440" });
    expect(jobOptions({ width: "custom" }, false, NOON).widthPx).toBe("1280");
  });

  it("a remembered set from before this change is still valid and sends what it sent", () => {
    const before = { size: "letter", orientation: "landscape", margin: "custom", marginMm: "12", styles: "screen", pages: "long" };
    expect(tidy(before)).toEqual({});
    expect(problem(before)).toBeUndefined();
    expect(jobOptions(before, false, NOON)).toEqual({ ...before, marginUnit: "mm", width: "auto" });
  });

  it("everything it can send is on the job API's list, so no job is refused for an option", () => {
    const sets: Record<string, string>[] = [{}, { margin: "custom", marginMm: "2,5" }, { margin: "custom", marginUnit: "in", marginIn: "1.25" }, { width: "custom", widthPx: "390" }, { size: "a2", orientation: "auto", lang: "si", stamp: "on" }, { size: "nope", margin: "custom", marginMm: "99", width: "custom", widthPx: "1", lang: "xx" }];
    for (const set of sets) for (const address of [true, false]) expect(listed(jobOptions(set, address, NOON)), JSON.stringify(set)).toBe(true);
  });
});

describe("problem: why Convert waits", () => {
  it("nothing when no length of the visitor's own is asked for, whatever text is remembered", () => {
    expect(problem({})).toBeUndefined();
    expect(problem({ margin: "small", marginMm: "99", width: "auto", widthPx: "1" })).toBeUndefined();
  });

  it.each(["2.55", "", ".", ",", "51"])("a custom margin of %j mm holds Convert back in the unit's words", (marginMm) => {
    expect(problem({ margin: "custom", marginMm })).toBe("Margin from 0 to 50 mm");
  });

  it("inches have their own words", () => {
    expect(problem({ margin: "custom", marginUnit: "in", marginIn: "2.5" })).toBe("Margin from 0 to 2 in");
    expect(problem({ margin: "custom", marginUnit: "in", marginIn: "0.25" })).toBeUndefined();
  });

  it("a custom screen width outside 320 to 3840 holds Convert back with its words", () => {
    for (const widthPx of ["319", "3841", "", "12"]) expect(problem({ width: "custom", widthPx }), widthPx).toBe("Screen width from 320 to 3840 px");
    expect(problem({ width: "custom", widthPx: "320" })).toBeUndefined();
    expect(problem({ width: "custom", widthPx: "3840" })).toBeUndefined();
  });
});

describe("inUnit: switching the margin's unit keeps the margin", () => {
  it("25 mm is 0.98 in, and 1 in is 25.4 mm", () => {
    expect(inUnit({ marginMm: "25" }, "in")).toEqual({ marginUnit: "in", marginIn: "0.98" });
    expect(inUnit({ marginUnit: "in", marginIn: "1" }, "mm")).toEqual({ marginUnit: "mm", marginMm: "25.4" });
  });

  it("reads a comma, and writes the canonical form", () => {
    expect(inUnit({ marginMm: "12,7" }, "in")).toEqual({ marginUnit: "in", marginIn: "0.5" });
  });

  it("a length that is not valid is left as it is for the visitor to mend, and the same unit changes nothing", () => {
    expect(inUnit({ marginMm: "99" }, "in")).toEqual({ marginUnit: "in" });
    expect(inUnit({ marginMm: "25" }, "mm")).toEqual({ marginUnit: "mm" });
  });
});

describe("tidy: what was remembered, as the part arrives", () => {
  it("shows a length in the canonical form after a reload", () => {
    expect(tidy({ margin: "custom", marginMm: "2,5", marginIn: "0.250", widthPx: "1440" })).toEqual({ marginMm: "2.5", marginIn: "0.25" });
  });

  it("puts a value no list has, and a length that is none, back to the default; keeps every good one", () => {
    expect(tidy({ styles: "nope", pages: "long", lang: "xx", notices: "skip", stamp: "on", marginMm: "99", widthPx: "", width: "768" })).toEqual({ styles: "print", lang: "en-US", marginMm: "10", widthPx: "1280" });
  });
});

describe("changed: the chip on the Options button", () => {
  it("counts the fields that are not at their default, the address's own only for an address", () => {
    expect(changed({}, true)).toBe(0);
    expect(changed({ size: "a2", width: "390" }, false)).toBe(2);
    expect(changed({ size: "a2", lang: "de", notices: "show", stamp: "on" }, false)).toBe(1);
    expect(changed({ size: "a2", lang: "de", notices: "show", stamp: "on" }, true)).toBe(4);
  });
});
