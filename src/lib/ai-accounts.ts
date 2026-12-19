import type { AiAccount, Prisma } from "@prisma/client";
import { z } from "zod";
import { writeAudit, type AuditActor } from "./audit";
import { serviceFor } from "./mailbox-service";
import { isStaging } from "./site";
import { prisma } from "./db";
import { checkIp, ipField, ResourceError } from "./operations/registration";

export const aiAccountStockStatus = z.enum(["IN_STOCK", "SOLD"]);
export const aiAccountCheckStatus = z.enum(["UNKNOWN", "ACTIVE", "BANNED"]);
const platformName = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\p{Cc}]+$/u);
const linkedProductId = z.string().trim().min(1).max(80).nullable();
const checkedAt = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

export type AiAccountStockStatus = z.infer<typeof aiAccountStockStatus>;
export type AiAccountCheckStatus = z.infer<typeof aiAccountCheckStatus>;

const dates = {
  subscriptionStartsOn: z.iso.date().nullable(),
  subscriptionEndsOn: z.iso.date().nullable(),
};
function orderedDates(input: { subscriptionStartsOn?: string | null; subscriptionEndsOn?: string | null }) {
  return (
    !input.subscriptionStartsOn ||
    !input.subscriptionEndsOn ||
    input.subscriptionStartsOn <= input.subscriptionEndsOn
  );
}
export const aiAccountCreate = z
  .object({
    registrationIpId: ipField,
    subscriptionStartsOn: dates.subscriptionStartsOn.optional(),
    subscriptionEndsOn: dates.subscriptionEndsOn.optional(),
    platform: platformName,
    accountRef: z
      .string()
      .trim()
      .min(1)
      .max(180)
      .regex(/^[^\p{Cc}]+$/u),
    productId: linkedProductId.optional(),
  })
  .strict()
  .refine(orderedDates);

export const aiAccountAdminEdit = z.union([
  z.strictObject({ ...dates, updatedAt: z.iso.datetime() }).refine(orderedDates),
  z.object({ stockStatus: aiAccountStockStatus }).strict(),
  z.object({ checkStatus: aiAccountCheckStatus }).strict(),
  z.object({ productId: linkedProductId }).strict(),
]);

export const aiAccountCheckQuery = z
  .object({
    platform: platformName.optional(),
    cursor: z.string().min(1).max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    checkedBefore: checkedAt.optional(),
  })
  .strict();

export const aiAccountCheckReport = z
  .object({
    checkStatus: z.enum(["ACTIVE", "BANNED"]),
    checkedAt: checkedAt.refine((value) => value.getTime() <= Date.now() + 60_000),
  })
  .strict();

const aiAccountCheckSelect = {
  id: true,
  platform: true,
  accountRef: true,
  checkStatus: true,
  checkedAt: true,
} satisfies Prisma.AiAccountSelect;

export function aiPlatformKey(value: string) {
  return value.trim().normalize("NFKC").toLowerCase();
}

function aiAccountRefKey(value: string) {
  const normalized = value.trim().normalize("NFC");
  return normalized.includes("@") ? normalized.toLowerCase() : normalized;
}

function auditSnapshot(account: AiAccount) {
  return {
    ...(account.registrationIpId ? { registrationIpId: account.registrationIpId } : {}),
    ...(isStaging()
      ? { subscriptionStartsOn: account.subscriptionStartsOn, subscriptionEndsOn: account.subscriptionEndsOn }
      : {}),
    platform: account.platform,
    productId: account.productId,
    stockStatus: account.stockStatus,
    checkStatus: account.checkStatus,
    checkedAt: account.checkedAt,
    checkSource: account.checkSource,
  };
}

export function createAiAccount(input: z.infer<typeof aiAccountCreate>, actor: AuditActor) {
  const platformKey = aiPlatformKey(input.platform);
  return prisma.$transaction(async (tx) => {
    if ((input.registrationIpId || input.subscriptionStartsOn || input.subscriptionEndsOn) && !isStaging())
      throw new ResourceError("注册资源仅在测试环境开放");
    await checkIp(tx, input.registrationIpId);
    if (
      input.productId &&
      !(await tx.product.findFirst({
        where: { id: input.productId, usesAccountStock: true },
        select: { id: true },
      }))
    ) {
      throw new Error("ACCOUNT_PRODUCT_INVALID");
    }
    const existingPlatform = await tx.aiAccount.findFirst({
      where: { platformKey },
      select: { platform: true },
    });
    const mailbox = isStaging()
      ? await tx.mailbox.findUnique({ where: { email: aiAccountRefKey(input.accountRef) } })
      : null;
    const service = serviceFor(platformKey);
    if (mailbox && (!service || mailbox.archived || mailbox.ownerId || mailbox.health !== "ACTIVE"))
      throw new Error("MAILBOX_UNAVAILABLE");
    const account = await tx.aiAccount.create({
      data: {
        ...(mailbox ? { mailboxId: mailbox.id, mailboxService: service } : {}),
        platform: existingPlatform?.platform ?? input.platform,
        platformKey,
        registrationIpId: input.registrationIpId,
        subscriptionStartsOn: input.subscriptionStartsOn,
        subscriptionEndsOn: input.subscriptionEndsOn,
        accountRef: input.accountRef,
        productId: input.productId,
        accountRefKey: aiAccountRefKey(input.accountRef),
      },
    });
    await writeAudit(tx, {
      ...actor,
      action: "ai_account.create",
      targetType: "ai_account",
      targetId: account.id,
      after: auditSnapshot(account),
    });
    if (mailbox) {
      await tx.mailbox.update({ where: { id: mailbox.id }, data: { registering: false } });
      await writeAudit(tx, {
        ...actor,
        action: "mailbox.link",
        targetType: "mailbox",
        targetId: mailbox.id,
        note: account.id,
      });
    }
    return account;
  });
}

