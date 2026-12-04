/**
 * Whether server tools are taking jobs right now, for a server tool's page to say so before a file is
 * picked. Says only what a visitor needs: no amounts, no cause beyond "the month's budget" or "paused".
 */
import { serverTools } from "@/lib/server-tools";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const state = await serverTools().gate.state();
  const body = state.available ? { available: true } : { available: false, reason: state.reason, resumesAt: state.resumesAt };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
