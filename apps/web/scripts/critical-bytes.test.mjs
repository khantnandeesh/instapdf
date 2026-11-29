import { describe, expect, it } from "vitest";
import { criticalFiles } from "./critical-bytes.mjs";

describe("critical path files", () => {
  it("takes blocking stylesheets and preloaded fonts, nothing else", () => {
    const html = [
      '<link rel="stylesheet" href="/_next/static/css/a.css" data-precedence="next"/>',
      '<link rel="stylesheet" href="/_next/static/css/print.css" media="print"/>',
      '<link rel="preload" href="/_next/static/media/f.woff2" as="font" type="font/woff2" crossorigin=""/>',
      '<link rel="preload" as="script" href="/_next/static/chunks/x.js"/>',
      '<link rel="stylesheet" href="https://example.com/other.css"/>',
      '<link rel="stylesheet" href="/_next/static/css/a.css"/>',
    ].join("");
    expect(criticalFiles(html)).toEqual({ css: ["/_next/static/css/a.css"], fonts: ["/_next/static/media/f.woff2"] });
  });
});
