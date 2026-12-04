/** `POST /api/jobs`: a new server job (docs/specs/f14-word-to-pdf.md §3). The logic is in src/lib/server-tools/jobs.ts. */
import { forbidden, jobsFor, ownOrigin, pausedResponse, respond } from "@/lib/server-tools/job-api";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The request is a few names and numbers; anything larger is not ours. */
const MAX_BODY = 4096;

export async function POST(request: Request) {
  const origin = ownOrigin(request);
  if (!origin) return forbidden();
  const jobs = jobsFor(request);
  if (!jobs) return pausedResponse();
  let body: unknown = null;
  try {
    const text = await request.text();
    if (text.length <= MAX_BODY) body = JSON.parse(text);
  } catch {
    // Not JSON: `create` answers 400 for a body it cannot use.
  }
  return respond(await jobs.create(body, origin));
}
