/**
 * Every indexable URL, in one place: the sitemap lists exactly these, and e2e checks each of
 * them against the SEO checklist (docs/process/workflow.md). A page is indexable when it does
 * its job: usable tools and their variant pages yes; coming-soon tools, noindex previews and the
 * licence notices no.
 */
import { isUsable, tools } from "@/tools/registry";
import { liveVariants } from "@/tools/variants";

export type IndexableRoute = { path: string; priority: number; changeFrequency: "weekly" | "monthly" | "yearly" };

export function indexableRoutes(): IndexableRoute[] {
  return [
    { path: "/", priority: 1, changeFrequency: "weekly" },
    ...tools.filter((t) => isUsable(t) && !t.preview).map((t) => ({ path: `/${t.slug}`, priority: t.popularRank ? 0.9 : 0.8, changeFrequency: "monthly" as const })),
    ...liveVariants().map((v) => ({ path: `/${v.slug}`, priority: 0.7, changeFrequency: "monthly" as const })),
    ...["/about", "/security", "/help"].map((path) => ({ path, priority: 0.4, changeFrequency: "monthly" as const })),
    ...["/privacy", "/terms", "/cookies"].map((path) => ({ path, priority: 0.2, changeFrequency: "yearly" as const })),
  ];
}
