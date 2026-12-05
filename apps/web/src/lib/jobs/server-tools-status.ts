/**
 * Whether server tools are taking jobs (`GET /api/server-tools`, F14 §1 "Limits"), asked once when a
 * server tool's page opens, so a pause is said before anything is uploaded. Our words match the
 * gate's own refusal (lib/server-tools/limits.ts), which is what a job would be told anyway.
 */
export type ServerToolsStatus = { available: true } | { available: false; reason?: string; resumesAt?: string };

const BROWSER_TOOLS = "Tools that run in your browser still work.";
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

/** The notice for a pause. */
export function pausedMessage(status: Extract<ServerToolsStatus, { available: false }>): string {
  const until = status.reason === "budget" && status.resumesAt ? new Date(status.resumesAt) : null;
  return until && !Number.isNaN(until.getTime())
    ? `Server tools are paused until ${dayMonth.format(until)}: this month's free server budget is used up. ${BROWSER_TOOLS}`
    : `Server tools are paused for now. ${BROWSER_TOOLS}`;
}

/** Why the main button waits during a pause (the notice says the rest). */
export const PAUSED_REASON = "Server tools are paused";

/**
 * One call. An answer we cannot read counts as "available": the page stays usable and the job
 * request itself is still checked by the gate, so nothing is admitted that should not be.
 */
export async function fetchServerToolsStatus(signal?: AbortSignal, url = "/api/server-tools"): Promise<ServerToolsStatus> {
  try {
    const r = await fetch(url, { signal, cache: "no-store" });
    const body: unknown = r.ok ? await r.json() : null;
    if (!body || typeof body !== "object" || (body as { available?: unknown }).available !== false) return { available: true };
    const { reason, resumesAt } = body as { reason?: unknown; resumesAt?: unknown };
    return { available: false, ...(typeof reason === "string" ? { reason } : {}), ...(typeof resumesAt === "string" ? { resumesAt } : {}) };
  } catch {
    return { available: true };
  }
}
