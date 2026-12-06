import type { FlowTool } from "@/tools/registry";

/**
 * The result's next steps in the order they are offered: the popular tools first (the home page's Popular
 * row order), then the rest as listed, and the tool the output came from last, as the least likely next
 * step. Lives with the result (a lazy chunk), not in the registry every page loads.
 */
export function nextSteps(targets: readonly FlowTool[], from: string): FlowTool[] {
  const rank = (t: FlowTool) => (t.slug === from ? Infinity : (t.popularRank ?? 99));
  return [...targets].sort((a, b) => rank(a) - rank(b));
}
