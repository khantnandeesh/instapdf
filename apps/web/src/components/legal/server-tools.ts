/**
 * The tools that upload, named for the legal and help pages from the registry, so the pages can't
 * drift from what is live.
 */
import { DEFAULT_LIMITS } from "@/lib/server-tools/limits";
import { isUsable, tools } from "@/tools/registry";

/** The server tools people can use today, in catalogue order. */
export const liveServerTools = () => tools.filter((t) => t.runtime === "server" && isUsable(t)).map((t) => ({ slug: t.slug, name: t.flow?.title ?? t.name }));

export { listed } from "@/lib/text/listed";

/** What one visitor may run on the server tools: the gate's own defaults (Q3). The legal pages are built ahead of time, so if a deploy ever sets `SERVER_JOBS_PER_VISITOR_*`, change the defaults instead and these follow. */
export const serverLimits = { perHour: DEFAULT_LIMITS.perVisitorHour, perDay: DEFAULT_LIMITS.perVisitorDay };
