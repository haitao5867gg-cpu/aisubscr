import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { writeAudit, type AuditActor } from "../audit";
import { prisma } from "../db";
import {
  encryptPaymentPassword,
  decryptPaymentPassword,
  privateFingerprint,
} from "../payment-account-password";
import { effectiveStatus, inboxKey, type Choices } from "./shared";

export class ResourceError extends Error {}
export const resourceId = z.string().trim().min(1).max(80);
export const ipField = resourceId.nullable().optional();
export const ipSelect = { id: true, address: true, status: true, expiresOn: true } as const;
export const phoneSelect = {
  id: true,
  label: true,
  region: true,
  lastFour: true,
  status: true,
  expiresOn: true,
} as const;
export const recoverySelect = {
  id: true,
  email: true,
  capacity: true,
  status: true,
  _count: { select: { mailboxes: true } },
} as const;

export function protect(kind: "phone" | "gift", id: string, value: string) {
  const encrypted = encryptPaymentPassword(kind + ":" + id, value);
  const key = kind === "gift" ? value.toUpperCase().replace(/[ -]/g, "") : value;
  const fingerprint = privateFingerprint(kind, key);
  if (!encrypted || !fingerprint) throw new ResourceError("加密配置不可用，未保存任何记录");
  return { encrypted, fingerprint, lastFour: key.slice(-4) };
}

export function readProtected(kind: "phone" | "gift", id: string, encrypted: string) {
  const plain = decryptPaymentPassword(kind + ":" + id, encrypted);
  if (!plain) throw new ResourceError("无法读取，请检查加密配置");
  return plain;
}

export async function registrationChoices(group: "ip" | "phone" | "recovery"): Promise<Choices> {
  const [ips, phones, recoveries] = await Promise.all([
    prisma.proxyExit.findMany({ select: ipSelect, orderBy: { address: "asc" } }),
    group === "phone" ? prisma.phoneLine.findMany({ select: phoneSelect, orderBy: { label: "asc" } }) : [],
    group === "recovery"
      ? prisma.recoveryInbox.findMany({ select: recoverySelect, orderBy: { email: "asc" } })
      : [],
  ]);
  recoveries.sort((a, b) => a._count.mailboxes - b._count.mailboxes);
  return { ips, phones, recoveries };
}

export async function checkIp(
  tx: Prisma.TransactionClient,
  id?: string | null,
  existing?: string | null,
  historical = false,
) {
  if (!id || id === existing) return;
  const ip = await tx.proxyExit.findUnique({ where: { id }, select: ipSelect });
  if (!ip) throw new ResourceError("找不到这个注册 IP，请刷新列表");
  if (!historical && effectiveStatus(ip) !== "ACTIVE")
    throw new ResourceError("这个 IP 已标记风险、到期或停用，可在已有账号中补录历史 IP");
}

export const internationalNumber = z
  .string()
  .trim()
  .max(32)
  .transform((v) => v.replace(/[() -]/g, ""))
  .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/));

export function phoneData(number: string) {
  const id = randomUUID();
  const { encrypted, ...masked } = protect("phone", id, number);
  return { id, numberEnc: encrypted, ...masked };
}

// Keep the existing per-account encrypted field for compatibility. Selecting a line
// never sends its number to the browser. Old local numbers are not assigned a country.
export async function phoneForAccount(
  tx: Prisma.TransactionClient,
  actor: AuditActor,
  input: { phone?: string | null; phoneLineId?: string | null },
  existing?: string | null,
) {
  const { phone, phoneLineId } = input;
  if (phone && phoneLineId) throw new ResourceError("请选择已有号码或手动输入一个号码");
  if (phoneLineId) {
    const line = await tx.phoneLine.findUnique({ where: { id: phoneLineId } });
    if (!line || (line.id !== existing && effectiveStatus(line) !== "ACTIVE"))
      throw new ResourceError("手机号不可用，请重新选择");
    return { phone: readProtected("phone", line.id, line.numberEnc), phoneLineId };
  }
  if (phone === undefined && phoneLineId === undefined) return {};
  if (!phone) return { phone: null, phoneLineId: null };
  const normalized = internationalNumber.safeParse(phone);
  if (!normalized.success) {
    if (phone.startsWith("+") || phone.replace(/\D/g, "").length < 5)
      throw new ResourceError("请检查手机号及国际区号");
    return { phone, phoneLineId: null };
  }
  const protectedNumber = phoneData(normalized.data);
  const line = await tx.phoneLine.findUnique({ where: { fingerprint: protectedNumber.fingerprint } });
  if (line && line.id !== existing && effectiveStatus(line) !== "ACTIVE")
    throw new ResourceError("号码已到期、停用或有风险");
  if (!line) {
    await tx.phoneLine.create({ data: { ...protectedNumber, region: "待补地区", label: "账号录入" } });
    await writeAudit(tx, {
      ...actor,
      targetType: "phone",
      targetId: protectedNumber.id,
      action: "phone.create",
    });
  }
  return { phone, phoneLineId: line?.id ?? protectedNumber.id };
}

// Preview and commit use the same limits. Counts include archived and delivered mailboxes
// because archiving a local row does not remove a remote recovery dependency.
export function recoveryResolver(tx: Prisma.TransactionClient, actor: AuditActor, preview = false) {
  const planned = new Map<string, number>();
  return async (email: string, recovery?: string | null, existing?: string | null) => {
    if (!recovery) return null;
    const key = inboxKey(recovery);
    if (key === inboxKey(email) || key.startsWith("@"))
      throw new ResourceError("辅助邮箱不能与主邮箱指向同一收件箱");
    const inbox = await tx.recoveryInbox.findUnique({ where: { inboxKey: key }, select: recoverySelect });
    if (inbox && inbox.id === existing) return inbox.id;
    const used = (inbox?._count.mailboxes ?? 0) + (planned.get(key) ?? 0);
    if ((inbox && inbox.status !== "ACTIVE") || (!inbox && used > 0))
      throw new ResourceError("辅助邮箱待核验、有风险或已停用，请先在注册资源中核验或更换");
    if (inbox && used >= inbox.capacity)
      throw new ResourceError("辅助邮箱已达到关联上限，请选择其他独立邮箱");
    if (preview) {
      planned.set(key, (planned.get(key) ?? 0) + 1);
      return null;
    }
    if (inbox) return inbox.id;
    const saved = await tx.recoveryInbox.create({ data: { email: recovery, inboxKey: key } });
    await writeAudit(tx, { ...actor, action: "recovery.create", targetType: "recovery", targetId: saved.id });
    return saved.id;
  };
}
