import { describe, expect, it } from "vitest";
import { continueTargets } from "@/tools/registry";
import { nextSteps } from "./next-steps";

describe("the result's next steps", () => {
  const slugs = (from: string) => nextSteps(continueTargets("application/pdf"), from).map((t) => t.slug);
  it("leads with the popular tools, in the Popular row's order", () => {
    expect(slugs("flip-pdf").slice(0, 8)).toEqual(["rotate-pdf", "compress-pdf", "delete-pdf-pages", "merge-pdf", "split-pdf", "crop-pdf", "pdf-to-word", "extract-pdf-pages"]);
  });
  it("puts the tool the output came from last", () => {
    expect(slugs("rotate-pdf").slice(0, 3)).toEqual(["compress-pdf", "delete-pdf-pages", "merge-pdf"]);
    expect(slugs("rotate-pdf").at(-1)).toBe("rotate-pdf");
  });
  it("keeps every tool, and the listed order of the rest", () => {
    const all = continueTargets("application/pdf");
    expect(slugs("flip-pdf")).toHaveLength(all.length);
    const rest = (list: string[]) => list.filter((s) => all.find((t) => t.slug === s)?.popularRank === undefined && s !== "flip-pdf");
    expect(rest(slugs("flip-pdf"))).toEqual(rest(all.map((t) => t.slug)));
  });
});
