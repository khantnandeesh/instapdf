/**
 * The gate every server job passes before any upload is accepted (backlog Q3): the budget stop first,
 * then three counters on the UTC clock: this visitor's jobs today, this visitor's jobs this hour, and
 * every job on the site today. Each count is an atomic add that returns the new total, so two
 * instances can't both hand out the last job.
 *
 * The budget stop works on billing data that is hours old. The daily site-wide cap is what bounds the
 * spend in between: at most `perDay` jobs can run before the next reading arrives.
 *
 * Visitors are counted by a keyed hash of their address. The key is made fresh each UTC day and marked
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

export type Limits = { perDay: number; perVisitorDay: number; perVisitorHour: number; stopAt?: number; off?: boolean };

/** The reference's free tier allows 3 tasks an hour; ours must stay above it (docs/process/mission.md). */
export const DEFAULT_LIMITS: Limits = { perDay: 150, perVisitorDay: 20, perVisitorHour: 6 };

export type Refusal = {
  ok: false;
  status: 429 | 503;
  code: "budget" | "paused" | "site-day" | "visitor-day" | "visitor-hour";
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
  /** Visitor (hashed) -> the refusal they keep getting, until it runs out. */
  const refused = new Map<string, { until: number; refusal: (now: Date) => Refusal }>();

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
  async function admit(visitor: string, now = new Date(), units = 1): Promise<Admission> {
    if (!Number.isInteger(units) || units < 1 || units > MAX_UNITS) throw new RangeError(`server-tools: a job counts as 1 to ${MAX_UNITS} whole jobs, not ${units}`);
    const current = await state(now);
    if (!current.available) return refusalForState(current);

    const day = now.toISOString().slice(0, 10);
    const hour = now.toISOString().slice(0, 13);
    const dayEnd = new Date(Date.parse(`${day}T00:00:00Z`) + DAY);
    const hourEnd = new Date(Date.parse(`${hour}:00:00Z`) + HOUR);
    const siteDay: Refusal = { ok: false, status: 429, code: "site-day", retryAt: dayEnd.toISOString(), message: `Today's free server jobs are all used. They come back tomorrow. ${BROWSER_TOOLS}` };
    if (siteDaySpent === day) return siteDay;

    const hourRefusal = (at: Date): Refusal => {
      const minutes = Math.max(1, Math.ceil((hourEnd.getTime() - at.getTime()) / 60_000));
      return { ok: false, status: 429, code: "visitor-hour", retryAt: hourEnd.toISOString(), message: `You've used this hour's ${jobs(limits.perVisitorHour)}. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.` };
    };
    const dayRefusal = (): Refusal => ({ ok: false, status: 429, code: "visitor-day", retryAt: dayEnd.toISOString(), message: `You've used today's ${jobs(limits.perVisitorDay)}. They come back tomorrow. ${BROWSER_TOOLS}` });

    // One count at a time, smallest window first, and a refusal stops there: an attempt refused for the
    // hour does not use up the visitor's day, and a visitor past their own limit does not use up the site's.
    let who: string;
    let visitorHour: number, visitorDay: number | undefined, site: number | undefined;
    try {
      const expireAt = new Date(dayEnd.getTime() + KEEP_MS);
      if (salt?.day !== day) {
        salt = { day, value: await store.daySalt(day, expireAt) };
        refused.clear();
      }
      who = createHmac("sha256", salt.value).update(visitor).digest("hex").slice(0, 32);
      const known = refused.get(who);
      if (known) {
        if (now.getTime() < known.until) return known.refusal(now);
        refused.delete(who);
      }
      [visitorHour] = await store.bump([{ id: `hour-${hour}-${who}`, by: 1, expireAt }]);
      if (visitorHour <= limits.perVisitorHour) [visitorDay] = await store.bump([{ id: `day-${day}-${who}`, by: 1, expireAt }]);
      if (visitorDay !== undefined && visitorDay <= limits.perVisitorDay) [site] = await store.bump([{ id: `site-${day}`, by: units, expireAt }]);
    } catch (error) {
      log("server-tools: the job counters could not be written; the job is refused", error);
      return refusalForState({ available: false, reason: "paused", detail: "store-error" });
    }
    if (visitorHour > limits.perVisitorHour) {
      remember(who, hourEnd, hourRefusal);
      return hourRefusal(now);
    }
    if (visitorDay !== undefined && visitorDay > limits.perVisitorDay) {
      remember(who, dayEnd, dayRefusal);
      return dayRefusal();
    }
    if (site !== undefined && site > limits.perDay) {
      siteDaySpent = day;
      return siteDay;
    }
    return { ok: true };
  }

  return { state, admit, forget: () => void (cached = undefined) };
}

export type Gate = ReturnType<typeof createGate>;
