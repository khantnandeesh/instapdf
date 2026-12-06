/**
 * The gate every server job passes before any upload is accepted (backlog Q3): the budget stop first,
 * then the counters on the UTC clock: this browser's jobs this hour and today, its network's jobs this
 * hour and today, and every job on the site today. Each count is an atomic add that returns the new
 * total, so two instances can't both hand out the last job.
 *
 * Two layers, because many people can sit behind one address (a college, an office, a phone network):
 * each browser on an address has its own allowance, and the address as a whole has a higher ceiling.
 * The browser's key is something the browser sends, so a script can make up as many as it likes; the
 * network ceiling is what holds then, and the site's day behind it.
 *
 * The budget stop works on billing data that is hours old. The daily site-wide cap is what bounds the
 * spend in between: at most `perDay` jobs can run before the next reading arrives.
 *
 * Browsers and networks are counted by keyed hashes of the address and the browser's key. The key is made fresh each UTC day and marked
 * to expire, with that day's counters, one day after the day ends; Firestore's TTL then deletes them,
 * typically within another day. After that the hashes cannot be traced back.
 *
 * A refusal must stay cheap, or refusals themselves become the bill: the day's key is kept in memory,
 * and a visitor (or the site) found past a limit is remembered on this instance until that limit resets,
 * so repeated attempts are answered without touching the store.
 */
import { createHmac } from "node:crypto";
import { decide, type ToolsState } from "./budget";
import type { ServerToolsStore } from "./store";

export type Limits = { perDay: number; perVisitorDay: number; perVisitorHour: number; perNetworkDay: number; perNetworkHour: number; stopAt?: number; off?: boolean };

/**
 * The reference's free tier allows 3 tasks an hour; ours must stay above it (docs/process/mission.md).
 * One network may take five browsers' worth an hour, and well under half of the site's day.
 */
export const DEFAULT_LIMITS: Limits = { perDay: 150, perVisitorDay: 20, perVisitorHour: 6, perNetworkDay: 60, perNetworkHour: 30 };

/**
 * Who a job is counted against: the address it came from (client-ip.ts) and, when the page sent one,
 * the browser's own key (lib/jobs/browser-key.ts). Without a key, everyone on the address who sent
 * none shares one browser's allowance.
 */
export type Visitor = { network: string; browser: string | null };

export type Refusal = {
  ok: false;
  status: 429 | 503;
  code: "budget" | "paused" | "site-day" | "visitor-day" | "visitor-hour" | "network-day" | "network-hour";
  /** Our own words, shown to the visitor as they are. */
  message: string;
  /** When trying again can work, when we know it. */
  retryAt?: string;
};
export type Admission = { ok: true } | Refusal;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Counters and the day's salt are deleted this long after their day ends. */
const KEEP_MS = DAY;
const STATE_CACHE_MS = 30_000;
/** The most one job may count as against the site's day. Fixed, so a site limit of 0 refuses jobs instead of throwing. */
const MAX_UNITS = 10;
/** Visitors remembered as past a limit, per instance. Past this many, the oldest is forgotten (and counted again). */
const MAX_REMEMBERED = 10_000;

const BROWSER_TOOLS = "Tools that run in your browser still work.";
const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

export function refusalForState(state: Extract<ToolsState, { available: false }>): Refusal {
  if (state.reason === "budget" && state.resumesAt) {
    return {
      ok: false,
      status: 503,
      code: "budget",
      retryAt: state.resumesAt,
      message: `Server tools are paused until ${dayMonth.format(new Date(state.resumesAt))}: this month's free server budget is used up. ${BROWSER_TOOLS}`,
    };
  }
  return { ok: false, status: 503, code: "paused", message: `Server tools are paused for now. ${BROWSER_TOOLS}` };
}

const jobs = (n: number) => `${n} free server ${n === 1 ? "job" : "jobs"}`;

