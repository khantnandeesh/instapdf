/**
 * One delivery of the budget topic, from Pub/Sub's push to the stored reading. The route
 * (`app/api/internal/budget`) only supplies the real parts; everything that decides is here.
 *
 * Status codes are Pub/Sub's contract: 2xx acknowledges, anything else is delivered again.
 */
import { parseBudgetMessage } from "./budget";
import type { PushExpectation } from "./push-auth";
import type { ServerToolsStore } from "./store";

export type DeliveryDeps = {
  env: "staging" | "prod";
  project: string;
  /** True for a delivery Google signed for `expect`. */
  signed: (authorization: string | null, expect: PushExpectation) => Promise<boolean>;
  store: ServerToolsStore;
  /** Makes the gate read the new reading at once. */
  forget: () => void;
  now?: Date;
  log?: (line: string) => void;
};

/** The names the web service and infra/main.tf agree on. */
export const pushNames = (env: string, project: string) => ({
  audience: `instapdf-budget-${env}`,
  email: `budget-push@${project}.iam.gserviceaccount.com`,
  subscription: `projects/${project}/subscriptions/budget-web-${env}`,
});

export async function handleBudgetDelivery(request: Request, { env, project, signed, store, forget, now = new Date(), log = console.log }: DeliveryDeps): Promise<Response> {
  const names = pushNames(env, project);
  if (!(await signed(request.headers.get("authorization"), { audience: names.audience, email: names.email }))) return new Response("Forbidden", { status: 403 });

  let body: { message?: unknown; subscription?: unknown } | null;
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = null;
  }
  const reading = body && typeof body === "object" && body.subscription === names.subscription ? parseBudgetMessage(body.message, now) : null;
  if (!reading) {
    // Signed, but not a budget reading: a retry would bring the same bytes, so it is acknowledged and dropped.
    log("server-tools: a budget delivery could not be read and was dropped");
    return new Response(null, { status: 204 });
  }
  // A store failure throws: the 500 makes Pub/Sub deliver the reading again.
  if (await store.writeBudgetIfNewer(reading)) {
    forget();
    log(`server-tools: budget reading stored, ${Math.round((reading.costAmount / reading.budgetAmount) * 100)}% of the month's budget`);
  }
  return new Response(null, { status: 204 });
}
