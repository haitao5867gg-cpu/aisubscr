import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { aiPlatformKey } from "./ai-accounts";
import { targets } from "./mailbox-service";
import {
  checkIp,
  ipField,
  ipSelect,
  phoneForAccount,
  phoneSelect,
  ResourceError,
} from "./operations/registration";
import { writeAudit, type AuditActor } from "./audit";
import { prisma } from "./db";
import { parseListPage } from "./list-page";
import { decryptPaymentPassword, encryptPaymentPassword } from "./payment-account-password";

const provider = z.enum(["APPLE", "GOOGLE"]);
const status = z.enum(["UNKNOWN", "ACTIVE", "ISSUE", "DISABLED"]);
const password = z.string().min(1).max(512);
const id = z.string().min(1).max(80);
export const paymentBindingService = z.enum(["CLAUDE", "GPT"]);
export type PaymentBindingService = z.infer<typeof paymentBindingService>;

const registeredAt = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/)
  .refine((value) => z.iso.date().safeParse(value.slice(0, 10)).success);
const currencies = new Set(Intl.supportedValuesOf("currency"));
export const money = z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/);
export const unit = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v) => currencies.has(v));
const details = z.strictObject({
  registrationIpId: ipField,
  phoneLineId: id.nullable().optional(),
  recovery: z.email().max(254).nullable().optional(),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9() -]{5,32}$/)
    .nullable()
    .optional(),
  cost: money.nullable().optional(),
  costCurrency: unit.nullable().optional(),
  purchasedAt: z.iso.date().nullable().optional(),
  source: z.string().trim().max(120).nullable().optional(),
  twoFactor: z.enum(["UNKNOWN", "ON", "OFF"]).optional(),
  provider,
  email: z.string().trim().max(254).pipe(z.email()),
  status,
  region: z.string().trim().min(1).max(80).nullable(),
  registeredAt: registeredAt.nullable(),
  balance: money.nullable(),
  currency: unit.nullable(),
  note: z.string().trim().min(1).max(1000).nullable(),
});

function completeBalance(value: {
  balance: string | null;
  currency: string | null;
  cost?: string | null;
  costCurrency?: string | null;
}) {
  return (
    (value.cost == null) === (value.costCurrency == null) &&
    (value.balance === null) === (value.currency === null)
  );
}

export const paymentAccountCreate = details.extend({ password }).refine(completeBalance);
export const paymentAccountEdit = details
  .extend({
    password: password.optional(),
    expectedUpdatedAt: z.iso.datetime().transform((value) => new Date(value)),
  })
  .refine(completeBalance);
export const paymentAccountBindingChange = z.strictObject({
  service: paymentBindingService,
  aiAccountId: id.nullable(),
  expectedAiAccountId: id.nullable(),
});

const accountSelect = {
  registrationIpId: true,
  phoneLineId: true,
  cost: true,
  costCurrency: true,
  purchasedAt: true,
  source: true,
  twoFactor: true,
  id: true,
  provider: true,
  email: true,
  status: true,
  region: true,
  registeredAt: true,
  balance: true,
  currency: true,
  note: true,
  updatedAt: true,
} satisfies Prisma.PaymentAccountSelect;
const aiAccountSelect = { id: true, accountRef: true, platform: true } satisfies Prisma.AiAccountSelect;
const bindingSelect = {
  service: true,
  aiAccount: { select: aiAccountSelect },
} satisfies Prisma.PaymentAccountBindingSelect;
const accountWithBindings = {
  ...accountSelect,
  registrationIp: { select: ipSelect },
  phoneLine: { select: phoneSelect },
  bindings: { select: bindingSelect },
};

export class PaymentAccountError extends Error {
  constructor(
    readonly code:
      | "invalid"
      | "missing"
      | "duplicate"
      | "accountChanged"
      | "passwordUnavailable"
      | "invalidBinding"
      | "bindingTaken"
      | "bindingChanged",
  ) {
    super(code);
  }
}

function normalizeAccount<T extends Prisma.PaymentAccountGetPayload<{ select: typeof accountSelect }>>(
  account: T,
) {
  return {
    ...account,
    provider: provider.parse(account.provider),
    status: status.parse(account.status),
    updatedAt: account.updatedAt.toISOString(),
  };
}

