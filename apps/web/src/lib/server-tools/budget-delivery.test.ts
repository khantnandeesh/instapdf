import { describe, expect, it, vi } from "vitest";
import { handleBudgetDelivery, pushNames } from "./budget-delivery";
import { memoryStore } from "./store";

const now = new Date("2026-12-04T12:00:00Z");
const SUB = "projects/p/subscriptions/budget-web-staging";
const notification = (costAmount: number) => ({ budgetDisplayName: "b", costAmount, costIntervalStart: "2026-12-01T08:00:00Z", budgetAmount: 1000, budgetAmountType: "SPECIFIED_AMOUNT", currencyCode: "INR" });
const push = (costAmount: number, publishTime = "2026-12-04T11:00:00Z", subscription = SUB) => ({ subscription, message: { data: Buffer.from(JSON.stringify(notification(costAmount))).toString("base64"), publishTime, messageId: "1" } });
const request = (body: unknown, authorization = "Bearer good") => new Request("https://web/api/internal/budget", { method: "POST", headers: { authorization }, body: typeof body === "string" ? body : JSON.stringify(body) });

function setup() {
  const store = memoryStore();
  const forget = vi.fn();
  const signed = vi.fn(async (authorization: string | null) => authorization === "Bearer good");
  const log = vi.fn();
  return { store, forget, signed, deps: { env: "staging" as const, project: "p", signed, store, forget, now, log } };
}

describe("handleBudgetDelivery (Q3 AC-1717)", () => {
  it("the names agree with infra/main.tf", () => {
    expect(pushNames("prod", "my-project")).toEqual({ audience: "instapdf-budget-prod", email: "budget-push@my-project.iam.gserviceaccount.com", subscription: "projects/my-project/subscriptions/budget-web-prod" });
  });

  it("refuses an unsigned delivery with 403 and stores nothing", async () => {
    const s = setup();
    expect((await handleBudgetDelivery(request(push(950), "Bearer forged"), s.deps)).status).toBe(403);
    expect((await handleBudgetDelivery(new Request("https://web/api/internal/budget", { method: "POST", body: "{}" }), s.deps)).status).toBe(403);
    expect(await s.store.readBudget()).toBeNull();
    // The signature is asked for this environment's audience and the push account.
    expect(s.signed).toHaveBeenCalledWith("Bearer forged", { audience: "instapdf-budget-staging", email: "budget-push@p.iam.gserviceaccount.com" });
  });

  it("stores a signed reading, acknowledges it and makes the gate read it at once", async () => {
    const s = setup();
    expect((await handleBudgetDelivery(request(push(950)), s.deps)).status).toBe(204);
    expect(await s.store.readBudget()).toMatchObject({ costAmount: 950, budgetAmount: 1000, publishTime: "2026-12-04T11:00:00.000Z", receivedAt: now.toISOString() });
    expect(s.forget).toHaveBeenCalledTimes(1);
  });

  it("an older or repeated delivery is acknowledged and changes nothing", async () => {
    const s = setup();
    await handleBudgetDelivery(request(push(950, "2026-12-04T11:00:00Z")), s.deps);
    expect((await handleBudgetDelivery(request(push(100, "2026-12-04T09:00:00Z")), s.deps)).status).toBe(204);
    expect((await handleBudgetDelivery(request(push(100, "2026-12-04T11:00:00Z")), s.deps)).status).toBe(204);
    expect(await s.store.readBudget()).toMatchObject({ costAmount: 950 });
    expect(s.forget).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["another subscription's delivery (prod's on staging)", push(950, "2026-12-04T11:00:00Z", "projects/p/subscriptions/budget-web-prod")],
    ["a body that is not JSON", "not json"],
    ["JSON null", "null"],
    ["a message that is not a budget reading", { subscription: SUB, message: { data: Buffer.from("hello").toString("base64"), publishTime: "2026-12-04T11:00:00Z" } }],
  ])("drops %s: acknowledged, nothing stored", async (_name, body) => {
    const s = setup();
    expect((await handleBudgetDelivery(request(body), s.deps)).status).toBe(204);
    expect(await s.store.readBudget()).toBeNull();
    expect(s.forget).not.toHaveBeenCalled();
  });

  it("a store failure is not acknowledged, so Pub/Sub delivers the reading again", async () => {
    const s = setup();
    s.store.writeBudgetIfNewer = async () => {
      throw new Error("firestore down");
    };
    await expect(handleBudgetDelivery(request(push(950)), s.deps)).rejects.toThrow("firestore down");
  });
});
