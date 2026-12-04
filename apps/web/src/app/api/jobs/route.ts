/** `POST /api/jobs`: a new server job (docs/specs/f14-word-to-pdf.md §3). The logic is in src/lib/server-tools/jobs.ts. */
import { forbidden, jobsOr, ownOrigin, readSmallJson, respond } from "@/lib/server-tools/job-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = ownOrigin(request);
  if (!origin) return forbidden();
  const jobs = jobsOr(request);
  if (jobs instanceof Response) return jobs;
  // Not JSON, or too large to be ours: `create` answers 400 for a body it cannot use.
  return respond(await jobs.create(await readSmallJson(request), origin));
}