export async function readPaymentAccount(accountId: string) {
  const account = await prisma.paymentAccount.findUnique({
    where: { id: accountId },
    select: accountWithBindings,
  });
  return account ? normalizeAccount(account) : null;
}

export type PaymentAccountDetails = NonNullable<Awaited<ReturnType<typeof readPaymentAccount>>>;

export async function listPaymentAccounts(params: Record<string, string | string[] | undefined>) {
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 254) : "";
  const providerFilter = provider.safeParse(params.provider).data;
  const statusFilter = status.safeParse(params.status).data;
  const param = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : "");
  const pageSize = [20, 50, 100].includes(Number(params.size)) ? Number(params.size) : 20;
  const slot = (service: string): Prisma.PaymentAccountWhereInput =>
    param(service) === "yes"
      ? { bindings: { some: { service } } }
      : param(service) === "no"
        ? { bindings: { none: { service } } }
        : {};
  const where: Prisma.PaymentAccountWhereInput = {
    provider: providerFilter,
    status: statusFilter,
    region: param("region") || undefined,
    currency: param("currency") || undefined,
    registeredAt: { gte: param("from") || undefined, lte: param("to") ? param("to") + "T23:59" : undefined },
    AND: [slot("CLAUDE"), slot("GPT")],
    OR: query
      ? [
          { emailKey: { contains: query.toLowerCase() } },
          { registrationIp: { address: { contains: query.toLowerCase() } } },
          { phoneLine: { lastFour: query } },
          { note: { contains: query } },
          { bindings: { some: { aiAccount: { accountRefKey: { contains: query.toLowerCase() } } } } },
        ]
      : undefined,
  };
  if (!param("from") && !param("to")) delete where.registeredAt;
  const [overview, matches] = await prisma.$transaction([
    prisma.paymentAccount.findMany({
      select: { provider: true, status: true, balance: true, currency: true, region: true },
    }),
    prisma.paymentAccount.findMany({
      where,
      select: { id: true, balance: true, registeredAt: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
  ]);
  // SQLite stores money as exact decimal text. Compare numerically before paging.
  const totals = new Map<string, Prisma.Decimal>();
  for (const a of overview)
    if (a.currency && a.balance)
      totals.set(a.currency, (totals.get(a.currency) ?? new Prisma.Decimal(0)).plus(a.balance));
  const min = money.safeParse(params.min).data,
    max = money.safeParse(params.max).data;
  const rows = matches.filter(
    (a) =>
      (!min && !max) ||
      (a.balance !== null &&
        (!min || new Prisma.Decimal(a.balance).gte(min)) &&
        (!max || new Prisma.Decimal(a.balance).lte(max))),
  );
  const sort = param("sort"),
    dir = param("dir") === "desc" ? -1 : 1;
  if (sort === "registeredAt" || sort === "balance")
    rows.sort((a, b) => {
      const x = a[sort],
        y = b[sort];
      if (x === null || y === null) return Number(x === null) - Number(y === null);
      return dir * (sort === "balance" ? new Prisma.Decimal(x).cmp(y) : x.localeCompare(y));
    });
  const count = rows.length,
    totalPages = Math.max(1, Math.ceil(count / pageSize)),
    page = Math.min(parseListPage(params.page), totalPages);
  const ids = rows.slice((page - 1) * pageSize, page * pageSize).map((a) => a.id);
  const accounts = await prisma.paymentAccount.findMany({
    where: { id: { in: ids } },
    select: accountWithBindings,
  });
  accounts.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  return {
    accounts: accounts.map(normalizeAccount),
    query,
    providerFilter,
    statusFilter,
    page,
    count,
    pageSize,
    totalPages,
    regions: [...new Set(overview.flatMap((a) => (a.region ? [a.region] : [])))].sort(),
    totals: Array.from(totals, ([currency, total]) => [currency, total.toFixed()]),
    counts: Object.fromEntries(
      ["ALL", "APPLE", "GOOGLE", ...status.options].map((k) => [
        k,
        overview.filter((a) => k === "ALL" || a.provider === k || a.status === k).length,
      ]),
    ),
  };
}

function credential(accountId: string, value: string) {
  const passwordEnc = encryptPaymentPassword(accountId, value);
  if (!passwordEnc) throw new PaymentAccountError("passwordUnavailable");
  return passwordEnc;
}

function accountWriteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new PaymentAccountError("duplicate");
  }
  throw error;
}

