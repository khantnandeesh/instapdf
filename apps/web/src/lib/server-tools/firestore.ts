/**
 * Firestore over REST, as much of it as we use: one environment's documents under `env/<env>/`,
 * values in and out as plain JavaScript, and the three calls (get, commit, query).
 *
 * Layout (one database for both environments):
 *   env/{env}/ops/budget          the latest budget reading (+ `manualPause`, set by hand)
 *   env/{env}/limits/{counter}    { n, expireAt }  job counters and the day's salt
 *   env/{env}/jobs/{id}           one server job (docs/specs/f14-word-to-pdf.md)
 * `expireAt` is the TTL field on `limits` and `jobs` (infra/main.tf): old documents delete themselves.
 */
import type { Gcp } from "./gcp";

export type Value = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  mapValue?: { fields?: Record<string, Value> };
};
export type Fields = Record<string, Value>;
export type Doc = { name?: string; fields?: Fields; updateTime?: string };
/** What we store: text, numbers, booleans, times (as `Date`) and maps of those. */
export type Plain = string | number | boolean | Date | null | { [key: string]: Plain | undefined };

export const num = (v: Value | undefined) => (v?.integerValue !== undefined ? Number(v.integerValue) : (v?.doubleValue ?? NaN));

export function encode(value: Plain): Value {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  return { mapValue: { fields: encodeFields(value) } };
}

export function encodeFields(record: { [key: string]: Plain | undefined }): Fields {
  return Object.fromEntries(Object.entries(record).flatMap(([k, v]) => (v === undefined ? [] : [[k, encode(v)]])));
}

/** Timestamps come back as ISO text: what every caller compares and sends on. */
export function decode(value: Value): unknown {
  if (value.stringValue !== undefined) return value.stringValue;
  if (value.integerValue !== undefined) return Number(value.integerValue);
  if (value.doubleValue !== undefined) return value.doubleValue;
  if (value.booleanValue !== undefined) return value.booleanValue;
  if (value.timestampValue !== undefined) return value.timestampValue;
  if (value.mapValue) return decodeFields(value.mapValue.fields ?? {});
  return null;
}

export const decodeFields = (fields: Fields): Record<string, unknown> => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decode(v)]));

const API = "https://firestore.googleapis.com/v1";

export type Write = Record<string, unknown>;

/** Job documents have a database per env (infra/main.tf): the worker's account is limited to it. */
export const jobsDatabase = (env: string) => `jobs-${env}`;

/** `database`: "(default)" holds the budget reading and the counters; job documents have their own (`jobsDatabase`). */
export function firestore(env: string, gcp: Gcp, database = "(default)") {
  const root = async () => `projects/${await gcp.project()}/databases/${database}/documents`;
  const parent = async () => `${await root()}/env/${env}`;

  return {
    /** The full resource name of `env/<env>/<path>`, as writes need it. */
    docName: async (path: string) => `${await parent()}/${path}`,

    async get(path: string): Promise<Doc | null> {
      const r = await gcp.call("GET", `${API}/${await parent()}/${path}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`firestore get ${path}: ${r.status}`);
      return (await r.json()) as Doc;
    },

    /** Applies the writes atomically. The caller reads the status: a failed precondition is 400 or 409. */
    async commit(writes: Write[]): Promise<Response> {
      return gcp.call("POST", `${API}/${await root()}:commit`, { body: { writes } });
    },

    /** The documents of `env/<env>/<collection>` matching a structured query's `where`, oldest call wins no ordering. */
    async query(collection: string, where: unknown, limit: number): Promise<Doc[]> {
      const r = await gcp.call("POST", `${API}/${await parent()}:runQuery`, { body: { structuredQuery: { from: [{ collectionId: collection }], where, limit } } });
      if (!r.ok) throw new Error(`firestore query ${collection}: ${r.status}`);
      return ((await r.json()) as { document?: Doc }[]).flatMap((row) => (row.document ? [row.document] : []));
    },

    /** How many documents of the collection match. */
    async count(collection: string, where: unknown): Promise<number> {
      const body = { structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: collection }], where }, aggregations: [{ alias: "n", count: {} }] } };
      const r = await gcp.call("POST", `${API}/${await parent()}:runAggregationQuery`, { body });
      if (!r.ok) throw new Error(`firestore count ${collection}: ${r.status}`);
      const n = num(((await r.json()) as { result?: { aggregateFields?: Fields } }[])[0]?.result?.aggregateFields?.n);
      if (!Number.isFinite(n)) throw new Error(`firestore count ${collection}: no number in the answer`);
      return n;
    },
  };
}

export type Firestore = ReturnType<typeof firestore>;

/** One condition of a query. */
export const where = (field: string, op: "EQUAL" | "LESS_THAN" | "LESS_THAN_OR_EQUAL" | "GREATER_THAN", value: Plain) => ({ fieldFilter: { field: { fieldPath: field }, op, value: encode(value) } });
export const all = (...filters: unknown[]) => ({ compositeFilter: { op: "AND", filters } });
