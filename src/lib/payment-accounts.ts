import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { aiPlatformKey } from "./ai-accounts";
import { writeAudit, type AuditActor } from "./audit";
import { prisma } from "./db";
import { parseListPage } from "./list-page";
import { decryptPaymentPassword, encryptPaymentPassword } from "./payment-account-password";

const pageSize = 25;
const provider = z.enum(["APPLE", "GOOGLE"]);
const status = z.enum(["UNKNOWN", "ACTIVE", "ISSUE", "DISABLED"]);
const password = z.string().min(1).max(512);
const id = z.string().min(1).max(80);
const targets = {
  CLAUDE: ["claude", "claude ai", "claude.ai", "anthropic", "anthropic claude", "claude pro"],
  GPT: ["gpt", "chatgpt", "chat gpt", "chatgpt plus", "openai", "openai chatgpt"],
};
export const paymentBindingService = z.enum(["CLAUDE", "GPT"]);
export type PaymentBindingService = z.infer<typeof paymentBindingService>;

const registeredAt = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/)
  .refine((value) => z.iso.date().safeParse(value.slice(0, 10)).success);
const currencies = new Set(Intl.supportedValuesOf("currency"));
const details = z.strictObject({
  provider,
  email: z.string().trim().max(254).pipe(z.email()),
  status,
  region: z.string().trim().min(1).max(80).nullable(),
  registeredAt: registeredAt.nullable(),
  balance: z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/).nullable(),
  currency: z.string().trim().toUpperCase().refine((value) => currencies.has(value)).nullable(),
  note: z.string().trim().min(1).max(1000).nullable(),
});

function completeBalance(value: { balance: string | null; currency: string | null }) {
  return (value.balance === null) === (value.currency === null);
}

export const paymentAccountCreate = details.extend({ password }).refine(completeBalance);
export const paymentAccountEdit = details.extend({
  password: password.optional(),
  expectedUpdatedAt: z.iso.datetime().transform((value) => new Date(value)),
}).refine(completeBalance);
export const paymentAccountBindingChange = z.strictObject({
  service: paymentBindingService,
  aiAccountId: id.nullable(),
  expectedAiAccountId: id.nullable(),
});

const accountSelect = {
  id: true, provider: true, email: true, status: true, region: true,
  registeredAt: true, balance: true, currency: true, note: true, updatedAt: true,
} satisfies Prisma.PaymentAccountSelect;
const aiAccountSelect = { id: true, accountRef: true, platform: true } satisfies Prisma.AiAccountSelect;
const bindingSelect = {
  service: true, aiAccount: { select: aiAccountSelect },
} satisfies Prisma.PaymentAccountBindingSelect;
const accountWithBindings = { ...accountSelect, bindings: { select: bindingSelect } };

export class PaymentAccountError extends Error {
  constructor(readonly code: "missing" | "duplicate" | "accountChanged" | "passwordUnavailable" | "invalidBinding" | "bindingTaken" | "bindingChanged") {
    super(code);
  }
}

function normalizeAccount<T extends Prisma.PaymentAccountGetPayload<{ select: typeof accountSelect }>>(account: T) {
  return {
    ...account,
    provider: provider.parse(account.provider),
    status: status.parse(account.status),
    updatedAt: account.updatedAt.toISOString(),
  };
}

export async function readPaymentAccount(accountId: string) {
  const account = await prisma.paymentAccount.findUnique({ where: { id: accountId }, select: accountWithBindings });
  return account ? normalizeAccount(account) : null;
}

export type PaymentAccountDetails = NonNullable<Awaited<ReturnType<typeof readPaymentAccount>>>;