export function editAiAccount(id: string, input: z.infer<typeof aiAccountAdminEdit>, actor: AuditActor) {
  return prisma.$transaction(async (tx) => {
    const previous = await tx.aiAccount.findUnique({ where: { id } });
    if (!previous) return { kind: "missing" } as const;

    const now = new Date();
    let data: Prisma.AiAccountUpdateInput;
    let action: string;
    if ("subscriptionEndsOn" in input) {
      if (!isStaging() || previous.updatedAt.toISOString() !== input.updatedAt)
        return { kind: "changed" } as const;
      action = "ai_account.subscription";
      data = {
        subscriptionStartsOn: input.subscriptionStartsOn,
        subscriptionEndsOn: input.subscriptionEndsOn,
        updatedAt: new Date(Math.max(Date.now(), +previous.updatedAt + 1)),
      };
    } else if ("productId" in input) {
      if (previous.orderItemId || previous.stockStatus === "SOLD") return { kind: "allocated" } as const;
      if (
        input.productId &&
        !(await tx.product.findFirst({
          where: { id: input.productId, usesAccountStock: true },
          select: { id: true },
        }))
      ) {
        return { kind: "product" } as const;
      }
      action = "ai_account.product";
      data = {
        product: input.productId ? { connect: { id: input.productId } } : { disconnect: true },
        stockChangedAt: now,
      };
    } else if ("stockStatus" in input) {
      if (previous.orderItemId || previous.mailboxId) return { kind: "allocated" } as const;
      if (previous.stockStatus === input.stockStatus) return { kind: "ok", account: previous } as const;
      action = "ai_account.stock";
      data = { stockStatus: input.stockStatus, stockChangedAt: now };
      if (input.stockStatus === "IN_STOCK") {
        data = { ...data, checkStatus: "UNKNOWN", checkedAt: null, checkSource: null };
      }
    } else {
      if (previous.stockStatus !== "IN_STOCK") return { kind: "sold" } as const;
      action = "ai_account.check";
      const checkedAt = new Date(Math.max(now.getTime(), (previous.checkedAt?.getTime() ?? 0) + 1));
      data = { checkStatus: input.checkStatus, checkedAt, checkSource: "ADMIN" };
    }

    const account = await tx.aiAccount.update({ where: { id }, data });
    await writeAudit(tx, {
      ...actor,
      action,
      targetType: "ai_account",
      targetId: id,
      before: auditSnapshot(previous),
      after: auditSnapshot(account),
    });
    return { kind: "ok", account } as const;
  });
}

export function recordAiAccountCheck(id: string, input: z.infer<typeof aiAccountCheckReport>) {
  return prisma.$transaction(async (tx) => {
    const changed = await tx.aiAccount.updateMany({
      where: {
        id,
        stockStatus: "IN_STOCK",
        stockChangedAt: { lte: input.checkedAt },
        OR: [{ checkedAt: null }, { checkedAt: { lt: input.checkedAt } }],
      },
      data: { checkStatus: input.checkStatus, checkedAt: input.checkedAt, checkSource: "TOOL" },
    });
    const current = await tx.aiAccount.findUnique({
      where: { id },
      select: { ...aiAccountCheckSelect, stockStatus: true, stockChangedAt: true },
    });
    if (!current) return { kind: "missing" } as const;
    const { stockStatus, stockChangedAt, ...account } = current;

    if (changed.count === 1) return { kind: "ok", applied: true, account } as const;

    if (stockStatus !== "IN_STOCK") return { kind: "sold" } as const;
    if (
      stockChangedAt <= input.checkedAt &&
      account.checkedAt?.getTime() === input.checkedAt.getTime() &&
      account.checkStatus === input.checkStatus
    ) {
      return { kind: "ok", applied: false, account } as const;
    }
    return { kind: "stale" } as const;
  });
}

export async function listAiAccountsToCheck(query: z.infer<typeof aiAccountCheckQuery>) {
  const accounts = await prisma.aiAccount.findMany({
    where: {
      stockStatus: "IN_STOCK",
      platformKey: query.platform ? aiPlatformKey(query.platform) : undefined,
      id: query.cursor ? { gt: query.cursor } : undefined,
      OR: query.checkedBefore ? [{ checkedAt: null }, { checkedAt: { lt: query.checkedBefore } }] : undefined,
    },
    select: aiAccountCheckSelect,
    orderBy: { id: "asc" },
    take: query.limit + 1,
  });
  const page = accounts.slice(0, query.limit);
  return {
    accounts: page,
    nextCursor: accounts.length > query.limit ? page[page.length - 1].id : null,
  };
}
