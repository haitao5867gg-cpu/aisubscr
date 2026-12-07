import type { Prisma } from "@prisma/client";
import { prisma } from "./db";

function verifiedAccount(now: Date): Prisma.AiAccountWhereInput {
  const hours = Number(process.env.AISUBSCR_ACCOUNT_CHECK_MAX_AGE_HOURS);
  const cutoff = Number.isFinite(hours) && hours > 0 ? new Date(now.getTime() - hours * 3_600_000) : null;
  return { stockStatus: "IN_STOCK", checkStatus: "ACTIVE", checkedAt: cutoff ? { gte: cutoff } : { not: null } };
}

function availableAccounts(now: Date): Prisma.AiAccountWhereInput {
  return { ...verifiedAccount(now), orderItemId: null };
}

export async function accountStockForProducts<T extends { id: string; stock: number | null; usesAccountStock: boolean }>(
  products: T[],
): Promise<T[]> {
  const trackedIds = products.filter((product) => product.usesAccountStock).map((product) => product.id);
  if (!trackedIds.length) return products;
  const counts = await prisma.aiAccount.groupBy({
    by: ["productId"],
    where: { ...availableAccounts(new Date()), productId: { in: trackedIds } },
    _count: { _all: true },
  });
  const stock = new Map(counts.map((entry) => [entry.productId, entry._count._all]));
  return products.map((product) => product.usesAccountStock ? { ...product, stock: stock.get(product.id) ?? 0 } : product);
}

export async function reserveAccountStock(
  tx: Prisma.TransactionClient,
  item: { id: string; productId: string; quantity: number },
  now: Date,
  excludedAccountId?: string,
) {
  const where = {
    ...availableAccounts(now),
    productId: item.productId,
    ...(excludedAccountId && { id: { not: excludedAccountId } }),
  };
  const candidates = await tx.aiAccount.findMany({
    where,
    select: { id: true },
    take: item.quantity,
    orderBy: [{ checkedAt: "desc" }, { id: "asc" }],
  });
  if (candidates.length !== item.quantity) throw new Error("OUT_OF_STOCK");
  const claimed = await tx.aiAccount.updateMany({
    where: { ...where, id: { in: candidates.map((account) => account.id) } },
    data: { orderItemId: item.id, stockChangedAt: now },
  });
  if (claimed.count !== item.quantity) throw new Error("OUT_OF_STOCK");
}

export function releaseAccountStock(tx: Prisma.TransactionClient, orderId: string) {
  return tx.aiAccount.updateMany({
    where: { orderItem: { is: { orderId } }, stockStatus: "IN_STOCK" },
    data: { orderItemId: null, stockChangedAt: new Date() },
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