export async function listPaymentAccounts(params: Record<string, string | string[] | undefined>) {
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 254) : "";
  const providerFilter = provider.safeParse(params.provider).data;
  const statusFilter = status.safeParse(params.status).data;
  const where: Prisma.PaymentAccountWhereInput = {
    provider: providerFilter,
    status: statusFilter,
    emailKey: query ? { contains: query.toLowerCase() } : undefined,
  };
  const count = await prisma.paymentAccount.count({ where });
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.min(parseListPage(params.page), totalPages);
  const accounts = await prisma.paymentAccount.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: accountWithBindings,
  });

  function href(nextPage: number) {
    const search = new URLSearchParams({ page: String(nextPage) });
    if (query) search.set("q", query);
    if (providerFilter) search.set("provider", providerFilter);
    if (statusFilter) search.set("status", statusFilter);
    return "/admin/payment-accounts?" + search;
  }

  return {
    accounts: accounts.map(normalizeAccount),
    query, providerFilter, statusFilter, page,
    previousHref: page > 1 ? href(page - 1) : undefined,
    nextHref: page < totalPages ? href(page + 1) : undefined,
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

export async function createPaymentAccount(input: z.infer<typeof paymentAccountCreate>, actor: AuditActor) {
  const { password, ...account } = input;
  const accountId = randomUUID();
  const passwordEnc = credential(accountId, password);
  try {
    return await prisma.$transaction(async (tx) => {
      const saved = await tx.paymentAccount.create({
        data: { ...account, id: accountId, emailKey: account.email.toLowerCase(), passwordEnc },
        select: accountSelect,
      });
      await writeAudit(tx, { ...actor, targetType: "payment_account", targetId: accountId, action: "payment_account.create", after: saved });
      return saved.id;
    });
  } catch (error) {
    accountWriteError(error);
  }
}

export async function updatePaymentAccount(accountId: string, input: z.infer<typeof paymentAccountEdit>, actor: AuditActor) {
  const { password, expectedUpdatedAt, ...account } = input;
  const passwordEnc = password === undefined ? undefined : credential(accountId, password);
  try {
    await prisma.$transaction(async (tx) => {
      const previous = await tx.paymentAccount.findUnique({ where: { id: accountId }, select: accountSelect });
      if (!previous) throw new PaymentAccountError("missing");
      if (previous.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw new PaymentAccountError("accountChanged");
      const updatedAt = new Date(Math.max(Date.now(), previous.updatedAt.getTime() + 1));
      const saved = await tx.paymentAccount.update({
        where: { id: accountId },
        data: { ...account, emailKey: account.email.toLowerCase(), passwordEnc, updatedAt },
        select: accountSelect,
      });
      await writeAudit(tx, {
        ...actor, targetType: "payment_account", targetId: accountId, action: "payment_account.update",
        before: previous, after: { ...saved, passwordChanged: passwordEnc !== undefined },
      });
    });
  } catch (error) {
    accountWriteError(error);
  }
}

export async function revealPaymentPassword(accountId: string, actor: AuditActor) {
  const account = await prisma.paymentAccount.findUnique({ where: { id: accountId }, select: { passwordEnc: true } });
  if (!account) throw new PaymentAccountError("missing");
  const password = decryptPaymentPassword(accountId, account.passwordEnc);
  if (!password) throw new PaymentAccountError("passwordUnavailable");
  await writeAudit(prisma, { ...actor, targetType: "payment_account", targetId: accountId, action: "payment_account.password_viewed" });
  return password;
}

export type PaymentBindingCandidate = Prisma.AiAccountGetPayload<{ select: typeof aiAccountSelect }>;

export function listPaymentBindingCandidates(service: PaymentBindingService, query: string) {
  return prisma.aiAccount.findMany({
    where: {
      platformKey: { in: targets[service] },
      paymentBinding: null,
      ...(query ? {
        OR: [{ accountRef: { contains: query } }, { accountRefKey: { contains: query.toLowerCase() } }],
      } : {}),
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
        where: { paymentAccountId_service: slot }, select: bindingSelect,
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
        ...actor, targetType: "payment_account", targetId: accountId,
        action: current ? next ? "payment_account.rebind" : "payment_account.unbind" : "payment_account.bind",
        before: current ? { service, aiAccount: current.aiAccount } : undefined,
        after: next ? { service, aiAccount: next } : undefined,
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025", "P2034"].includes(error.code)) {
      throw new PaymentAccountError("bindingChanged");
    }
    throw error;
  }
}
