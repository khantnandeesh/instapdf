import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isUsable, tools } from "@/tools/registry";
import { toolVariants, variantTool } from "@/tools/variants";
import { languageAlternates } from "./i18n";
import { jsonLdString } from "./jsonld";
import { llmsFullTxt, llmsTxt } from "./llms";
import { pageMetadata, toolMetadata } from "./metadata";
import { indexableRoutes } from "./routes";
import { absoluteUrl, canonicalHostRedirect, isIndexable, SITE_HOST } from "./site";

describe("seo foundations", () => {
  it("indexes only prod (SITE_INDEXABLE=1) on the canonical host", () => {
    const prod = { SITE_INDEXABLE: "1" };
    expect(isIndexable(SITE_HOST, prod)).toBe(true);
    expect(isIndexable("localhost:3000", prod)).toBe(true);
    expect(isIndexable(SITE_HOST, {})).toBe(false);
    expect(isIndexable("web-staging-qzq5fa2g7q-uc.a.run.app", prod)).toBe(false);
    expect(isIndexable("127.0.0.1.evil.example", prod)).toBe(false);
    expect(isIndexable(`${SITE_HOST}, evil.example`, prod)).toBe(false);
    expect(isIndexable(null, prod)).toBe(false);
  });
  it("moves the other spelling of our domain to the canonical host, on prod only", () => {
    const prod = { SITE_INDEXABLE: "1" };
    const twin = SITE_HOST.startsWith("www.") ? SITE_HOST.slice(4) : `www.${SITE_HOST}`;
    expect(canonicalHostRedirect(twin, prod)).toBe(SITE_HOST);
    expect(canonicalHostRedirect(`${twin.toUpperCase()}:443`, prod)).toBe(SITE_HOST);
    expect(canonicalHostRedirect(twin, {})).toBeNull();
    expect(canonicalHostRedirect(SITE_HOST, prod)).toBeNull();
    expect(canonicalHostRedirect("web-staging-qzq5fa2g7q-uc.a.run.app", prod)).toBeNull();
    expect(canonicalHostRedirect(`evil.${twin}`, prod)).toBeNull();
  });
  it("builds absolute URLs", () => {
    expect(absoluteUrl("/rotate-pdf")).toMatch(/^https:\/\/[^/]+\/rotate-pdf$/);
  });
  it("self-references in hreflang and adds x-default", () => {
    expect(languageAlternates("/rotate-pdf")).toEqual({ en: "/rotate-pdf", "x-default": "/rotate-pdf" });
  });
  it("sets canonical, robots and social tags", () => {
    const m = pageMetadata({ path: "/x", title: "X | BerryPDF", description: "d" });
    expect(m.alternates?.canonical).toBe("/x");
    expect(m.robots).toMatchObject({ index: true });
    expect(pageMetadata({ path: "/x", title: "X", description: "d", noindex: true }).robots).toMatchObject({ index: false });
  });
  it("lists the home page and usable tools, never planned ones", () => {
    const paths = indexableRoutes().map((r) => r.path);
    expect(paths).toContain("/");
    expect(paths).toContain("/rotate-pdf");
    expect(paths).toContain("/merge-pdf");
    expect(paths).toContain("/split-pdf");
    expect(paths).toContain("/split-pdf-by-bookmarks");
    expect(paths).toContain("/split-pdf-by-text");
    for (const p of ["/pdf-to-word", "/pdf-to-ppt", "/pdf-to-excel"]) expect(paths).toContain(p);
    // A planned tool is a coming-soon page: never listed.
    expect(paths).not.toContain("/workflows");
    expect(paths).not.toContain("/licenses");
    for (const p of ["/about", "/help", "/security", "/pdf-to-png", "/pdf-to-tiff"]) expect(paths).toContain(p);
    expect(new Set(paths).size).toBe(paths.length);
  });
  it("gives every indexable tool and variant page its own social card, and the card exists", () => {
    const pages = [...tools.filter((t) => isUsable(t) && !t.preview), ...toolVariants.map((v) => variantTool(v.slug))];
    for (const t of pages) {
      // No image named: the folder's own `opengraph-image` file is used (pageMetadata `ownCard`).
      expect((toolMetadata(t).openGraph as { images?: unknown }).images, t.slug).toBeUndefined();
      expect(existsSync(join(process.cwd(), "src", "app", t.slug, "opengraph-image.tsx")), `${t.slug}/opengraph-image.tsx`).toBe(true);
    }
    for (const t of tools.filter((x) => !isUsable(x))) expect((toolMetadata(t).openGraph as { images: { url: string }[] }).images[0].url, t.slug).toBe("/opengraph-image");
  });
  it("escapes JSON-LD so it cannot close its script tag", () => {
    const s = jsonLdString([{ name: "</script><script>alert(1)</script>&" }]);
    expect(s).not.toContain("<");
    expect(JSON.parse(s)["@graph"][0].name).toBe("</script><script>alert(1)</script>&");
  });
  it("lists every indexable page in llms.txt, and the full guide in llms-full.txt, never a planned tool as a link", () => {
    const short = llmsTxt();
    const full = llmsFullTxt();
    for (const r of indexableRoutes().filter((r) => r.path !== "/" && !["/privacy", "/terms", "/cookies"].includes(r.path))) expect(short, r.path).toContain(`(${absoluteUrl(r.path)})`);
    for (const t of tools.filter((x) => !isUsable(x))) expect(short, t.slug).not.toContain(absoluteUrl(`/${t.slug}`));
    for (const t of tools.filter((x) => isUsable(x) && !x.preview)) expect(full, t.slug).toContain(`URL: ${absoluteUrl(`/${t.slug}`)}`);
    expect(short).toMatch(/^# BerryPDF\n\n> /);
    expect(short).toContain("never uploaded");
  });
});
