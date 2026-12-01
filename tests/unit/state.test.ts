import { describe, expect, it } from "vitest";
import { assertTransition, availableActions, canTransition } from "@/server/orders/state";

describe("order state machine", () => {
  it("allows the happy path", () => {
    const path = ["pending_payment", "paid", "approved", "printing", "ready", "delivered"] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i]!, path[i + 1]!)).toBe(true);
  });
  it("rejects skipping steps and leaving terminal states", () => {
    expect(canTransition("pending_payment", "approved")).toBe(false);
    expect(canTransition("paid", "delivered")).toBe(false);
    expect(canTransition("cancelled", "paid")).toBe(false);
    expect(canTransition("refunded", "paid")).toBe(false);
    expect(() => assertTransition("paid", "delivered")).toThrow(/paid → delivered/);
  });
  it("offers out-for-delivery only for delivery orders that are ready", () => {
    expect(availableActions("ready", "ready", "local_delivery")).toContain("out_for_delivery");
    expect(availableActions("ready", "ready", "pickup")).not.toContain("out_for_delivery");
    expect(availableActions("paid", "pending", "pickup")).toEqual(expect.arrayContaining(["approve", "hold", "mark_refunded"]));
    expect(availableActions("paid", "pending", "pickup")).not.toContain("release");
  });
});
