/** `POST /api/jobs/{id}/start`: the upload is in, queue the job. Logic: src/lib/server-tools/jobs.ts. */
import { forbidden, jobsFor, ownOrigin, pausedResponse, respond } from "@/lib/server-tools/job-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!ownOrigin(request)) return forbidden();
  const jobs = jobsFor(request);
  return jobs ? respond(await jobs.start((await params).id)) : pausedResponse();
}