function secureFields(accountId: string, { phone, recovery, ...fields }: z.infer<typeof details>) {
  return {
    ...fields,
    phoneEnc: phone ? credential(accountId + ":phone", phone) : phone,
    recoveryEnc: recovery ? credential(accountId + ":recovery", recovery) : recovery,
  };
}
export async function contacts(accountId: string, actor: AuditActor) {
  const a = await prisma.paymentAccount.findUnique({
    where: { id: accountId },
    select: { phoneEnc: true, recoveryEnc: true },
  });
  if (!a) throw new PaymentAccountError("missing");
  const phone = a.phoneEnc && decryptPaymentPassword(accountId + ":phone", a.phoneEnc);
  const recovery = a.recoveryEnc && decryptPaymentPassword(accountId + ":recovery", a.recoveryEnc);
  if ((a.phoneEnc && !phone) || (a.recoveryEnc && !recovery))
    throw new PaymentAccountError("passwordUnavailable");
  await writeAudit(prisma, {
    ...actor,
    action: "payment_account.contacts_viewed",
    targetType: "payment_account",
    targetId: accountId,
  });
  return { phone, recovery };
}
export async function createPaymentAccount(
  input: z.infer<typeof paymentAccountCreate>,
  actor: AuditActor,
  transaction?: Prisma.TransactionClient,
) {
  const { password, ...account } = input;
  const accountId = randomUUID();
  const passwordEnc = credential(accountId, password);
  try {
    const insert = async (tx: Prisma.TransactionClient) => {
      await checkIp(tx, account.registrationIpId);
      const phone = await phoneForAccount(tx, actor, account);
      const saved = await tx.paymentAccount.create({
        data: {
          ...secureFields(accountId, { ...account, ...phone }),
          id: accountId,
          emailKey: account.email.toLowerCase(),
          passwordEnc,
        },
        select: accountSelect,
      });
      await writeAudit(tx, {
        ...actor,
        targetType: "payment_account",
        targetId: accountId,
        action: "payment_account.create",
        after: saved,
      });
      if (saved.balance !== null)
        await recordEntry(tx, actor, accountId, null, saved.balance, saved.currency!, "OPENING");
      return saved.id;
    };
    return transaction ? await insert(transaction) : await prisma.$transaction(insert);
  } catch (error) {
    accountWriteError(error);
  }
}

export async function updatePaymentAccount(
  accountId: string,
  input: z.infer<typeof paymentAccountEdit>,
  actor: AuditActor,
) {
  const { password, expectedUpdatedAt, ...account } = input;
  const passwordEnc = password === undefined ? undefined : credential(accountId, password);
  try {
    await prisma.$transaction(async (tx) => {
      const previous = await tx.paymentAccount.findUnique({
        where: { id: accountId },
        select: accountSelect,
      });
      if (!previous) throw new PaymentAccountError("missing");
      if (previous.updatedAt.getTime() !== expectedUpdatedAt.getTime())
        throw new PaymentAccountError("accountChanged");
      if (previous.currency && previous.currency !== account.currency)
        throw new PaymentAccountError("invalid");
      if (previous.provider !== account.provider && (await tx.appleGiftCard.count({ where: { accountId } })))
        throw new ResourceError("该账号已登记苹果礼品卡兑换，不能更换平台");
      await checkIp(tx, account.registrationIpId, previous.registrationIpId, true);
      const phone = await phoneForAccount(tx, actor, account, previous.phoneLineId);
      if (previous.balance !== account.balance && account.balance !== null) {
        await recordEntry(
          tx,
          actor,
          accountId,
          previous.balance,
          account.balance,
          account.currency!,
          previous.balance === null ? "OPENING" : "ADJUST",
        );
      }
      const updatedAt = new Date(Math.max(Date.now(), previous.updatedAt.getTime() + 1));
      const saved = await tx.paymentAccount.update({
        where: { id: accountId },
        data: {
          ...secureFields(accountId, { ...account, ...phone }),
          emailKey: account.email.toLowerCase(),
          passwordEnc,
          updatedAt,
        },
        select: accountSelect,
      });
      await writeAudit(tx, {
        ...actor,
        targetType: "payment_account",
        targetId: accountId,
        action: "payment_account.update",
        before: previous,
        after: { ...saved, passwordChanged: passwordEnc !== undefined },
      });
    });
  } catch (error) {
    accountWriteError(error);
  }
}

