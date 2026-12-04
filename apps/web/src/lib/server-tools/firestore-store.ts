/**
 * The store on Cloud Run: Firestore over its REST API, signed with the service's own identity from
 * the metadata server. No client library: three calls don't need one, and the web image stays small.
 *
 * Layout (one database for both environments):
 *   env/{env}/ops/budget          the latest budget reading (+ `manualPause`, set by hand)
 *   env/{env}/limits/{counter}    { n, expireAt }   counters and the day's salt; `expireAt` is the
 *                                                    TTL field (infra/main.tf), so old days delete themselves
 */
import { randomBytes } from "node:crypto";
import { isNewer, type BudgetReading } from "./budget";
import type { Bump, ServerToolsStore } from "./store";

const METADATA = "http://metadata.google.internal/computeMetadata/v1";
const TIMEOUT_MS = 4000;

type Fetch = typeof fetch;
type Value = { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean; timestampValue?: string };
type Doc = { fields?: Record<string, Value>; updateTime?: string };
/** How often a budget write is tried again when another delivery wrote in between. */
const WRITE_TRIES = 4;

const num = (v: Value | undefined) => (v?.integerValue !== undefined ? Number(v.integerValue) : (v?.doubleValue ?? NaN));

async function metadata(fetcher: Fetch, path: string): Promise<Response> {
  const r = await fetcher(`${METADATA}/${path}`, { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`metadata ${path}: ${r.status}`);
  return r;
}

let projectIdCache: Promise<string> | undefined;
/** The project this service runs in, from the metadata server (asked once). */
export function projectId(fetcher: Fetch = fetch): Promise<string> {
  projectIdCache ??= metadata(fetcher, "project/project-id")
    .then((r) => r.text())
    .catch((error) => {
      projectIdCache = undefined;
      throw error;
    });
  return projectIdCache;
}

/** A stored budget document as a reading. Null when there is nothing to act on. */
function toReading(f: Record<string, Value> | undefined): BudgetReading | null {
  if (!f) return null;
  // The emergency switch is set by hand: `true`, "true", 1 or anything else that is not exactly `false` pauses.
  const pause = f.manualPause !== undefined && f.manualPause.booleanValue !== false;
  const reading: BudgetReading = {
    costAmount: num(f.costAmount),
    budgetAmount: num(f.budgetAmount),
    currencyCode: f.currencyCode?.stringValue ?? "",
    costIntervalStart: f.costIntervalStart?.timestampValue ?? "",
    publishTime: f.publishTime?.timestampValue ?? "",
    receivedAt: f.receivedAt?.timestampValue ?? "",
    ...(pause ? { manualPause: true } : {}),
  };
  // Whether the numbers can be trusted is `decide`'s call. An empty document is no reading at all.
  return Object.keys(f).length ? reading : null;
}

export function firestoreStore(env: string, fetcher: Fetch = fetch, project: () => Promise<string> = () => projectId(fetcher)): ServerToolsStore {
  let token: { value: string; until: number } | undefined;

  async function auth(): Promise<string> {
    if (token && Date.now() < token.until) return token.value;
    const t = (await (await metadata(fetcher, "instance/service-accounts/default/token")).json()) as { access_token: string; expires_in: number };
    token = { value: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 };
    return token.value;
  }

  const database = async () => `projects/${await project()}/databases/(default)`;
  const docName = async (path: string) => `${await database()}/documents/env/${env}/${path}`;

  async function call(method: string, url: string, body?: unknown): Promise<Response> {
    return fetcher(`https://firestore.googleapis.com/v1/${url}`, {
      method,
      headers: { Authorization: `Bearer ${await auth()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  async function get(path: string): Promise<Doc | null> {
    const r = await call("GET", await docName(path));
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`firestore get ${path}: ${r.status}`);
    return (await r.json()) as Doc;
  }

  const commit = async (writes: unknown[]) => call("POST", `${await database()}/documents:commit`, { writes });

  return {
    async readBudget() {
      return toReading((await get("ops/budget"))?.fields);
    },

    async writeBudgetIfNewer(reading) {
      const fields = {
        costAmount: { doubleValue: reading.costAmount },
        budgetAmount: { doubleValue: reading.budgetAmount },
        currencyCode: { stringValue: reading.currencyCode },
        costIntervalStart: { timestampValue: reading.costIntervalStart },
        publishTime: { timestampValue: reading.publishTime },
        receivedAt: { timestampValue: reading.receivedAt },
      };
      for (let attempt = 0; attempt < WRITE_TRIES; attempt++) {
        const doc = await get("ops/budget");
        if (!isNewer(reading, toReading(doc?.fields))) return false;
        // Written only if the document is still as it was read: a delivery that got in between makes this
        // one read again and compare again, so an older reading can never replace a newer one.
        const r = await commit([
          {
            update: { name: await docName("ops/budget"), fields },
            // The mask names only the reading's fields, so a hand-set `manualPause` survives.
            updateMask: { fieldPaths: Object.keys(fields) },
            currentDocument: doc?.updateTime ? { updateTime: doc.updateTime } : { exists: false },
          },
        ]);
        if (r.ok) return true;
        // 409 (it exists now) and 400 FAILED_PRECONDITION (it changed) both mean "someone wrote first".
        if (r.status !== 409 && r.status !== 400) throw new Error(`firestore write budget: ${r.status}`);
      }
      throw new Error("firestore write budget: kept losing to other writers");
    },

    async bump(bumps: Bump[]) {
      const writes = await Promise.all(
        bumps.map(async ({ id, by, expireAt }) => ({
          // The masked update creates the counter when it is new; the increment runs with it, atomically.
          update: { name: await docName(`limits/${id}`), fields: { expireAt: { timestampValue: expireAt.toISOString() } } },
          updateMask: { fieldPaths: ["expireAt"] },
          updateTransforms: [{ fieldPath: "n", increment: { integerValue: String(by) } }],
        })),
      );
      const r = await commit(writes);
      if (!r.ok) throw new Error(`firestore bump: ${r.status}`);
      const { writeResults } = (await r.json()) as { writeResults?: { transformResults?: Value[] }[] };
      const totals = bumps.map((_, i) => num(writeResults?.[i]?.transformResults?.[0]));
      if (totals.some((n) => !Number.isFinite(n))) throw new Error("firestore bump: no totals in the answer");
      return totals;
    },

    async daySalt(day, expireAt) {
      const path = `limits/salt-${day}`;
      const read = async () => (await get(path))?.fields?.salt?.stringValue;
      const existing = await read();
      if (existing) return existing;
      const salt = randomBytes(32).toString("hex");
      // Only the first instance to ask creates it; the others read what it wrote.
      const r = await commit([{ update: { name: await docName(path), fields: { salt: { stringValue: salt }, expireAt: { timestampValue: expireAt.toISOString() } } }, currentDocument: { exists: false } }]);
      if (r.ok) return salt;
      const winner = await read();
      if (!winner) throw new Error(`firestore salt: ${r.status}`);
      return winner;
    },
  };
}
