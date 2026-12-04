/**
 * The budget hard stop (backlog Q3, CLAUDE.md rule 5). Cloud Billing publishes the month's spend to a
 * Pub/Sub topic several times a day; `/api/internal/budget` stores the latest reading, and every server
 * job asks `decide` before it is admitted. Pure functions: no I/O here.
 *
 * The stop fails closed. No reading, a reading older than `STALE_MS`, or a store that cannot be read all
 * mean "paused": a broken pipeline can never leave server tools running unwatched.
 */

/** The latest budget reading, as stored. */
export type BudgetReading = {
  costAmount: number;
  budgetAmount: number;
  currencyCode: string;
  /** Start of the budget period the cost belongs to (RFC 3339). */
  costIntervalStart: string;
  /** When Pub/Sub published the message: readings are ordered by this. */
  publishTime: string;
  /** When we stored it: the stale check runs on this. */
  receivedAt: string;
  /** Set by hand in the Firestore console to stop server tools at once; never written by code. */
  manualPause?: boolean;
};

export type ToolsState =
  | { available: true }
  | {
      available: false;
      /** `budget`: the month's budget is used, back on `resumesAt`. `paused`: every other stop. */
      reason: "budget" | "paused";
      resumesAt?: string;
      /** For logs only, never shown to visitors. */
      detail: "off" | "no-reading" | "stale" | "manual" | "budget" | "store-error";
    };

/** Billing data lags by hours, so the stop comes before the last rupee. */
export const DEFAULT_STOP_AT = 0.9;
/** Readings arrive several times a day, spend or not. Two days of silence means the pipeline is broken. */
export const STALE_MS = 48 * 60 * 60 * 1000;

const isTime = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));
const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/**
 * Reads one Pub/Sub push message of the budget topic (schema 1.0). Null for anything else: the caller
 * acknowledges and drops it, since a retry would bring the same bytes.
 */
export function parseBudgetMessage(message: unknown, now: Date): BudgetReading | null {
  if (!message || typeof message !== "object") return null;
  const { data, publishTime } = message as { data?: unknown; publishTime?: unknown };
  if (typeof data !== "string" || !isTime(publishTime)) return null;
  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(data, "base64").toString("utf8"));
  } catch {
    return null;
  }
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (!isAmount(b.costAmount) || !isAmount(b.budgetAmount) || b.budgetAmount === 0 || !isTime(b.costIntervalStart)) return null;
  return {
    costAmount: b.costAmount,
    budgetAmount: b.budgetAmount,
    currencyCode: typeof b.currencyCode === "string" ? b.currencyCode : "",
    costIntervalStart: new Date(b.costIntervalStart).toISOString(),
    publishTime: new Date(publishTime).toISOString(),
    receivedAt: now.toISOString(),
  };
}

/** Pub/Sub redelivers and reorders: only a reading published after the stored one replaces it. */
export function isNewer(incoming: BudgetReading, stored: BudgetReading | null): boolean {
  if (!stored) return true;
  const had = Date.parse(stored.publishTime);
  // A stored document without a publish time (made by hand) is older than any real reading.
  return Number.isNaN(had) || Date.parse(incoming.publishTime) > had;
}

/** The first day of the month after the reading's budget period. */
export function nextPeriodStart(costIntervalStart: string): string {
  const d = new Date(costIntervalStart);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString();
}

/** Our clock and the store's may differ by this much before a reading "from the future" is refused. */
const SKEW_MS = 5 * 60 * 1000;

export function decide(reading: BudgetReading | null, now: Date, opts: { off?: boolean; stopAt?: number } = {}): ToolsState {
  if (opts.off) return { available: false, reason: "paused", detail: "off" };
  if (!reading) return { available: false, reason: "paused", detail: "no-reading" };
  if (reading.manualPause) return { available: false, reason: "paused", detail: "manual" };
  // Every number is checked here, whatever the store handed over: a reading that cannot be trusted is no reading.
  const age = now.getTime() - Date.parse(reading.receivedAt);
  const stopAt = opts.stopAt ?? DEFAULT_STOP_AT;
  const usable = isAmount(reading.costAmount) && isAmount(reading.budgetAmount) && reading.budgetAmount > 0 && isTime(reading.costIntervalStart) && Number.isFinite(stopAt);
  if (!usable || Number.isNaN(age) || age < -SKEW_MS) return { available: false, reason: "paused", detail: "no-reading" };
  if (age > STALE_MS) return { available: false, reason: "paused", detail: "stale" };
  if (reading.costAmount >= reading.budgetAmount * stopAt) {
    const resumesAt = nextPeriodStart(reading.costIntervalStart);
    // Last month's reading, still stored: "until" a date already past would be untrue, so it is a plain pause.
    if (Date.parse(resumesAt) <= now.getTime()) return { available: false, reason: "paused", detail: "budget" };
    return { available: false, reason: "budget", resumesAt, detail: "budget" };
  }
  return { available: true };
}
