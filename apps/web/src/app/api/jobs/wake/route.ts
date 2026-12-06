/**
 * `POST /api/jobs/wake`: a file is on its way, so start the worker now (docs/specs/f14-word-to-pdf.md §4).
 * The body may say `{ "target": "render" }` (the address dialog opened: start the service that loads web pages too,
 * docs/specs/f14-html-to-pdf.md §3.2); that one word is all that is read, and nothing of the visitor's is passed on. The logic and its limits: src/lib/server-tools/wake.ts.
 */
import { forbidden, ownOrigin } from "@/lib/server-tools/job-api";
import { wakeFor, wakeResponse } from "@/lib/server-tools/wake";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  return ownOrigin(request) ? wakeResponse(await wakeFor(request)) : forbidden();
}
