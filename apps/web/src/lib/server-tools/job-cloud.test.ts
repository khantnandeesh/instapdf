/** The cloud halves of the job API (Firestore, Cloud Storage, Cloud Tasks) against a recorded fetch (AC-1806). */
import { describe, expect, it } from "vitest";
import { firestore, jobsDatabase } from "./firestore";
import { gcpClient } from "./gcp";
import { bucketFiles } from "./job-files";
import { queueNames, taskQueue } from "./job-queue";
import { firestoreJobStore, type Job } from "./job-store";

type Call = { method: string; url: string; body?: Record<string, unknown>; headers: Record<string, string> };

function fake(answer: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/instance/region")) return new Response("projects/123/regions/us-central1");
    if (url.startsWith("http://metadata.google.internal/")) return Response.json({ access_token: "tok", expires_in: 3600 });
    const call = { method: init?.method ?? "GET", url, body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: init?.headers as Record<string, string> };
    calls.push(call);
    return answer(call);
  }) as typeof fetch;
  return { calls, gcp: gcpClient(fetcher, async () => "p") };
}

const DOCS = "projects/p/databases/jobs-staging/documents";
const job: Job = {
  id: "abcdefghijklmnopqrstuv",
  tool: "word-to-pdf",
  state: "uploading",
  createdAt: "2026-12-04T12:00:00.000Z",
  input: { object: "jobs/abcdefghijklmnopqrstuv/in", name: "report.docx", size: 1000 },
  deleteAt: "2026-12-04T13:45:00.000Z",
  expireAt: "2026-12-05T12:00:00.000Z",
  upload: "https://storage.googleapis.com/upload/storage/v1/b/bucket/o?upload_id=1",
};
const stored = {
  tool: { stringValue: "word-to-pdf" },
  state: { stringValue: "uploading" },
  createdAt: { timestampValue: "2026-12-04T12:00:00.000Z" },
  input: { mapValue: { fields: { object: { stringValue: job.input.object }, name: { stringValue: "report.docx" }, size: { integerValue: "1000" } } } },
  deleteAt: { timestampValue: "2026-12-04T13:45:00.000Z" },
  expireAt: { timestampValue: "2026-12-05T12:00:00.000Z" },
  upload: { stringValue: job.upload },
};

