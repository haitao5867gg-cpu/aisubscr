import type { Prisma } from "@prisma/client";
import { sellAccountStock } from "./account-stock";
import { writeAudit } from "./audit";
import { cloudflareEmailRouting, EmailRouteConflict, type EmailRouting } from "./cloudflare-email-routing";
import { prisma } from "./db";
import { emailHandoffScope, type EmailHandoffConfig, type EmailHandoffScope } from "./email-handoff-config";
import { isStaging } from "./site";

type Reader = Prisma.TransactionClient | typeof prisma;
type PaidPilot = {
  orderId: string;
  userId: string;
  buyer: string;
  planName: string;
};

async function paidPilot(
  db: Reader,
  config: EmailHandoffScope,
  stockStatus: "IN_STOCK" | "SOLD" = "IN_STOCK",
): Promise<PaidPilot | null> {
  const account = await db.aiAccount.findFirst({
    where: {
      id: config.accountId, accountRefKey: config.alias, stockStatus,
      ...(stockStatus === "IN_STOCK" && { checkStatus: "ACTIVE", checkedAt: { not: null } }),
    },
    select: {
      orderItem: {
        select: {
          quantity: true, usesAccountStock: true, productName: true,
          order: {
            select: {
              id: true, userId: true, status: true, salesMode: true, paymentProvider: true, paidAt: true,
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
    order.status !== "PAID" || order.salesMode !== "DEMO" || order.paymentProvider !== "MOCK" || !order.paidAt ||
    order.user.email.toLowerCase() !== config.buyer || !order.delivery ||
    Boolean(order.delivery.publishedAt) !== (stockStatus === "SOLD")) return null;
  return { orderId: order.id, userId: order.userId, buyer: order.user.email, planName: item.productName };
}

async function completeEmailOrder(tx: Prisma.TransactionClient, pilot: PaidPilot) {
  const updated = await tx.order.updateMany({
    where: { id: pilot.orderId, userId: pilot.userId, status: "PAID", salesMode: "DEMO", paymentProvider: "MOCK" },
    data: { status: "COMPLETED" },
  });
  if (updated.count !== 1) throw new EmailRouteConflict("EMAIL_HANDOFF_ORDER_CHANGED");
  await writeAudit(tx, {
    actorId: pilot.userId, actorEmail: pilot.buyer, action: "order.email_handoff_complete",
    targetType: "order", targetId: pilot.orderId,
    note: "系统核实 Cloudflare 收件邮箱验证和转发规则后自动完成订单。",
    before: { status: "PAID" }, after: { status: "COMPLETED" },
  });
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
  status: "PREPARING" | "VERIFYING" | "SWITCHING" | "DELIVERED" | "ATTENTION" | "COMPLETED";
  recipient: string;
  loginEmail?: string;
};

export async function readEmailHandoff(orderId: string, userId: string): Promise<EmailHandoffView | null> {
  if (!isStaging()) return null;
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId, status: { in: ["PAID", "COMPLETED"] }, salesMode: "DEMO", paymentProvider: "MOCK" },
    select: {
      status: true,
      delivery: { select: { publishedAt: true } },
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
        status: order.status === "COMPLETED" ? "COMPLETED" : "DELIVERED",
        recipient, loginEmail: handoff.aiAccount.accountRef,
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
    const existing = await tx.orderEmailHandoff.findUnique({ where: { aiAccountId: config.accountId } });
    if (existing?.status === "ATTENTION") return null;
    const pilot = await paidPilot(tx, config, existing?.status === "DELIVERED" ? "SOLD" : "IN_STOCK");
    if (!pilot) return null;
    const handoff = existing ?? await tx.orderEmailHandoff.upsert({
      where: { orderId: pilot.orderId },
      create: { orderId: pilot.orderId, aiAccountId: config.accountId, recipient: config.recipient },
      update: {},
    });
    return { pilot, handoff };
  });
  if (!job) return "idle";

  const { pilot, handoff } = job;
  const { orderId } = pilot;
  const alreadyPublished = handoff.status === "DELIVERED";
  try {
    if (handoff.orderId !== orderId || handoff.aiAccountId !== config.accountId || handoff.recipient !== config.recipient) {
      throw new EmailRouteConflict("EMAIL_HANDOFF_SCOPE_CHANGED");
    }
    const target = await routing.readTarget();
    if ((target === config.recipient && !handoff.switchStartedAt) ||
      (alreadyPublished && (target !== config.recipient || !handoff.deliveredAt || !handoff.destinationId))) {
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
    if (!destination.verified) {
      if (alreadyPublished) throw new EmailRouteConflict("EMAIL_DESTINATION_UNVERIFIED");
      return "verification";
    }

    if (alreadyPublished) {
      const completed = await prisma.$transaction(async (tx) => {
        if ((await paidPilot(tx, config, "SOLD"))?.orderId !== orderId) return false;
        const receipt = await tx.orderEmailHandoff.updateMany({
          where: {
            orderId, aiAccountId: config.accountId, status: "DELIVERED",
            recipient: config.recipient, destinationId: handoff.destinationId, deliveredAt: { not: null },
          },
          data: { issue: null },
        });
        if (receipt.count !== 1) return false;
        await completeEmailOrder(tx, pilot);
        return true;
      });
      return completed ? "completed" : "idle";
    }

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
      await completeEmailOrder(tx, pilot);
    });
    return "completed";
  } catch (error) {
    const conflict = error instanceof EmailRouteConflict ||
      (error instanceof Error && error.message === "ACCOUNT_UNAVAILABLE");
    await prisma.orderEmailHandoff.updateMany({
      where: { orderId, status: { in: ["VERIFYING", "SWITCHING", "DELIVERED"] }, order: { status: "PAID" } },
      data: conflict ? { status: "ATTENTION", issue: "scope_conflict" } : { issue: "retrying" },
    });
    return conflict ? "attention" : "retry";
  }
}
