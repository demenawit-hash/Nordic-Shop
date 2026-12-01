import type { OrderStatus, ShipmentStatus } from "@/server/db/schema";

/** Allowed order status transitions. Anything else is rejected. */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ["paid", "cancelled", "on_hold"],
  paid: ["approved", "on_hold", "refunded"],
  approved: ["printing", "on_hold", "refunded"],
  printing: ["ready", "on_hold", "refunded"],
  ready: ["delivered", "on_hold", "refunded"],
  delivered: ["refunded"],
  on_hold: ["paid", "approved", "printing", "cancelled", "refunded"],
  cancelled: [],
  refunded: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus) {
  return ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export class InvalidTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Invalid order transition ${from} → ${to}`);
    this.name = "InvalidTransitionError";
  }
}

export function assertTransition(from: OrderStatus, to: OrderStatus) {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

export type AdminOrderAction = "approve" | "start_printing" | "mark_ready" | "out_for_delivery" | "mark_delivered" | "hold" | "release" | "cancel" | "mark_refunded";

/** Admin actions → target order status (+ shipment status). */
export const ADMIN_ACTIONS: Record<AdminOrderAction, { to?: OrderStatus; shipment?: ShipmentStatus; label: string }> = {
  approve: { to: "approved", label: "Approve artwork" },
  start_printing: { to: "printing", label: "Mark printing" },
  mark_ready: { to: "ready", shipment: "ready", label: "Mark ready" },
  out_for_delivery: { shipment: "out_for_delivery", label: "Out for delivery" },
  mark_delivered: { to: "delivered", shipment: "delivered", label: "Mark delivered" },
  hold: { to: "on_hold", label: "Put on hold" },
  release: { to: "paid", label: "Release hold" },
  cancel: { to: "cancelled", label: "Cancel order" },
  mark_refunded: { to: "refunded", label: "Mark refunded" },
};

export function availableActions(status: OrderStatus, shipment: ShipmentStatus | null, deliveryMethod: string): AdminOrderAction[] {
  const list: AdminOrderAction[] = [];
  for (const [action, def] of Object.entries(ADMIN_ACTIONS) as [AdminOrderAction, (typeof ADMIN_ACTIONS)[AdminOrderAction]][]) {
    if (action === "out_for_delivery") {
      if (status === "ready" && deliveryMethod !== "pickup" && shipment === "ready") list.push(action);
      continue;
    }
    if (action === "release" && status !== "on_hold") continue;
    if (def.to && canTransition(status, def.to)) list.push(action);
  }
  return list;
}
