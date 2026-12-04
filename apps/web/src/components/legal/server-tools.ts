/**
 * The tools that upload, named for the legal and help pages from the registry, so the pages can't
 * drift from what is live.
 */
import { DEFAULT_LIMITS } from "@/lib/server-tools/limits";
import { isUsable, tools } from "@/tools/registry";

/** The server tools people can use today, in catalogue order. */
export const liveServerTools = () => tools.filter((t) => t.runtime === "server" && isUsable(t)).map((t) => ({ slug: t.slug, name: t.flow?.title ?? t.name }));

/** "Word to PDF", "Word to PDF and HTML to PDF", "A, B and C". */
export const listed = (names: string[]) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** What one visitor may run on the server tools (the gate's own numbers, Q3). */
export const serverLimits = { perHour: DEFAULT_LIMITS.perVisitorHour, perDay: DEFAULT_LIMITS.perVisitorDay };
