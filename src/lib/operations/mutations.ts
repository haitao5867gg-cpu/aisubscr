import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { writeAudit, type AuditActor } from "../audit";
import { redeem, saveGift } from "./gifts";
import type { Mutation, Operation } from "./input";
import { checkIp, phoneData, readProtected, ResourceError } from "./registration";
import { inboxKey } from "./shared";

type Tx = Prisma.TransactionClient;
const stale = "资料已更新，请刷新后再操作";

async function correctIp(tx: Tx, actor: AuditActor, input: Operation<"ip.correct">) {
  const { target, id, updatedAt, registrationIpId } = input;
  await checkIp(tx, registrationIpId, null, true);
  const query = { where: { id }, select: { registrationIpId: true, updatedAt: true } };
  const current =
    target === "mailbox"
      ? await tx.mailbox.findUnique(query)
      : target === "ai_account"
        ? await tx.aiAccount.findUnique(query)
        : await tx.paymentAccount.findUnique(query);
  if (!current || current.updatedAt.toISOString() !== updatedAt) throw new ResourceError(stale);
  if (current.registrationIpId === registrationIpId) return { id };
  const change = {
    where: { id, updatedAt: current.updatedAt },
    data: { registrationIpId, updatedAt: new Date(Math.max(Date.now(), +current.updatedAt + 1)) },
  };
  if (target === "mailbox") await tx.mailbox.update(change);
  else if (target === "ai_account") await tx.aiAccount.update(change);
  else await tx.paymentAccount.update(change);
  await writeAudit(tx, {
    ...actor,
    action: target + ".registration",
    targetType: target,
    targetId: id,
    before: { registrationIpId: current.registrationIpId },
    after: { registrationIpId },
  });
  return { id };
}

// A reviewed batch can only fill gaps. A concurrent edit invalidates the whole selection.
async function backfill(tx: Tx, actor: AuditActor, input: Operation<"ip.backfill">) {
  const { id, version, records } = input;
  const ip = await tx.proxyExit.findUnique({ where: { id, version }, select: { id: true } });
  if (!ip) throw new ResourceError(stale);
  for (const row of records) {
    const updatedAt = new Date(row.updatedAt);
    const change = {
      where: { id: row.id, updatedAt, registrationIpId: null },
      data: { registrationIpId: id, updatedAt: new Date(Math.max(Date.now(), +updatedAt + 1)) },
    };
    const saved =
      row.target === "mailbox"
        ? await tx.mailbox.updateMany(change)
        : row.target === "ai_account"
          ? await tx.aiAccount.updateMany(change)
          : await tx.paymentAccount.updateMany(change);
    if (saved.count !== 1) throw new ResourceError("部分账号已变更或已登记 IP，本批未保存，请刷新核对");
    await writeAudit(tx, {
      ...actor,
      action: row.target + ".registration",
      targetType: row.target,
      targetId: row.id,
      before: { registrationIpId: null },
      after: { registrationIpId: id },
    });
  }
  await writeAudit(tx, {
    ...actor,
    action: "ip.backfill",
    targetType: "ip",
    targetId: id,
    after: { records: records.map((r) => ({ target: r.target, id: r.id })) },
  });
  return { id };
}

type ResourceWrite = Exclude<
  Mutation,
  Operation<"ip.correct" | "ip.backfill" | "gift.redeem" | "phone.reveal" | "gift.reveal">
