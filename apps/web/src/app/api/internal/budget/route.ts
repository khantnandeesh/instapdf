/**
 * Where Pub/Sub delivers the budget topic (backlog Q3): stores the latest reading of the month's
 * spend, which the server tools' gate reads. Answers only on Cloud Run, and only to a delivery signed
 * for this environment by the push service account (infra/main.tf). The logic is in
 * src/lib/server-tools/budget-delivery.ts.
 */
import { serverTools } from "@/lib/server-tools";
import { handleBudgetDelivery } from "@/lib/server-tools/budget-delivery";
import { projectId } from "@/lib/server-tools/firestore-store";
import { googleKeys, verifyPushToken } from "@/lib/server-tools/push-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const keys = googleKeys();

export async function POST(request: Request) {
  const { mode, store, gate } = serverTools();
  if (mode.kind === "dev") return new Response("Not found", { status: 404 });
  // A production server that does not know its environment: the reading must not be lost, so Pub/Sub is
  // told to bring it again (it keeps trying for a day) while someone puts APP_ENV back.
  if (mode.kind === "closed") return new Response("Service unavailable", { status: 503 });
  return handleBudgetDelivery(request, { env: mode.env, project: await projectId(), signed: (authorization, expect) => verifyPushToken(authorization, expect, keys), store, forget: gate.forget });
}
