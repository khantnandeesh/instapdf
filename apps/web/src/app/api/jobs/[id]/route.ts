/** `GET /api/jobs/{id}` (where the job is) and `DELETE /api/jobs/{id}` (cancel and delete). Logic: src/lib/server-tools/jobs.ts. */
import { forbidden, jobsOr, ownOrigin, respond } from "@/lib/server-tools/job-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const jobs = jobsOr(request, process.env, "status");
  return jobs instanceof Response ? jobs : respond(await jobs.status((await params).id));
}

export async function DELETE(request: Request, { params }: Context) {
  if (!ownOrigin(request)) return forbidden();
  const jobs = jobsOr(request);
  return jobs instanceof Response ? jobs : respond(await jobs.cancel((await params).id));
}