describe("firestoreJobStore", () => {
  const store = (f: ReturnType<typeof fake>) => firestoreJobStore(firestore("staging", f.gcp, jobsDatabase("staging")));

  it("creates a job only if its id is free, with real timestamps (the TTL and the queries need them)", async () => {
    const f = fake(() => Response.json({ writeResults: [{}] }));
    await store(f).create(job);
    expect(f.calls[0].url).toBe(`https://firestore.googleapis.com/v1/${DOCS}:commit`);
    expect(f.calls[0].body).toEqual({ writes: [{ update: { name: `${DOCS}/env/staging/jobs/${job.id}`, fields: stored }, currentDocument: { exists: false } }] });
    await expect(store(fake(() => new Response("{}", { status: 409 }))).create(job)).rejects.toThrow("409");
  });

  it("reads a job back; a missing or half-written document is no job", async () => {
    expect(await store(fake(() => Response.json({ fields: stored, updateTime: "t" }))).get(job.id)).toEqual(job);
    expect(await store(fake(() => new Response("{}", { status: 404 }))).get(job.id)).toBeNull();
    expect(await store(fake(() => Response.json({ fields: { state: { stringValue: "done" } } }))).get(job.id)).toBeNull();
  });

  it("moves a job only from an expected state, guarded by the version it read; removed fields are in the mask only", async () => {
    const f = fake((c) => (c.method === "GET" ? Response.json({ fields: stored, updateTime: "t1" }) : Response.json({ writeResults: [{}] })));
    expect(await store(f).move(job.id, ["uploading"], { state: "queued", queuedAt: "2026-12-04T12:00:04.000Z" }, ["upload"])).toBe(true);
    expect(f.calls[1].body).toEqual({
      writes: [
        {
          update: { name: `${DOCS}/env/staging/jobs/${job.id}`, fields: { state: { stringValue: "queued" }, queuedAt: { timestampValue: "2026-12-04T12:00:04.000Z" } } },
          updateMask: { fieldPaths: ["state", "queuedAt", "upload"] },
          currentDocument: { updateTime: "t1" },
        },
      ],
    });
    const wrong = fake(() => Response.json({ fields: stored, updateTime: "t1" }));
    expect(await store(wrong).move(job.id, ["queued"], { state: "working" })).toBe(false);
    expect(wrong.calls).toHaveLength(1);
  });

  it("a move that loses to another writer reads again and decides again (Cancel against the worker)", async () => {
    let gets = 0;
    const cancelled = { ...stored, state: { stringValue: "cancelled" } };
    const f = fake((c) => {
      if (c.method === "GET") return Response.json({ fields: gets++ === 0 ? stored : cancelled, updateTime: `t${gets}` });
      return new Response("{}", { status: 400 });
    });
    expect(await store(f).move(job.id, ["uploading"], { state: "queued" })).toBe(false);
    expect(f.calls.map((c) => c.method)).toEqual(["GET", "POST", "GET"]);
    await expect(store(fake((c) => (c.method === "GET" ? Response.json({ fields: stored, updateTime: "t" }) : new Response("", { status: 500 })))).move(job.id, ["uploading"], {})).rejects.toThrow("500");
  });

  it("counts the queued jobs ahead with one aggregation over this environment's jobs", async () => {
    const f = fake(() => Response.json([{ result: { aggregateFields: { n: { integerValue: "4" } } } }]));
    expect(await store(f).ahead("2026-12-04T12:00:04.000Z", "2026-12-04T11:45:04.000Z")).toBe(4);
    expect(f.calls[0].url).toBe(`https://firestore.googleapis.com/v1/${DOCS}/env/staging:runAggregationQuery`);
    expect(f.calls[0].body).toEqual({
      structuredAggregationQuery: {
        structuredQuery: {
          from: [{ collectionId: "jobs" }],
          where: {
            compositeFilter: {
              op: "AND",
              filters: [
                { fieldFilter: { field: { fieldPath: "state" }, op: "EQUAL", value: { stringValue: "queued" } } },
                { fieldFilter: { field: { fieldPath: "queuedAt" }, op: "LESS_THAN", value: { timestampValue: "2026-12-04T12:00:04.000Z" } } },
                // Jobs queued too long ago have lost their task: they hold nobody's place.
                { fieldFilter: { field: { fieldPath: "queuedAt" }, op: "GREATER_THAN", value: { timestampValue: "2026-12-04T11:45:04.000Z" } } },
              ],
            },
          },
        },
        aggregations: [{ alias: "n", count: {} }],
      },
    });
    await expect(store(fake(() => Response.json([{}]))).ahead("2026-12-04T12:00:04.000Z", "2026-12-04T11:45:04.000Z")).rejects.toThrow("no number");
  });

  it("lists the jobs due for deletion, with their ids from the document names", async () => {
    const f = fake(() => Response.json([{ document: { name: `${DOCS}/env/staging/jobs/${job.id}`, fields: stored } }, { readTime: "t" }]));
    expect(await store(f).due(new Date("2026-12-04T14:00:00Z"), 200)).toEqual([job]);
    expect(f.calls[0].url).toBe(`https://firestore.googleapis.com/v1/${DOCS}/env/staging:runQuery`);
    expect(f.calls[0].body).toEqual({
      structuredQuery: { from: [{ collectionId: "jobs" }], where: { fieldFilter: { field: { fieldPath: "deleteAt" }, op: "LESS_THAN_OR_EQUAL", value: { timestampValue: "2026-12-04T14:00:00.000Z" } } }, limit: 200 },
    });
  });
});

