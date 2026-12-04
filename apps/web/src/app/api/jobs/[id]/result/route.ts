/** `GET /api/jobs/{id}/result`: the finished file, streamed from the jobs bucket. Logic: src/lib/server-tools/jobs.ts. */
import { jobsOr, respond } from "@/lib/server-tools/job-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const jobs = jobsOr(request);
  return jobs instanceof Response ? jobs : respond(await jobs.result((await params).id));
}
