import type { Prisma } from "@prisma/client";
import { aiAccountCheckStatus, aiAccountStockStatus, aiPlatformKey } from "./ai-accounts";
import { prisma } from "./db";
import { parseListPage } from "./list-page";
import { isStaging } from "./site";
import { ipSelect } from "./operations/registration";

const PAGE_SIZE = 25;

type PlatformSummary = {
  platform: string;
  IN_STOCK: number;
  SOLD: number;
  ACTIVE: number;
  BANNED: number;
  UNKNOWN: number;
  RESERVED: number;
};

export type AiAccountInventoryParams = Record<string, string | string[] | undefined>;

export async function readAdminAiAccountInventory(params: AiAccountInventoryParams) {
  const platform = typeof params.platform === "string" ? aiPlatformKey(params.platform.slice(0, 60)) : "";
  const reserved = params.stock === "RESERVED";
  const stock = aiAccountStockStatus.safeParse(params.stock);
  const status = aiAccountCheckStatus.safeParse(params.check);
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 180) : "";
  const staging = isStaging();
  const item = staging && typeof params.item === "string" ? params.item.slice(0, 80) : "";
  const where: Prisma.AiAccountWhereInput = {
    id: item || undefined,
    platformKey: platform || undefined,
    stockStatus: reserved ? "IN_STOCK" : stock.success ? stock.data : undefined,
    orderItemId: reserved ? { not: null } : stock.data === "IN_STOCK" ? null : undefined,
    checkStatus: status.success ? status.data : undefined,
    OR: query
      ? [
          { accountRef: { contains: query } },
          ...(staging
            ? [
                { registrationIp: { address: { contains: query.toLowerCase() } } },
                { paymentBinding: { paymentAccount: { emailKey: { contains: query.toLowerCase() } } } },
                { product: { name: { contains: query } } },
              ]
            : []),
        ]
      : undefined,
  };
  const [groups, reservedGroups, count, products] = await Promise.all([
    prisma.aiAccount.groupBy({
      by: ["platformKey", "platform", "stockStatus", "checkStatus"],
      where: { OR: [{ orderItemId: null }, { stockStatus: "SOLD" }] },
      _count: { _all: true },
      orderBy: [{ platformKey: "asc" }, { platform: "asc" }],
    }),
    prisma.aiAccount.groupBy({
      by: ["platformKey", "platform"],
      where: { stockStatus: "IN_STOCK", orderItemId: { not: null } },
      _count: { _all: true },
    }),
    prisma.aiAccount.count({ where }),
    prisma.product.findMany({
      where: { usesAccountStock: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const platforms = new Map<string, PlatformSummary>();
  for (const group of groups) {
    const current = platforms.get(group.platformKey) ?? {
      platform: group.platform,
      IN_STOCK: 0,
      SOLD: 0,
      ACTIVE: 0,
      BANNED: 0,
      UNKNOWN: 0,
      RESERVED: 0,
    };
    const stockStatus = aiAccountStockStatus.parse(group.stockStatus);
    current[stockStatus] += group._count._all;
    if (stockStatus === "IN_STOCK") {
      current[aiAccountCheckStatus.parse(group.checkStatus)] += group._count._all;
    }
    platforms.set(group.platformKey, current);
  }
  for (const group of reservedGroups) {
    const current = platforms.get(group.platformKey) ?? {
      platform: group.platform,
      IN_STOCK: 0,
      SOLD: 0,
      ACTIVE: 0,
      BANNED: 0,
      UNKNOWN: 0,
      RESERVED: 0,
    };
    current.RESERVED += group._count._all;
    platforms.set(group.platformKey, current);
  }
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Math.min(parseListPage(params.page), totalPages);
  const accounts = await prisma.aiAccount.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      mailboxId: true,
      id: true,
      platform: true,
      accountRef: true,
      productId: true,
      orderItemId: true,
      stockStatus: true,
      checkStatus: true,
      checkedAt: true,
      checkSource: true,
      product: { select: { name: true } },
      orderItem: { select: { orderId: true } },
    },
  });
  const profiles =
    staging && accounts.length > 0
      ? await prisma.aiAccount.findMany({
          where: { id: { in: accounts.map((account) => account.id) } },
          select: {
            id: true,
            updatedAt: true,
            subscriptionStartsOn: true,
            subscriptionEndsOn: true,
            registrationIp: { select: ipSelect },
            mailbox: {
              select: {
                health: true,
                registrationIp: { select: ipSelect },
                recoveryInbox: { select: { status: true, id: true } },
              },
            },
            paymentBinding: {
              select: {
                paymentAccount: {
                  select: {
                    id: true,
                    email: true,
                    provider: true,
                    status: true,
                    registrationIp: { select: ipSelect },
                    phoneLine: { select: { id: true, status: true, expiresOn: true } },
                  },
                },
              },
            },
          },
        })
      : [];
  const profileById = new Map(profiles.map((p) => [p.id, { ...p, updatedAt: p.updatedAt.toISOString() }]));

  function search(index: number) {
    const params = new URLSearchParams({ page: String(index) });
    if (platform) params.set("platform", platform);
    if (reserved) params.set("stock", "RESERVED");
    else if (stock.success) params.set("stock", stock.data);
    if (status.success) params.set("check", status.data);
    if (query) params.set("q", query);
    if (item) params.set("item", item);
    return params.toString();
  }

  return {
    staging,
    item,
    count,
    totalPages,
    platform,
    stockFilter: reserved ? "RESERVED" : stock.success ? stock.data : "",
    checkFilter: status.success ? status.data : "",
    query,
    platforms: [...platforms.entries()],
    products,
    accounts: accounts.map((account) => ({
      ...account,
      stockStatus: aiAccountStockStatus.parse(account.stockStatus),
      checkStatus: aiAccountCheckStatus.parse(account.checkStatus),
      checkedAt: account.checkedAt?.toISOString() ?? null,
      profile: profileById.get(account.id) ?? null,
      paymentAccount: profileById.get(account.id)?.paymentBinding?.paymentAccount ?? null,
    })),
    page,
    requestQuery: search(page),
    previousHref: page > 1 ? "/admin/ai-accounts?" + search(page - 1) : undefined,
    nextHref: page < totalPages ? "/admin/ai-accounts?" + search(page + 1) : undefined,
    mailboxOptions: isStaging()
      ? await prisma.mailbox.findMany({
          where: { health: "ACTIVE", ownerId: null, archived: false, deliveredAt: null },
          select: { email: true, accounts: { select: { mailboxService: true } } },
          orderBy: { email: "asc" },
        })
      : [],
    checkerEnabled: (process.env.AI_ACCOUNT_CHECK_TOKEN?.trim().length ?? 0) >= 32,
  };
}

export type AdminAiAccountInventoryData = Awaited<ReturnType<typeof readAdminAiAccountInventory>>;
