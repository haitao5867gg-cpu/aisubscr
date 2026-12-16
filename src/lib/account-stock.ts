import type { Prisma } from "@prisma/client";
import { isStaging } from "./site";
import { prisma } from "./db";

function verifiedAccount(now: Date): Prisma.AiAccountWhereInput {
  const hours = Number(process.env.AISUBSCR_ACCOUNT_CHECK_MAX_AGE_HOURS);
  const cutoff = Number.isFinite(hours) && hours > 0 ? new Date(now.getTime() - hours * 3_600_000) : null;
  return {
    ...(isStaging()
      ? {
          OR: [
            { mailboxId: null },
            { mailbox: { is: { health: "ACTIVE", archived: false, deliveredAt: null, registering: false } } },
          ],
        }
      : {}),
    stockStatus: "IN_STOCK",
    checkStatus: "ACTIVE",
    checkedAt: cutoff ? { gte: cutoff } : { not: null },
  };
}

function availableAccounts(now: Date, ownerId?: string): Prisma.AiAccountWhereInput {
  return {
    ...verifiedAccount(now),
    orderItemId: null,
    ...(isStaging()
      ? {
          AND: [
            {
              OR: [
                { mailboxId: null },
                {
                  mailbox: {
                    is: {
                      ownerId: ownerId ?? null,
                      accounts: { none: { stockStatus: "SOLD", orderItemId: null } },
                    },
                  },
                },
              ],
            },
          ],
        }
      : {}),
  };
}

export async function accountStockForProducts<
  T extends { id: string; stock: number | null; usesAccountStock: boolean },
>(products: T[]): Promise<T[]> {
  const trackedIds = products.filter((product) => product.usesAccountStock).map((product) => product.id);
  if (!trackedIds.length) return products;
  const counts = await prisma.aiAccount.groupBy({
    by: ["productId"],
    where: { ...availableAccounts(new Date()), productId: { in: trackedIds } },
    _count: { _all: true },
  });
  const stock = new Map(counts.map((entry) => [entry.productId, entry._count._all]));
  return products.map((product) =>
    product.usesAccountStock ? { ...product, stock: stock.get(product.id) ?? 0 } : product,
  );
}

export async function reserveAccountStock(
  tx: Prisma.TransactionClient,
  item: { id: string; productId: string; quantity: number },
  now: Date,
  excludedAccountId?: string,
) {
  const userId = isStaging()
    ? (
        await tx.orderItem.findUniqueOrThrow({
          where: { id: item.id },
          select: { order: { select: { userId: true } } },
        })
      ).order.userId
    : undefined;
  const owned = userId
    ? await tx.mailbox.findUnique({ where: { ownerId: userId }, select: { id: true } })
    : null;
  const where = {
    ...availableAccounts(now, owned ? userId : undefined),
    productId: item.productId,
    ...(excludedAccountId && { id: { not: excludedAccountId } }),
  };
  const candidates = await tx.aiAccount.findMany({
    where,
    select: { id: true, mailboxId: true },
    take: item.quantity,
    orderBy: [{ checkedAt: "desc" }, { id: "asc" }],
  });
  if (candidates.length !== item.quantity) throw new Error("OUT_OF_STOCK");
  const claimed = await tx.aiAccount.updateMany({
    where: { ...where, id: { in: candidates.map((account) => account.id) } },
    data: { orderItemId: item.id, stockChangedAt: now },
  });
  if (claimed.count !== item.quantity) throw new Error("OUT_OF_STOCK");
  const ids = new Set(candidates.flatMap((a) => (a.mailboxId ? [a.mailboxId] : [])));
  if (userId && ids.size > 1) throw new Error("OUT_OF_STOCK");
  if (userId)
    for (const id of ids) {
      const locked = await tx.mailbox.updateMany({
        where: { id, ownerId: owned ? userId : null },
        data: { ownerId: userId },
      });
      if (!locked.count) throw new Error("OUT_OF_STOCK");
      await logLock(
        tx,
        id,
        (await tx.orderItem.findUniqueOrThrow({ where: { id: item.id } })).orderId,
        "reserve",
      );
    }
}

export async function releaseAccountStock(tx: Prisma.TransactionClient, orderId: string) {
  const ids = isStaging()
    ? await tx.aiAccount.findMany({
        where: { orderItem: { is: { orderId } }, mailboxId: { not: null } },
        select: { mailboxId: true },
      })
    : [];
  const released = await tx.aiAccount.updateMany({
    where: { orderItem: { is: { orderId } }, stockStatus: "IN_STOCK" },
    data: { orderItemId: null, stockChangedAt: new Date() },
  });
  for (const { mailboxId } of ids)
    if (mailboxId) {
      const unlocked = await tx.mailbox.updateMany({
        where: { id: mailboxId, deliveredAt: null, accounts: { none: { orderItemId: { not: null } } } },
        data: { ownerId: null },
      });
      if (unlocked.count) await logLock(tx, mailboxId, orderId, "release");
    }
  return released;
}
async function logLock(tx: Prisma.TransactionClient, id: string, orderId: string, action: string) {
  const { user } = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { user: { select: { id: true, email: true } } },
  });
  await tx.auditLog.create({
    data: {
      targetType: "mailbox",
      targetId: id,
      actorId: user.id,
      actorEmail: user.email,
      action: "mailbox." + action,
      note: orderId,
    },
  });
}

export async function sellAccountStock(tx: Prisma.TransactionClient, orderId: string, now: Date) {
  const lines = await tx.orderItem.findMany({
    where: { orderId, usesAccountStock: true },
    select: { id: true, productId: true, quantity: true },
  });
  for (const line of lines) {
    const sold = await tx.aiAccount.updateMany({
      where: { ...verifiedAccount(now), orderItemId: line.id, productId: line.productId },
      data: { stockStatus: "SOLD", stockChangedAt: now },
    });
    if (sold.count !== line.quantity) throw new Error("ACCOUNT_UNAVAILABLE");
  }
}