>;
async function persist(tx: Tx, input: ResourceWrite) {
  const select = { id: true };
  const increment = { increment: 1 };
  switch (input.op) {
    case "ip.create": {
      const { address, provider, region, protocol, host, port, expiresOn, status, note } = input;
      return tx.proxyExit.create({
        data: { address, provider, region, protocol, host, port, expiresOn, status, note },
        select,
      });
    }
    case "ip.edit": {
      const { id, version, provider, region, protocol, host, port, expiresOn, status, note } = input;
      return tx.proxyExit.update({
        where: { id, version },
        data: { provider, region, protocol, host, port, expiresOn, status, note, version: increment },
        select,
      });
    }
    case "phone.create": {
      const { number, label, region, expiresOn, status } = input;
      return tx.phoneLine.create({
        data: { ...phoneData(number), label, region, expiresOn, status },
        select,
      });
    }
    case "phone.edit": {
      const { id, version, label, region, expiresOn, status } = input;
      return tx.phoneLine.update({
        where: { id, version },
        data: { label, region, expiresOn, status, version: increment },
        select,
      });
    }
    case "recovery.create": {
      const { email, capacity, status } = input;
      const key = inboxKey(email);
      if (key.startsWith("@")) throw new ResourceError("请检查邮箱地址");
      return tx.recoveryInbox.create({
        data: { email, inboxKey: key, capacity, status, verifiedAt: status === "ACTIVE" ? new Date() : null },
        select,
      });
    }
    case "recovery.edit": {
      const { id, version, capacity, status } = input;
      return tx.recoveryInbox.update({
        where: { id, version },
        data: {
          capacity,
          status,
          verifiedAt: status === "ACTIVE" ? new Date() : undefined,
          version: increment,
        },
        select,
      });
    }
    case "card.create": {
      const { label, issuer, network, expiresOn, lastFour, status } = input;
      return tx.fundingCard.create({ data: { label, issuer, network, expiresOn, lastFour, status }, select });
    }
    case "card.edit": {
      const { id, version, label, issuer, network, expiresOn, status } = input;
      return tx.fundingCard.update({
        where: { id, version },
        data: { label, issuer, network, expiresOn, status, version: increment },
        select,
      });
    }
    case "gift.create":
    case "gift.edit":
      return saveGift(tx, input);
  }
}

async function save(tx: Tx, input: Mutation, actor: AuditActor) {
  if (input.op === "ip.correct") return correctIp(tx, actor, input);
  if (input.op === "ip.backfill") return backfill(tx, actor, input);
  if (input.op === "gift.redeem") return redeem(tx, actor, input);
  const targetType = input.op.split(".")[0];
  if (input.op === "phone.reveal" || input.op === "gift.reveal") {
    const { id } = input;
    let value;
    if (input.op === "gift.reveal") {
      const gift = await tx.appleGiftCard.findUnique({
        where: { id },
        select: { codeEnc: true, status: true },
      });
      if (!gift || gift.status !== "AVAILABLE") throw new ResourceError("仅待兑换的礼品卡可查看兑换编号");
      value = readProtected("gift", id, gift.codeEnc);
    } else {
      const phone = await tx.phoneLine.findUnique({ where: { id }, select: { numberEnc: true } });
      if (!phone) throw new ResourceError(stale);
      value = readProtected("phone", id, phone.numberEnc);
    }
    await writeAudit(tx, { ...actor, action: input.op, targetType, targetId: id });
    return { value };
  }
  const saved = await persist(tx, input);
  await writeAudit(tx, {
    ...actor,
    action: input.op,
    targetType,
    targetId: saved.id,
    after: {
      status: input.status,
      ...("capacity" in input ? { capacity: input.capacity } : {}),
      ...("amount" in input
        ? { amount: input.amount, currency: input.currency, fundingCardId: input.fundingCardId }
        : {}),
      version: "version" in input ? input.version + 1 : 0,
    },
  });
  return saved;
}

export async function mutateResource(input: Mutation, actor: AuditActor) {
  try {
    return await prisma.$transaction((tx) => save(tx, input, actor), { timeout: 10000 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002")
        throw new ResourceError("记录重复，请检查 IP、手机号、独立收件箱、卡片名称或兑换编号");
      if (["P2025", "P2034", "P1008", "P2028"].includes(error.code)) throw new ResourceError(stale);
    }
    throw error;
  }
}
