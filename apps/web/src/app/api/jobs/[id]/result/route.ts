/** `GET /api/jobs/{id}/result`: the finished file, streamed from the jobs bucket. Logic: src/lib/server-tools/jobs.ts. */
import { jobsFor, pausedResponse, respond } from "@/lib/server-tools/job-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const jobs = jobsFor(request);
  return jobs ? respond(await jobs.result((await params).id)) : pausedResponse();
}
