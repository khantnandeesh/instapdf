import { describe, expect, it } from "vitest";
import { isUsable, tools } from "./registry";
import { seoContent, toolPageTitle, toolSeo } from "./seo";
import { toolVariants } from "./variants";

/** Every page with its own search entry: the tools and their variant pages. */
const pages = [...tools.map((t) => ({ slug: t.slug, runtime: t.runtime })), ...toolVariants.map((v) => ({ slug: v.slug, runtime: tools.find((t) => t.slug === v.of)!.runtime }))];
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** The automated half of the per-tool SEO checklist (docs/process/workflow.md). */
describe("tool SEO metadata", () => {
  it("covers every tool and variant page, and nothing else", () => {
    expect(Object.keys(toolSeo).sort()).toEqual(pages.map((t) => t.slug).sort());
  });
  it("keeps titles within 60 characters with the brand, and unique", () => {
    for (const t of pages) expect(toolPageTitle(t.slug).length, t.slug).toBeLessThanOrEqual(60);
    expect(new Set(pages.map((t) => toolSeo[t.slug].title)).size).toBe(pages.length);
  });
  it("keeps descriptions between 110 and 160 characters, and unique", () => {
    for (const t of pages) {
      const d = toolSeo[t.slug].description;
      expect(d.length, `${t.slug}: ${d.length}`).toBeGreaterThanOrEqual(110);
      expect(d.length, `${t.slug}: ${d.length}`).toBeLessThanOrEqual(160);
    }
    expect(new Set(pages.map((t) => toolSeo[t.slug].description)).size).toBe(pages.length);
  });
  it("puts the primary keyword in the title and the description", () => {
    for (const t of pages) {
      const s = toolSeo[t.slug];
      const words = s.keyword.toLowerCase().split(" ").filter((w) => w.length > 2);
      for (const w of words) {
        expect(s.title.toLowerCase(), `${t.slug} title lacks "${w}"`).toContain(w);
        expect(s.description.toLowerCase(), `${t.slug} description lacks "${w}"`).toContain(w);
      }
    }
  });
  it("only promises 'nothing is uploaded' for browser tools", () => {
    for (const t of pages) if (toolSeo[t.slug].description.includes("nothing is uploaded")) expect(t.runtime, t.slug).toBe("client");
  });
  it("never names a competitor", () => {
    const all = JSON.stringify({ toolSeo, seoContent }).toLowerCase();
    for (const name of ["sejda", "ilovepdf", "smallpdf", "pdf24", "adobe", "acrobat"]) expect(all).not.toContain(name);
  });
});

describe("tool page content", () => {
  it("exists for every usable tool and variant page (no page ships without its guide)", () => {
    for (const t of tools.filter((x) => isUsable(x) && !x.preview)) expect(seoContent[t.slug], t.slug).toBeDefined();
    for (const v of toolVariants) expect(seoContent[v.slug], v.slug).toBeDefined();
  });
  it("has 3–5 steps, 6–8 questions and 3–6 known related tools", () => {
    for (const [slug, c] of Object.entries(seoContent)) {
      expect(c.steps.length, slug).toBeGreaterThanOrEqual(3);
      expect(c.steps.length, slug).toBeLessThanOrEqual(5);
      expect(c.faq.length, slug).toBeGreaterThanOrEqual(6);
      expect(c.faq.length, slug).toBeLessThanOrEqual(8);
      expect(c.related.length, slug).toBeGreaterThanOrEqual(3);
      expect(c.related.length, slug).toBeLessThanOrEqual(6);
      for (const r of c.related) expect(toolSeo[r], `${slug} → ${r}`).toBeDefined();
      expect(c.related, slug).not.toContain(slug);
    }
  });
  it("opens with a 45–80 word lead that names the primary keyword", () => {
    for (const [slug, c] of Object.entries(seoContent)) {
      expect(words(c.lead), slug).toBeGreaterThanOrEqual(45);
      expect(words(c.lead), slug).toBeLessThanOrEqual(80);
      const key = toolSeo[slug].keyword.toLowerCase().split(" ").filter((w) => w.length > 2);
      for (const w of key) expect(`${c.lead} ${c.featuresTitle}`.toLowerCase(), `${slug} lead lacks "${w}"`).toContain(w);
    }
  });
  it("has four real features under a unique heading", () => {
    for (const [slug, c] of Object.entries(seoContent)) {
      expect(c.featuresTitle.length, slug).toBeLessThanOrEqual(60);
      expect(c.features, slug).toHaveLength(4);
      for (const f of c.features) {
        expect(f.title.length, `${slug}: ${f.title}`).toBeLessThanOrEqual(45);
        expect(words(f.text), `${slug}: ${f.title}`).toBeGreaterThanOrEqual(25);
        expect(words(f.text), `${slug}: ${f.title}`).toBeLessThanOrEqual(55);
      }
    }
    const headings = Object.values(seoContent).map((c) => c.featuresTitle);
    expect(new Set(headings).size).toBe(headings.length);
  });
  it("gives every page enough to answer its query (at least 500 words in the guide; the median is about 575)", () => {
    for (const [slug, c] of Object.entries(seoContent)) {
      const text = [c.lead, c.featuresTitle, ...c.features.flatMap((f) => [f.title, f.text]), c.howTo, ...c.steps.flatMap((s) => [s.name, s.text]), ...c.faq.flatMap((f) => [f.q, f.a])];
      expect(words(text.join(" ")), slug).toBeGreaterThanOrEqual(500);
    }
  });
  it("never repeats a question within a page, or a feature across pages", () => {
    for (const [slug, c] of Object.entries(seoContent)) expect(new Set(c.faq.map((f) => f.q.toLowerCase())).size, slug).toBe(c.faq.length);
    const features = Object.values(seoContent).flatMap((c) => c.features.map((f) => f.text));
    expect(new Set(features).size).toBe(features.length);
  });
  it("reads like us: no dashes for pauses, no stock filler words", () => {
    const all = JSON.stringify(seoContent);
    expect(all).not.toMatch(/[—–]/);
    for (const w of ["seamless", "effortless", "robust", "elevate", "leverage", "unleash", "game-changer", "cutting-edge"]) expect(all.toLowerCase(), w).not.toContain(w);
  });
});