describe("bucketFiles", () => {
  const SESSION = "https://storage.googleapis.com/upload/storage/v1/b/bucket/o?uploadType=resumable&name=jobs%2Fid%2Fin&upload_id=xyz";

  it("opens an upload session for one object of the exact size, answering the page's origin", async () => {
    const f = fake(() => new Response(null, { status: 200, headers: { Location: SESSION } }));
    expect(await bucketFiles("bucket", f.gcp).startUpload("jobs/id/in", 1234, "https://web.example")).toBe(SESSION);
    expect(f.calls[0]).toMatchObject({ method: "POST", url: "https://storage.googleapis.com/upload/storage/v1/b/bucket/o?uploadType=resumable&name=jobs%2Fid%2Fin" });
    expect(f.calls[0].headers).toMatchObject({ Authorization: "Bearer tok", "X-Upload-Content-Length": "1234", "X-Upload-Content-Type": "application/octet-stream", Origin: "https://web.example" });
  });

  it("refuses a session address that is not in our bucket, or a failed start", async () => {
    const elsewhere = fake(() => new Response(null, { status: 200, headers: { Location: "https://storage.googleapis.com/upload/storage/v1/b/other/o?upload_id=1" } }));
    await expect(bucketFiles("bucket", elsewhere.gcp).startUpload("jobs/id/in", 1, "https://web.example")).rejects.toThrow("start upload");
    await expect(bucketFiles("bucket", fake(() => new Response("", { status: 403 })).gcp).startUpload("jobs/id/in", 1, "https://web.example")).rejects.toThrow("403");
  });

  it("ends only a session of our own bucket; an already finished one is fine", async () => {
    const f = fake(() => new Response(null, { status: 499 }));
    const files = bucketFiles("bucket", f.gcp);
    await files.cancelUpload(SESSION);
    await files.cancelUpload("https://evil.example/upload/storage/v1/b/bucket/o");
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]).toMatchObject({ method: "DELETE", url: SESSION });
    await expect(bucketFiles("bucket", fake(() => new Response("", { status: 503 })).gcp).cancelUpload(SESSION)).rejects.toThrow("503");
  });

  it("reads an object's size and bytes; a missing object is null", async () => {
    const f = fake((c) => (c.url.includes("alt=media") ? new Response("%PDF") : Response.json({ size: "4" })));
    const files = bucketFiles("bucket", f.gcp);
    expect(await files.size("jobs/id/out")).toBe(4);
    expect(await new Response(await files.read("jobs/id/out")).text()).toBe("%PDF");
    expect(f.calls.map((c) => c.url)).toEqual(["https://storage.googleapis.com/storage/v1/b/bucket/o/jobs%2Fid%2Fout?fields=size", "https://storage.googleapis.com/storage/v1/b/bucket/o/jobs%2Fid%2Fout?alt=media"]);
    const missing = bucketFiles("bucket", fake(() => new Response("", { status: 404 })).gcp);
    expect(await missing.size("x")).toBeNull();
    expect(await missing.read("x")).toBeNull();
  });

  it("deletes an object; already gone is fine, any other failure is not", async () => {
    const f = fake(() => new Response(null, { status: 404 }));
    await bucketFiles("bucket", f.gcp).remove("jobs/id/in");
    expect(f.calls[0]).toMatchObject({ method: "DELETE", url: "https://storage.googleapis.com/storage/v1/b/bucket/o/jobs%2Fid%2Fin" });
    await expect(bucketFiles("bucket", fake(() => new Response("", { status: 500 })).gcp).remove("x")).rejects.toThrow("500");
  });
});

describe("taskQueue", () => {
  const config = { env: "staging" as const, workerUrl: "https://worker-staging-abc-uc.a.run.app" };
  const TASKS = "https://cloudtasks.googleapis.com/v2/projects/p/locations/us-central1/queues/jobs-staging/tasks";

  it("the names agree with infra/main.tf", () => {
    expect(queueNames("prod", "my-project")).toEqual({ queue: "jobs-prod", invoker: "jobs-invoker@my-project.iam.gserviceaccount.com" });
  });

  it("queues one task named after the job, sent to the worker signed as the invoker", async () => {
    const f = fake(() => Response.json({}));
    await taskQueue(config, f.gcp).add("abcdefghijklmnopqrstuv");
    expect(f.calls[0].url).toBe(TASKS);
    const task = (f.calls[0].body as { task: { name: string; dispatchDeadline: string; httpRequest: Record<string, unknown> } }).task;
    expect(task.name).toBe("projects/p/locations/us-central1/queues/jobs-staging/tasks/abcdefghijklmnopqrstuv");
    expect(task.httpRequest).toMatchObject({ httpMethod: "POST", url: "https://worker-staging-abc-uc.a.run.app/run", oidcToken: { serviceAccountEmail: "jobs-invoker@p.iam.gserviceaccount.com", audience: config.workerUrl } });
    expect(JSON.parse(Buffer.from(task.httpRequest.body as string, "base64").toString())).toEqual({ env: "staging", id: "abcdefghijklmnopqrstuv" });
  });

  it("a job already queued is one task; any other failure throws", async () => {
    await taskQueue(config, fake(() => new Response("{}", { status: 409 })).gcp).add("id");
    await expect(taskQueue(config, fake(() => new Response("{}", { status: 403 })).gcp).add("id")).rejects.toThrow("403");
  });

  it("takes a job out of the line by name; not in it is fine", async () => {
    const f = fake(() => new Response("{}", { status: 404 }));
    await taskQueue(config, f.gcp).remove("abc");
    expect(f.calls[0]).toMatchObject({ method: "DELETE", url: `${TASKS}/abc` });
    await expect(taskQueue(config, fake(() => new Response("", { status: 500 })).gcp).remove("abc")).rejects.toThrow("500");
  });
});
