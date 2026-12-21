import { expect, it } from "vitest";
import { toolBySlug } from "./registry";
import { toolVariants, visitSlug } from "./variants";

it("AC-2040: a variant page records its parent's visit, a tool its own", () => {
  expect(toolVariants.length).toBeGreaterThan(0);
  for (const v of toolVariants) {
    expect(visitSlug(v.slug)).toBe(v.of);
    // The recent tools list only knows slugs in the registry.
    expect(toolBySlug(visitSlug(v.slug))).toBeTruthy();
    expect(toolBySlug(v.slug)).toBeUndefined();
  }
  expect(visitSlug("merge-pdf")).toBe("merge-pdf");
});
