import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { writeAudit, type AuditActor } from "./audit";
import { serviceFor } from "./mailbox-service";
import { encryptPaymentPassword, decryptPaymentPassword } from "./payment-account-password";
import { checkIp, ipField, ipSelect, recoveryResolver, recoverySelect } from "./operations/registration";

export class MailError extends Error {}
export function seal(id: string, field: string, value: string) {
  const encrypted = encryptPaymentPassword("mail:" + id + ":" + field, value);
  if (!encrypted) throw new MailError("加密服务暂不可用");
  return encrypted;
}
export function readSecret(id: string, field: string, value: string | null) {
  const plain = value && decryptPaymentPassword("mail:" + id + ":" + field, value);
  if (!plain) throw new MailError("凭据不可用，请检查配置");
  return plain;
}
const email = z.string().trim().toLowerCase().max(180).pipe(z.email());
const health = z.enum(["PENDING", "ACTIVE", "VERIFY", "LOCKED", "DISABLED"]);
const id = z.string().min(1).max(100);
const row = z.object({
  registrationIpId: ipField,
  email,
  recovery: email.nullish(),
  registeredAt: z.iso.datetime().nullish(),
  note: z.string().max(1000).default(""),
  health: health.default("PENDING"),
  password: z.string().max(512).optional(),
  backup: z.string().max(512).optional(),
});
const batch = z.string().trim().min(1).max(80);
export const schema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("create"), rows: z.tuple([row]), batch }),
  z.object({
    op: z.enum(["preview", "import"]),
    rows: z.array(row).min(1).max(500),
    batch,
    matches: z.array(id).default([]),
  }),
  row.extend({ op: z.literal("edit"), id, version: z.iso.datetime(), registering: z.boolean() }),
  z.object({
    op: z.literal("bulk"),
    ids: z.array(id).min(1).max(500),
    value: z.union([health, z.enum(["archive", "restore"])]),
  }),
  z.object({
    op: z.literal("reveal"),
    id,
    field: z.enum(["secret", "recoverySecret"]),
    purpose: z.enum(["view", "copy"]),
  }),
  z.object({
    op: z.enum(["deliver", "disconnect", "auth", "inbox"]),
    id,
    skip: z.number().int().min(0).max(10000).default(0),
  }),
]);
export function logMail(
  tx: Prisma.TransactionClient,
  actor: AuditActor,
  targetId: string,
  action: string,
  note?: string,
) {
  return writeAudit(tx, { ...actor, targetType: "mailbox", targetId, action: "mailbox." + action, note });
}
export const disconnect = { grant: null, expires: null, grantActor: null };
function secrets(key: string, r: z.infer<typeof row>) {
  if (r.backup && !r.recovery) throw new MailError("请先填写辅助邮箱");
  if (r.recovery === r.email) throw new MailError("辅助邮箱不能与主邮箱相同");
  return {
    ...(r.password ? { secret: seal(key, "secret", r.password) } : {}),
    ...(r.backup ? { recoverySecret: seal(key, "recoverySecret", r.backup) } : {}),
  };
}
export function changeMail(input: z.infer<typeof schema>, actor: AuditActor) {
  return prisma.$transaction(
    async (tx) => {
      if ("rows" in input) {
        const resolveRecovery = recoveryResolver(tx, actor, input.op === "preview");
        const checkedIps = new Set<string>();
        const addresses = input.rows.map((r) => r.email);
        const seen = new Set(
          (await tx.mailbox.findMany({ where: { email: { in: addresses } }, select: { email: true } })).map(
            (r) => r.email,
          ),
        );
        const existing = await tx.aiAccount.findMany({
          where: { accountRefKey: { in: addresses } },
          select: { id: true, accountRefKey: true, platformKey: true, stockStatus: true, orderItemId: true },
        });
        const skipped: string[] = [],
          matches: { id: string; email: string; service: string }[] = [];
        let count = 0;
        for (const r of input.rows) {
          if (seen.has(r.email)) {
            if (input.op === "create") throw new MailError("该邮箱已存在，请检查邮箱列表和已归档记录");
            skipped.push(r.email + " · 重复");
            continue;
          }
          seen.add(r.email);
          const accounts = existing.filter((a) => a.accountRefKey === r.email);
          const services = accounts.map((a) => serviceFor(a.platformKey));
          if (
            accounts.some((a) => a.stockStatus !== "IN_STOCK" || a.orderItemId) ||
            services.includes(null) ||
            new Set(services).size !== services.length
          ) {
            if (input.op === "create") throw new MailError("该邮箱存在订单或平台冲突，请检查已有 AI 账号");
            skipped.push(r.email + " · 存在订单或平台冲突");
            continue;
          }
          const key = randomUUID();
          const crypt = secrets(key, r);
          if (r.registrationIpId && !checkedIps.has(r.registrationIpId)) {
            await checkIp(tx, r.registrationIpId);
            checkedIps.add(r.registrationIpId);
          }
          const recoveryId = await resolveRecovery(r.email, r.recovery);
          for (const a of accounts)
            matches.push({ id: a.id, email: r.email, service: serviceFor(a.platformKey)! });
          count++;
          if (input.op === "preview") continue;
          if (input.op === "import" && accounts.some((a) => !input.matches.includes(a.id)))
            throw new MailError("关联发生变化，请重新预览并确认");
          await tx.mailbox.create({
            data: {
              id: key,
              email: r.email,
              registrationIpId: r.registrationIpId,
              recoveryId,
              registeredAt: r.registeredAt ?? null,
              recovery: r.recovery,
              health: r.health,
              note: r.note,
              batch: input.batch,
              ...crypt,
            },
          });
          await logMail(tx, actor, key, "create", input.batch);
          for (const a of accounts) {
            await tx.aiAccount.update({
              where: { id: a.id },
              data: { mailboxId: key, mailboxService: serviceFor(a.platformKey) },
            });
            await logMail(tx, actor, key, "link", a.id);
          }
        }
        return { count, skipped, matches };
      }
      if (input.op === "bulk") {
        for (const key of new Set(input.ids)) {
          const box = await tx.mailbox.findUniqueOrThrow({
            where: { id: key },
            include: { _count: { select: { accounts: true } } },
          });
          const archive = input.value === "archive";
          if (box.deliveredAt || (archive && (box.ownerId || box._count.accounts)))
            throw new MailError("仅未关联邮箱可归档，已交付记录只读");
          await tx.mailbox.update({
            where: { id: key },
            data:
              archive || input.value === "restore"
                ? { archived: archive, ...disconnect }
                : { health: input.value, ...(input.value !== "ACTIVE" ? disconnect : {}) },
          });
          await logMail(tx, actor, key, "bulk", input.value);
        }
        return { count: input.ids.length };
      }
      const box = await tx.mailbox.findUnique({
        where: { id: input.id },
        include: {
          accounts: {
            include: { orderItem: { include: { order: { select: { status: true, userId: true } } } } },
          },
        },
      });
      if (!box || box.archived || box.deliveredAt) throw new MailError("邮箱不存在、已归档或已模拟交付");
      if (input.op === "edit") {
        if (box.email !== input.email || box.updatedAt.toISOString() !== input.version)
          throw new MailError("记录已更新，请刷新后再试");
        if (input.registering && (box.ownerId || box.accounts.length))
          throw new MailError("已占用邮箱不能标为注册中");
        await checkIp(tx, input.registrationIpId, box.registrationIpId, true);
        const recoveryId = await recoveryResolver(tx, actor)(box.email, input.recovery, box.recoveryId);
        await tx.mailbox.update({
          where: { id: box.id },
          data: {
            updatedAt: new Date(Math.max(Date.now(), +box.updatedAt + 1)),
            registrationIpId: input.registrationIpId,
            recoveryId,
            health: input.health,
            registering: input.registering,
            recovery: input.recovery ?? null,
            registeredAt: input.registeredAt ?? null,
            note: input.note,
            ...(input.health === "ACTIVE" ? {} : disconnect),
            ...(box.recovery !== input.recovery ? { recoverySecret: null } : {}),
            ...secrets(box.id, input),
          },
        });
        await logMail(tx, actor, box.id, "edit", input.health);
        if (
          (input.registrationIpId !== undefined && box.registrationIpId !== input.registrationIpId) ||
          box.recoveryId !== recoveryId
        )
          await writeAudit(tx, {
            ...actor,
            targetType: "mailbox",
            targetId: box.id,
            action: "mailbox.registration",
            before: { registrationIpId: box.registrationIpId, recoveryId: box.recoveryId },
            after: {
              registrationIpId:
                input.registrationIpId === undefined ? box.registrationIpId : input.registrationIpId,
              recoveryId,
            },
          });
      } else if (input.op === "reveal") {
        await logMail(tx, actor, box.id, input.purpose, input.field);
        return { value: readSecret(box.id, input.field, box[input.field]) };
      } else if (input.op === "disconnect") {
        await tx.mailbox.update({ where: { id: box.id }, data: disconnect });
        await logMail(tx, actor, box.id, "disconnect");
      } else if (input.op === "deliver") {
        if (
          !box.ownerId ||
          box.health !== "ACTIVE" ||
          !box.accounts.length ||
          box.accounts.some(
            (a) =>
              a.stockStatus !== "SOLD" ||
              a.orderItem?.order.userId !== box.ownerId ||
              !["PAID", "COMPLETED"].includes(a.orderItem.order.status),
          )
        )
          throw new MailError("需邮箱正常，且所有关联账号均已售给同一客户、订单已支付或完成");
        await tx.mailbox.update({ where: { id: box.id }, data: { deliveredAt: new Date(), ...disconnect } });
        await logMail(tx, actor, box.id, "simulate");
      } else throw new MailError("操作无效");
      return { ok: true };
    },
    { timeout: 20000 },
  );
}
const accountSelect = {
  registrationIp: { select: ipSelect },
  id: true,
  mailboxService: true,
  platform: true,
  createdAt: true,
  checkStatus: true,
  stockStatus: true,
  product: { select: { name: true } },
  paymentBinding: { select: { paymentAccount: { select: { email: true, id: true } } } },
  orderItem: {
    select: { order: { select: { id: true, orderNo: true, status: true, createdAt: true, paidAt: true } } },
  },
} satisfies Prisma.AiAccountSelect;
export async function mailData(id: string, actorId: string) {
  const all = await prisma.mailbox.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      email: true,
      registrationIp: { select: ipSelect },
      recoveryInbox: { select: { id: true, status: true } },
      batch: true,
      health: true,
      archived: true,
      registering: true,
      createdAt: true,
      deliveredAt: true,
      owner: { select: { email: true } },
      accounts: { select: { mailboxService: true } },
    },
  });
  const box = id
    ? await prisma.mailbox.findUnique({
        where: { id },
        include: {
          accounts: { select: accountSelect },
          owner: { select: { email: true } },
          registrationIp: { select: ipSelect },
          recoveryInbox: { select: recoverySelect },
        },
      })
    : null;
  const history = box
    ? await prisma.auditLog.findMany({
        where: { targetType: "mailbox", targetId: id },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: { id: true, createdAt: true, action: true, note: true, actorEmail: true },
      })
    : [];
  return {
    all,
    history,
    configured: Boolean(process.env.MAILBOX_MS_CLIENT_ID && process.env.MAILBOX_MS_CLIENT_SECRET),
    box: box
      ? {
          ...box,
          secret: !!box.secret,
          recoverySecret: !!box.recoverySecret,
          grant: !!box.grant && box.grantActor === actorId && !!box.expires && box.expires > new Date(),
          grantActor: undefined,
        }
      : null,
  };
}
export type MailData = Awaited<ReturnType<typeof mailData>>;
