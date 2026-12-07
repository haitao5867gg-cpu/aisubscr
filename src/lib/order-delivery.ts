import { Prisma, type OrderDelivery } from "@prisma/client";
import { z } from "zod";
import { sellAccountStock } from "./account-stock";
import { writeAudit, type AuditActor } from "./audit";
import { prisma } from "./db";
import { isEmailHandoffOrder } from "./email-handoff";

const version = z.number().int().min(0);
export const adminDeliveryInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("estimate"), version, estimatedAt: z.iso.datetime() }),
  z.object({
    action: z.literal("publish"),
    version,
    planName: z.string().trim().min(1).max(120),
    subscriptionEndsAt: z.iso.datetime().nullable(),
    instructions: z.string().trim().min(1).max(1500),
  }),
]);
export const customerDeliveryInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("demo") }),
  z.object({
    action: z.literal("confirm"),
    version,
    checks: z.object({ login: z.literal(true), plan: z.literal(true), use: z.literal(true) }),
  }),
]);

export class DeliveryError extends Error {
  constructor(readonly kind: "missing" | "invalid" | "conflict") {
    super("ORDER_DELIVERY_" + kind.toUpperCase());
  }
}

export function deliveryErrorKind(error: unknown) {
  if (error instanceof DeliveryError) return error.kind;
  if (error instanceof Error && error.message === "ACCOUNT_UNAVAILABLE") return "stock";
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2028", "P2034"].includes(error.code)) {
    return "conflict";
  }
  return null;
}

function auditSnapshot(delivery: OrderDelivery | null) {
  if (!delivery) return null;
  return {
    estimatedAt: delivery.estimatedAt,
    publishedAt: delivery.publishedAt,
    subscriptionEndsAt: delivery.subscriptionEndsAt,
    confirmedAt: delivery.confirmedAt,
    version: delivery.version,
  };
}

export function saveOrderDelivery(orderId: string, input: z.infer<typeof adminDeliveryInput>, actor: AuditActor) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true, delivery: true, items: { select: { isSubscription: true, accessDays: true } } },
    });
    if (!order) throw new DeliveryError("missing");
    const current = order.delivery;
    if (order.status !== "PAID" || current?.confirmedAt || (current?.version ?? 0) !== input.version) {
      throw new DeliveryError("conflict");
    }

    const now = new Date();
    let change: Omit<Prisma.OrderDeliveryUncheckedCreateInput, "orderId" | "version">;
    if (input.action === "estimate") {
      const estimatedAt = new Date(input.estimatedAt);
      if (current?.publishedAt) throw new DeliveryError("conflict");
      if (estimatedAt <= now) throw new DeliveryError("invalid");
      change = { estimatedAt };
    } else {
      const endsAt = input.subscriptionEndsAt ? new Date(input.subscriptionEndsAt) : null;
      if (endsAt ? endsAt <= now : order.items.some((item) => item.isSubscription || item.accessDays !== null)) throw new DeliveryError("invalid");
      if (!current?.publishedAt && await isEmailHandoffOrder(tx, orderId)) throw new DeliveryError("conflict");
      if (!current?.publishedAt) await sellAccountStock(tx, orderId, now);
      change = {
        planName: input.planName,
        subscriptionEndsAt: endsAt,
        instructions: input.instructions,
        publishedAt: current?.publishedAt ?? now,
      };
    }

    const delivery = current
      ? await tx.orderDelivery.update({
        where: { orderId, version: current.version },
        data: { ...change, version: { increment: 1 } },
      })
      : await tx.orderDelivery.create({ data: { orderId, ...change, version: 1 } });
    await writeAudit(tx, {
      ...actor,
      action: input.action === "estimate" ? "order.delivery_estimate" : "order.delivery_publish",
      targetType: "order",
      targetId: orderId,
      before: auditSnapshot(current),
      after: auditSnapshot(delivery),
    });
    return delivery;
  });
}

export function handleCustomerDelivery(
  orderId: string,
  userId: string,
  input: z.infer<typeof customerDeliveryInput>,
  actor: AuditActor,
  sample: { planName: string; instructions: string },
) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, userId },
      select: { status: true, paymentProvider: true, delivery: true },
    });
    if (!order) throw new DeliveryError("missing");
    const current = order.delivery;
    const now = new Date();

    if (input.action === "demo") {
      if (order.status !== "PAID" || order.paymentProvider !== "MOCK") throw new DeliveryError("conflict");
      if (current?.publishedAt) return;
      if (await isEmailHandoffOrder(tx, orderId)) throw new DeliveryError("conflict");
      await sellAccountStock(tx, orderId, now);
      const subscriptionEndsAt = new Date(now);
      subscriptionEndsAt.setUTCDate(subscriptionEndsAt.getUTCDate() + 30);
      const sampleDelivery = { ...sample, publishedAt: now, subscriptionEndsAt };
      await tx.orderDelivery.upsert({
        where: { orderId },
        create: { orderId, ...sampleDelivery, version: 1 },
        update: { ...sampleDelivery, version: { increment: 1 } },
      });
      return;
    }

    if (await isEmailHandoffOrder(tx, orderId)) throw new DeliveryError("conflict");
    if (order.status === "COMPLETED" && current?.confirmedAt) return;
    if (
      order.status !== "PAID" || !current?.publishedAt || current.confirmedAt ||
      current.version !== input.version || (current.subscriptionEndsAt && current.subscriptionEndsAt <= now)
    ) {
      throw new DeliveryError("conflict");
    }
    const updated = await tx.order.updateMany({
      where: { id: orderId, userId, status: "PAID" },
      data: { status: "COMPLETED" },
    });
    if (updated.count !== 1) throw new DeliveryError("conflict");
    const delivery = await tx.orderDelivery.update({
      where: { orderId, version: current.version, confirmedAt: null },
      data: { confirmedAt: now, version: { increment: 1 } },
    });
    await writeAudit(tx, {
      ...actor,
      action: "order.delivery_confirm",
      targetType: "order",
      targetId: orderId,
      after: auditSnapshot(delivery),
    });
  });
}