export function createGate(store: ServerToolsStore, limits: Limits = DEFAULT_LIMITS, log: (line: string, error?: unknown) => void = console.error) {
  let cached: { state: ToolsState; at: number } | undefined;
  /** Once the site's day is spent, further requests that day are refused without a write. */
  let siteDaySpent: string | undefined;
  let salt: { day: string; value: string } | undefined;
  /** Browser or network (hashed) -> the refusal they keep getting, until it runs out. */
  const refused = new Map<string, { until: number; refusal: (now: Date) => Refusal }>();

  // JSON keeps the parts apart: no address and key can run together into another pair's name.
  const hash = (...parts: string[]) => createHmac("sha256", salt!.value).update(JSON.stringify(parts)).digest("hex").slice(0, 32);

  function remember(who: string, until: Date, refusal: (now: Date) => Refusal) {
    if (refused.size >= MAX_REMEMBERED) refused.delete(refused.keys().next().value as string);
    refused.set(who, { until: until.getTime(), refusal });
  }

  async function state(now = new Date()): Promise<ToolsState> {
    if (cached && now.getTime() - cached.at < STATE_CACHE_MS && now.getTime() >= cached.at) return cached.state;
    let next: ToolsState;
    try {
      next = limits.off ? decide(null, now, { off: true }) : decide(await store.readBudget(), now, { stopAt: limits.stopAt });
    } catch (error) {
      log("server-tools: budget reading could not be read; server tools stay paused", error);
      next = { available: false, reason: "paused", detail: "store-error" };
    }
    cached = { state: next, at: now.getTime() };
    return next;
  }

  /** `units`: how many jobs this one counts as against the site's day (a heavy tool may count double). */
  async function admit(visitor: Visitor, now = new Date(), units = 1): Promise<Admission> {
    if (!Number.isInteger(units) || units < 1 || units > MAX_UNITS) throw new RangeError(`server-tools: a job counts as 1 to ${MAX_UNITS} whole jobs, not ${units}`);
    const current = await state(now);
    if (!current.available) return refusalForState(current);

    const day = now.toISOString().slice(0, 10);
    const hour = now.toISOString().slice(0, 13);
    const dayEnd = new Date(Date.parse(`${day}T00:00:00Z`) + DAY);
    const hourEnd = new Date(Date.parse(`${hour}:00:00Z`) + HOUR);
    const siteDay: Refusal = { ok: false, status: 429, code: "site-day", retryAt: dayEnd.toISOString(), message: `Today's free server jobs are all used. They come back tomorrow. ${BROWSER_TOOLS}` };
    if (siteDaySpent === day) return siteDay;

    const forHour = (code: "visitor-hour" | "network-hour", used: string) => (at: Date): Refusal => {
      const minutes = Math.max(1, Math.ceil((hourEnd.getTime() - at.getTime()) / 60_000));
      return { ok: false, status: 429, code, retryAt: hourEnd.toISOString(), message: `${used} Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.` };
    };
    const forDay = (code: "visitor-day" | "network-day", used: string) => (): Refusal => ({ ok: false, status: 429, code, retryAt: dayEnd.toISOString(), message: `${used} They come back tomorrow. ${BROWSER_TOOLS}` });

    try {
      const expireAt = new Date(dayEnd.getTime() + KEEP_MS);
      if (salt?.day !== day) {
        salt = { day, value: await store.daySalt(day, expireAt) };
        refused.clear();
      }
      const who = hash("browser", visitor.network, visitor.browser ?? "");
      const net = hash("network", visitor.network);
      for (const key of [who, net]) {
        const known = refused.get(key);
        if (!known) continue;
        if (now.getTime() < known.until) return known.refusal(now);
        refused.delete(key);
      }
      // One count at a time, and a refusal stops there. The browser's own windows come first, so a
      // browser past its hour or its day never uses up its network's allowance, and neither uses up the
      // site's. (A browser stopped by its network has used one of its own: the price of that order.)
      const counts = [
        { id: `hour-${hour}-${who}`, key: who, limit: limits.perVisitorHour, until: hourEnd, refusal: forHour("visitor-hour", `You've used this hour's ${jobs(limits.perVisitorHour)}.`) },
        { id: `day-${day}-${who}`, key: who, limit: limits.perVisitorDay, until: dayEnd, refusal: forDay("visitor-day", `You've used today's ${jobs(limits.perVisitorDay)}.`) },
        { id: `nethour-${hour}-${net}`, key: net, limit: limits.perNetworkHour, until: hourEnd, refusal: forHour("network-hour", "Your network has used this hour's free server jobs.") },
        { id: `netday-${day}-${net}`, key: net, limit: limits.perNetworkDay, until: dayEnd, refusal: forDay("network-day", "Your network has used today's free server jobs.") },
      ];
      for (const count of counts) {
        const [total] = await store.bump([{ id: count.id, by: 1, expireAt }]);
        if (total > count.limit) {
          remember(count.key, count.until, count.refusal);
          return count.refusal(now);
        }
      }
      const [site] = await store.bump([{ id: `site-${day}`, by: units, expireAt }]);
      if (site > limits.perDay) {
        siteDaySpent = day;
        return siteDay;
      }
    } catch (error) {
      log("server-tools: the job counters could not be written; the job is refused", error);
      return refusalForState({ available: false, reason: "paused", detail: "store-error" });
    }
    return { ok: true };
  }

  /**
   * True when this instance already knows a job from this network would be refused: the site's day is
   * spent, or the network is past its hour or day. From memory only, and nothing is counted: for a
   * call that is only worth making ahead of a job (the wake, wake.ts). The browser's key plays no part.
   */
  function spent(network: string, now = new Date()): boolean {
    const day = now.toISOString().slice(0, 10);
    if (siteDaySpent === day) return true;
    if (salt?.day !== day) return false;
    const known = refused.get(hash("network", network));
    return !!known && now.getTime() < known.until;
  }

  return { state, admit, spent, forget: () => void (cached = undefined) };
}

export type Gate = ReturnType<typeof createGate>;
