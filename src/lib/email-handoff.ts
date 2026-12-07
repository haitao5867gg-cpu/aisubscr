import type { Prisma } from "@prisma/client";
import { sellAccountStock } from "./account-stock";
import { writeAudit } from "./audit";
import { cloudflareEmailRouting, EmailRouteConflict, type EmailRouting } from "./cloudflare-email-routing";
import { prisma } from "./db";
import { emailHandoffScope, type EmailHandoffConfig, type EmailHandoffScope } from "./email-handoff-config";
import { isStaging } from "./site";

type Reader = Prisma.TransactionClient | typeof prisma;

async function paidPilot(db: Reader, config: EmailHandoffScope) {
  const account = await db.aiAccount.findFirst({
    where: {
      id: config.accountId, accountRefKey: config.alias, stockStatus: "IN_STOCK", checkStatus: "ACTIVE",
      checkedAt: { not: null },
    },
    select: {
      orderItem: {
        select: {
          quantity: true, usesAccountStock: true, productName: true,
          order: {
            select: {
              id: true, userId: true, status: true, salesMode: true, paymentProvider: true,
              user: { select: { email: true } },
              delivery: { select: { publishedAt: true } },
              _count: { select: { items: true } },
            },
          },
        },
      },
    },
  });
  const item = account?.orderItem;
  const order = item?.order;
  if (!item?.usesAccountStock || item.quantity !== 1 || !order || order._count.items !== 1 ||
    order.status !== "PAID" || order.salesMode !== "DEMO" || order.paymentProvider !== "MOCK" ||
    order.user.email.toLowerCase() !== config.buyer || !order.delivery || order.delivery.publishedAt) return null;
  return { orderId: order.id, userId: order.userId, buyer: order.user.email, planName: item.productName };
}

export async function isEmailHandoffOrder(db: Reader, orderId: string) {
  if (!isStaging()) return false;
  if (await db.orderEmailHandoff.findUnique({ where: { orderId }, select: { orderId: true } })) return true;
  const config = emailHandoffScope();
  if (!config) return false;
  return Boolean(await db.aiAccount.findFirst({
    where: { id: config.accountId, accountRefKey: config.alias, orderItem: { is: { orderId } } },
    select: { id: true },
  }));
}

export type EmailHandoffView = {
  status: "PREPARING" | "VERIFYING" | "SWITCHING" | "DELIVERED" | "ATTENTION" | "CONFIRMED";
  recipient: string;
  loginEmail?: string;
  version?: number;
};

export async function readEmailHandoff(orderId: string, userId: string): Promise<EmailHandoffView | null> {
  if (!isStaging()) return null;
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId, status: { in: ["PAID", "COMPLETED"] }, salesMode: "DEMO", paymentProvider: "MOCK" },
    select: {
      status: true,
      delivery: { select: { version: true, publishedAt: true } },
      emailHandoff: {
        select: { recipient: true, status: true, destinationId: true, aiAccount: { select: { accountRef: true } } },
      },
    },
  });
  if (!order) return null;
  const handoff = order.emailHandoff;
  if (handoff) {
    const { recipient } = handoff;
    if (handoff.status === "DELIVERED" && order.delivery?.publishedAt) {
      return {
        status: order.status === "COMPLETED" ? "CONFIRMED" : "DELIVERED",
        recipient, loginEmail: handoff.aiAccount.accountRef, version: order.delivery.version,
      };
    }
    if (handoff.status === "VERIFYING") return { status: handoff.destinationId ? "VERIFYING" : "PREPARING", recipient };
    if (handoff.status === "SWITCHING") return { status: "SWITCHING", recipient };
    return { status: "ATTENTION", recipient };
  }
  const config = emailHandoffScope();
  if (!config) return null;
  const pilot = await paidPilot(prisma, config);
  return pilot?.orderId === orderId ? { status: "PREPARING", recipient: config.recipient } : null;
}

export async function advanceEmailHandoff(
  config: EmailHandoffConfig,
  routing: EmailRouting = cloudflareEmailRouting(config),
) {
  const job = await prisma.$transaction(async (tx) => {
    const pilot = await paidPilot(tx, config);
    if (!pilot) return null;
    const handoff = await tx.orderEmailHandoff.upsert({
      where: { orderId: pilot.orderId },
      create: { orderId: pilot.orderId, aiAccountId: config.accountId, recipient: config.recipient },
      update: {},
    });
    return { pilot, handoff };
  });
  if (!job || job.handoff.status === "DELIVERED" || job.handoff.status === "ATTENTION") return "idle";

  const { pilot, handoff } = job;
  const { orderId } = pilot;
  try {
    if (handoff.aiAccountId !== config.accountId || handoff.recipient !== config.recipient ||
      (await routing.readTarget() === config.recipient && !handoff.switchStartedAt)) {
      throw new EmailRouteConflict("EMAIL_HANDOFF_SCOPE_CHANGED");
    }
    if (!handoff.destinationId) {
      const destination = await routing.findOrAddDestination();
      if (destination.email.toLowerCase() !== config.recipient) throw new EmailRouteConflict("EMAIL_DESTINATION_CONFLICT");
      await prisma.orderEmailHandoff.updateMany({
        where: { orderId, status: "VERIFYING", destinationId: null },
        data: { destinationId: destination.id, issue: null },
      });
      return "verification";
    }

    const destination = await routing.readDestination(handoff.destinationId);
    if (destination.email.toLowerCase() !== config.recipient) throw new EmailRouteConflict("EMAIL_DESTINATION_CONFLICT");
    if (!destination.verified) return "verification";

    const maySwitch = await prisma.$transaction(async (tx) => {
      if ((await paidPilot(tx, config))?.orderId !== orderId) return false;
      if (handoff.status === "SWITCHING") return true;
      const claimed = await tx.orderEmailHandoff.updateMany({
        where: { orderId, status: "VERIFYING", destinationId: handoff.destinationId },
        data: { status: "SWITCHING", switchStartedAt: new Date(), issue: null },
      });
      return claimed.count === 1;
    });
    if (!maySwitch) return "idle";
    await routing.switchToRecipient();

    await prisma.$transaction(async (tx) => {
      if ((await paidPilot(tx, config))?.orderId !== orderId) throw new EmailRouteConflict("EMAIL_HANDOFF_ORDER_CHANGED");
      const now = new Date();
      await sellAccountStock(tx, orderId, now);
      const published = await tx.orderDelivery.updateMany({
        where: { orderId, publishedAt: null },
        data: {
          planName: pilot.planName,
          instructions: null,
          publishedAt: now,
          version: { increment: 1 },
        },
      });
      if (published.count !== 1) throw new EmailRouteConflict("EMAIL_HANDOFF_ORDER_CHANGED");
      await tx.orderEmailHandoff.update({
        where: { orderId, status: "SWITCHING" },
        data: { status: "DELIVERED", deliveredAt: now, issue: null },
      });
      await writeAudit(tx, {
        actorId: pilot.userId, actorEmail: pilot.buyer, action: "order.email_handoff",
        targetType: "order", targetId: orderId, after: { status: "DELIVERED", publishedAt: now },
      });
    });
    return "delivered";
  } catch (error) {
    const conflict = error instanceof EmailRouteConflict ||
      (error instanceof Error && error.message === "ACCOUNT_UNAVAILABLE");
    await prisma.orderEmailHandoff.updateMany({
      where: { orderId, status: { in: ["VERIFYING", "SWITCHING"] } },
      data: conflict ? { status: "ATTENTION", issue: "scope_conflict" } : { issue: "retrying" },
    });
    return conflict ? "attention" : "retry";
  }
}
