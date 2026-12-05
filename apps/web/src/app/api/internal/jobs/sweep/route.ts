/**
 * The 15-minute sweep (charter rule 5: uploads are deleted within 2 hours). Cloud Scheduler calls this,
 * signed as the jobs invoker account for this environment (infra/main.tf); anyone else gets 403.
 * The logic is `sweep` in src/lib/server-tools/jobs.ts.
 */
import { serverTools } from "@/lib/server-tools";
import { gcp } from "@/lib/server-tools/gcp";
import { jobsFor } from "@/lib/server-tools/job-api";
import { queueNames } from "@/lib/server-tools/job-queue";
import { googleKeys, verifyPushToken } from "@/lib/server-tools/push-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const keys = googleKeys();

export async function POST(request: Request) {
  const { mode } = serverTools();
  if (mode.kind === "dev") return new Response("Not found", { status: 404 });
  // A server that does not know its environment cannot sweep; 503 shows up in Cloud Scheduler as a failed run.
  if (mode.kind === "closed") return new Response("Service unavailable", { status: 503 });
  const expect = { audience: `instapdf-jobs-${mode.env}`, email: queueNames(mode.env, await gcp().project()).invoker };
  if (!(await verifyPushToken(request.headers.get("authorization"), expect, keys))) return new Response("Forbidden", { status: 403 });
  const jobs = jobsFor(request);
  // No bucket or worker configured: nothing can have been uploaded.
  if (!jobs) return Response.json({ swept: 0 });
  return Response.json({ swept: await jobs.sweep() });
}
