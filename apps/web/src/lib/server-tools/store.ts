/**
 * Where the budget reading and the daily counters live. Firestore on Cloud Run
 * (`firestore-store.ts`), memory in development and tests.
 */
import { randomBytes } from "node:crypto";
import { isNewer, type BudgetReading } from "./budget";

export type Bump = { id: string; by: number; expireAt: Date };

export interface ServerToolsStore {
  readBudget(): Promise<BudgetReading | null>;
  /**
   * Stores the reading if it was published after the stored one, as one atomic step: of two deliveries
   * arriving together, the older can never overwrite the newer. Replaces the reading's own fields only;
   * `manualPause` is left as it is. True when it was stored.
   */
  writeBudgetIfNewer(reading: BudgetReading): Promise<boolean>;
  /** Adds to each counter in one atomic step and returns the new totals, in order. */
  bump(bumps: Bump[]): Promise<number[]>;
  /** The day's secret for hashing addresses: made once, the same on every instance, deleted with the day's counters. */
  daySalt(day: string, expireAt: Date): Promise<string>;
}

export function memoryStore(initial: BudgetReading | null = null): ServerToolsStore & { counters: Map<string, number> } {
  let budget = initial;
  const counters = new Map<string, number>();
  const salts = new Map<string, string>();
  return {
    counters,
    async readBudget() {
      return budget;
    },
    async writeBudgetIfNewer(reading) {
      if (!isNewer(reading, budget)) return false;
      budget = { ...reading, ...(budget?.manualPause ? { manualPause: true } : {}) };
      return true;
    },
    async bump(bumps) {
      return bumps.map(({ id, by }) => {
        const n = (counters.get(id) ?? 0) + by;
        counters.set(id, n);
        return n;
      });
    },
    async daySalt(day) {
      let salt = salts.get(day);
      if (!salt) salts.set(day, (salt = randomBytes(32).toString("hex")));
      return salt;
    },
  };
}