export async function revealPaymentPassword(accountId: string, actor: AuditActor) {
  const account = await prisma.paymentAccount.findUnique({
    where: { id: accountId },
    select: { passwordEnc: true },
  });
  if (!account) throw new PaymentAccountError("missing");
  const password = decryptPaymentPassword(accountId, account.passwordEnc);
  if (!password) throw new PaymentAccountError("passwordUnavailable");
  await writeAudit(prisma, {
    ...actor,
    targetType: "payment_account",
    targetId: accountId,
    action: "payment_account.password_viewed",
  });
  return password;
}

export type PaymentBindingCandidate = Prisma.AiAccountGetPayload<{ select: typeof aiAccountSelect }>;

export function listPaymentBindingCandidates(service: PaymentBindingService, query: string) {
  return prisma.aiAccount.findMany({
    where: {
      platformKey: { in: targets[service] },
      paymentBinding: null,
      ...(query
        ? {
            OR: [{ accountRef: { contains: query } }, { accountRefKey: { contains: query.toLowerCase() } }],
          }
        : {}),
    },
    orderBy: [{ accountRef: "asc" }, { id: "asc" }],
    select: aiAccountSelect,
    take: 25,
  });
}

export async function changePaymentBinding(
  accountId: string,
  input: z.infer<typeof paymentAccountBindingChange>,
  actor: AuditActor,
) {
  const { service, aiAccountId, expectedAiAccountId } = input;
  try {
    await prisma.$transaction(async (tx) => {
      const slot = { paymentAccountId: accountId, service };
      const account = await tx.paymentAccount.findUnique({ where: { id: accountId }, select: { id: true } });
      if (!account) throw new PaymentAccountError("missing");
      const current = await tx.paymentAccountBinding.findUnique({
        where: { paymentAccountId_service: slot },
        select: bindingSelect,
      });
      const currentId = current?.aiAccount.id ?? null;
      if (currentId === aiAccountId) return;
      if (currentId !== expectedAiAccountId) throw new PaymentAccountError("bindingChanged");

      let next: PaymentBindingCandidate | null = null;
      if (aiAccountId) {
        const candidate = await tx.aiAccount.findUnique({
          where: { id: aiAccountId },
          select: { ...aiAccountSelect, paymentBinding: { select: { paymentAccountId: true } } },
        });
        if (!candidate || !targets[service].includes(aiPlatformKey(candidate.platform))) {
          throw new PaymentAccountError("invalidBinding");
        }
        if (candidate.paymentBinding) throw new PaymentAccountError("bindingTaken");
        next = { id: candidate.id, accountRef: candidate.accountRef, platform: candidate.platform };
      }

      if (currentId) await tx.paymentAccountBinding.delete({ where: { aiAccountId: currentId } });
      if (next) await tx.paymentAccountBinding.create({ data: { ...slot, aiAccountId: next.id } });
      await writeAudit(tx, {
        ...actor,
        targetType: "payment_account",
        targetId: accountId,
        action: current
          ? next
            ? "payment_account.rebind"
            : "payment_account.unbind"
          : "payment_account.bind",
        before: current ? { service, aiAccount: current.aiAccount } : undefined,
        after: next ? { service, aiAccount: next } : undefined,
      });
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2025", "P2034"].includes(error.code)
    ) {
      throw new PaymentAccountError("bindingChanged");
    }
    throw error;
  }
}

export async function recordEntry(
  tx: Prisma.TransactionClient,
  actor: AuditActor,
  accountId: string,
  previous: string | null,
  balance: string,
  currency: string,
  kind: string,
  note?: string,
  aiRef?: string,
) {
  const delta = new Prisma.Decimal(balance).minus(previous ?? 0).toFixed();
  if (previous !== null && delta === "0") return;
  return tx.paymentEntry.create({
    data: { ...actor, accountId, delta, balance, currency, kind, note, aiRef },
  });
}
const version = z.strictObject({ id, updatedAt: z.iso.datetime() });
export const operations = z.discriminatedUnion("op", [
  version.extend({
    op: z.literal("entry"),
    kind: z.enum(["TOPUP", "SPEND", "REFUND", "ADJUST"]),
    amount: money,
    currency: unit,
    note: z.string().trim().max(500),
    service: paymentBindingService.optional(),
    aiId: id.optional(),
  }),
  z.strictObject({
    op: z.literal("batch"),
    rows: z.array(version).min(1).max(100),
    region: z.string().trim().min(1).max(80).optional(),
    status: status.optional(),
  }),
  z.strictObject({ op: z.literal("contacts"), id }),
  z.strictObject({
    op: z.literal("import"),
    preview: z.boolean(),
    rows: z.array(z.record(z.string(), z.string().nullable())).min(1).max(100),
  }),
]);
export async function runOperation(input: z.infer<typeof operations>, actor: AuditActor) {
  if (input.op === "contacts") return contacts(input.id, actor);
  if (input.op === "import") {
    const seen = new Set<string>();
    const checked = input.rows.map((r) => paymentAccountCreate.safeParse(r));
    const errors = await Promise.all(
      checked.map(async (r) => {
        if (!r.success)
          return r.error.issues.map((i) => i.path.join(".") || "balance / currency / cost").join(", ");
        const { provider, email } = r.data,
          emailKey = email.toLowerCase(),
          key = provider + ":" + emailKey;
        if (seen.has(key)) return "duplicate";
        seen.add(key);
        return (await prisma.paymentAccount.findUnique({
          where: { provider_emailKey: { provider, emailKey } },
          select: { id: true },
        }))
          ? "duplicate"
          : "";
      }),
    );
    if (input.preview) return { errors };
    if (errors.some(Boolean)) throw new PaymentAccountError("invalid");
    await prisma.$transaction(
      async (tx) => {
        for (const row of input.rows) await createPaymentAccount(paymentAccountCreate.parse(row), actor, tx);
      },
      { timeout: 15000 },
    );
    return {};
  }
  await prisma.$transaction(async (tx) => {
    if (input.op === "batch") {
      if (!input.status && !input.region) throw new PaymentAccountError("invalid");
      for (const row of input.rows) {
        const before = await tx.paymentAccount.findUnique({
          where: { id: row.id },
          select: { region: true, status: true, updatedAt: true },
        });
        if (!before || before.updatedAt.toISOString() !== row.updatedAt)
          throw new PaymentAccountError("accountChanged");
        const after = await tx.paymentAccount.update({
          where: { id: row.id },
          data: {
            region: input.region,
            status: input.status,
            updatedAt: new Date(Math.max(Date.now(), +before.updatedAt + 1)),
          },
          select: { region: true, status: true },
        });
        await writeAudit(tx, {
          ...actor,
          action: "payment_account.update",
          targetType: "payment_account",
          targetId: row.id,
          before,
          after,
        });
      }
      return;
    }
    const a = await tx.paymentAccount.findUnique({ where: { id: input.id }, select: accountWithBindings });
    if (!a || a.updatedAt.toISOString() !== input.updatedAt) throw new PaymentAccountError("accountChanged");
    if (a.currency && a.currency !== input.currency) throw new PaymentAccountError("invalid");
    const link = a.bindings.find((b) => b.service === input.service);
    if (input.service && (!link || link.aiAccount.id !== input.aiId))
      throw new PaymentAccountError("bindingChanged");
    const amount = new Prisma.Decimal(input.amount),
      old = new Prisma.Decimal(a.balance ?? 0);
    const next =
      input.kind === "ADJUST" ? amount : input.kind === "SPEND" ? old.minus(amount) : old.plus(amount);
    if (
      next.lt(0) ||
      next.gte("1000000000000") ||
      (a.balance !== null && next.eq(old)) ||
      (input.kind !== "ADJUST" && amount.isZero())
    )
      throw new PaymentAccountError("invalid");
    const balance = next.toFixed(Math.max(2, next.decimalPlaces()));
    await recordEntry(
      tx,
      actor,
      a.id,
      a.balance,
      balance,
      input.currency,
      a.balance === null && input.kind === "ADJUST" ? "OPENING" : input.kind,
      input.note,
      link ? link.service + " · " + link.aiAccount.accountRef : undefined,
    );
    await tx.paymentAccount.update({
      where: { id: a.id },
      data: {
        balance,
        currency: input.currency,
        updatedAt: new Date(Math.max(Date.now(), +a.updatedAt + 1)),
      },
    });
    await writeAudit(tx, {
      ...actor,
      targetId: a.id,
      targetType: "payment_account",
      action: "payment_account." + input.kind.toLowerCase(),
      before: { balance: a.balance },
      after: { balance, currency: input.currency },
    });
  });
  return {};
}
