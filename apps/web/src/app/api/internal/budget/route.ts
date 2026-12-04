/**
 * Where Pub/Sub delivers the budget topic (backlog Q3): stores the latest reading of the month's
 * spend, which the server tools' gate reads (src/lib/server-tools). Answers only on Cloud Run, and only
 * to a delivery signed for this environment by the push service account (infra/main.tf).
 *
 * Status codes are Pub/Sub's contract: 2xx acknowledges, anything else is delivered again.
 */
import { cloudEnv, serverTools } from "@/lib/server-tools";
import { isNewer, parseBudgetMessage } from "@/lib/server-tools/budget";
import { projectId } from "@/lib/server-tools/firestore-store";
import { googleKeys, verifyPushToken } from "@/lib/server-tools/push-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const keys = googleKeys();

export async function POST(request: Request) {
  const env = cloudEnv();
  if (!env) return new Response("Not found", { status: 404 });
  const project = await projectId();
  const signed = await verifyPushToken(request.headers.get("authorization"), { audience: `instapdf-budget-${env}`, email: `budget-push@${project}.iam.gserviceaccount.com` }, keys);
  if (!signed) return new Response("Forbidden", { status: 403 });

  let body: { message?: unknown; subscription?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return new Response(null, { status: 204 });
  }
  const now = new Date();
  const reading = body.subscription === `projects/${project}/subscriptions/budget-web-${env}` ? parseBudgetMessage(body.message, now) : null;
  if (!reading) {
    // Signed, but not a budget reading: a retry would bring the same bytes, so it is acknowledged and dropped.
    console.warn("server-tools: a budget delivery could not be read and was dropped");
    return new Response(null, { status: 204 });
  }
  const { store, gate } = serverTools();
  // A store failure throws: the 500 makes Pub/Sub deliver the reading again.
  if (isNewer(reading, await store.readBudget())) {
    await store.writeBudget(reading);
    gate.forget();
    console.log(`server-tools: budget reading stored, ${Math.round((reading.costAmount / reading.budgetAmount) * 100)}% of the month's budget`);
  }
  return new Response(null, { status: 204 });
}
