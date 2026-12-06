/**
 * Calls to Google Cloud APIs from the web service, signed with the service's own identity from the
 * metadata server. Shared by everything that talks to the cloud (Firestore, Cloud Storage, Cloud
 * Tasks): one token, one place for timeouts. No client libraries: a handful of REST calls don't need
 * them, and the web image stays small.
 */
const METADATA = "http://metadata.google.internal/computeMetadata/v1";
const TIMEOUT_MS = 4000;

type Fetch = typeof fetch;

export type Gcp = {
  /** The project id this service runs in. */
  project(): Promise<string>;
  /** The region this service runs in, e.g. `us-central1`. */
  region(): Promise<string>;
  /** An authorised request. `timeoutMs: 0` for a body that streams for as long as it takes. */
  call(method: string, url: string, init?: { body?: unknown; headers?: Record<string, string>; timeoutMs?: number }): Promise<Response>;
  /**
   * This service's identity token for one audience: what a private Cloud Run service asks of its
   * caller. (Google's own APIs take the access token `call` sends; they do not take this.)
   */
  identity(audience: string): Promise<string>;
};

async function metadata(fetcher: Fetch, path: string): Promise<Response> {
  const r = await fetcher(`${METADATA}/${path}`, { headers: { "Metadata-Flavor": "Google" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`metadata ${path}: ${r.status}`);
  return r;
}

/** Asked once; a failure is not remembered, so the next call tries again. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | undefined;
  return () =>
    (cached ??= load().catch((error) => {
      cached = undefined;
      throw error;
    }));
}

export function gcpClient(fetcher: Fetch = fetch, projectOverride?: () => Promise<string>): Gcp {
  let token: { value: string; until: number } | undefined;

  async function auth(): Promise<string> {
    if (token && Date.now() < token.until) return token.value;
    const t = (await (await metadata(fetcher, "instance/service-accounts/default/token")).json()) as { access_token: string; expires_in: number };
    token = { value: t.access_token, until: Date.now() + (t.expires_in - 60) * 1000 };
    return token.value;
  }

  /** One token per audience, used until a minute before it runs out (its own `exp`; five minutes when that cannot be read). */
  const identities = new Map<string, { value: string; until: number }>();

  return {
    async identity(audience) {
      const known = identities.get(audience);
      if (known && Date.now() < known.until) return known.value;
      const value = (await (await metadata(fetcher, `instance/service-accounts/default/identity?audience=${encodeURIComponent(audience)}`)).text()).trim();
      let exp = 0;
      try {
        exp = Number((JSON.parse(Buffer.from(value.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: unknown }).exp);
      } catch {}
      identities.set(audience, { value, until: Number.isFinite(exp) && exp > 0 ? exp * 1000 - 60_000 : Date.now() + 5 * 60_000 });
      return value;
    },
    project: projectOverride ?? once(async () => (await metadata(fetcher, "project/project-id")).text()),
    // The metadata server answers `projects/<number>/regions/<region>`.
    region: once(async () => (await (await metadata(fetcher, "instance/region")).text()).split("/").pop() as string),
    async call(method, url, { body, headers = {}, timeoutMs = TIMEOUT_MS } = {}) {
      return fetcher(url, {
        method,
        headers: { Authorization: `Bearer ${await auth()}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
      });
    },
  };
}

let shared: Gcp | undefined;
/** The process's one client (one token for every API). */
export const gcp = (): Gcp => (shared ??= gcpClient());
