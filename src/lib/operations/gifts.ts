import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { writeAudit, type AuditActor } from "../audit";
import { recordEntry } from "../payment-accounts";
import type { Operation } from "./input";
import { protect, ResourceError } from "./registration";
import { businessDate, effectiveStatus } from "./shared";

type Tx = Prisma.TransactionClient;

export function storeRegion(region: string | null) {
  if (!region) return "";
  const value = region.trim().toUpperCase();
  const names: Record<string, string> = {
    美国: "US",
    美区: "US",
    USA: "US",
    "UNITED STATES": "US",
    香港: "HK",
    港区: "HK",
    日本: "JP",
    日区: "JP",
    英国: "GB",
    UK: "GB",
    中国: "CN",
    中国大陆: "CN",
    新加坡: "SG",
    加拿大: "CA",
    土耳其: "TR",
    印度: "IN",
    台湾: "TW",
    澳大利亚: "AU",
  };
  return names[value] ?? value;
}

export async function saveGift(tx: Tx, input: Operation<"gift.create" | "gift.edit">) {
  const { fundingCardId, cost, costCurrency, region, amount, currency, purchasedOn, status } = input;
  if ((cost === null) !== (costCurrency === null)) throw new ResourceError("请同时填写实付金额和实付币种");
  const previous =
    input.op === "gift.edit"
      ? await tx.appleGiftCard.findUnique({
          where: { id: input.id },
          select: { fundingCardId: true, version: true, status: true },
        })
      : null;
  if (
    input.op === "gift.edit" &&
    (!previous || previous.version !== input.version || previous.status === "REDEEMED")
  )
    throw new ResourceError("礼品卡已兑换或资料已更新，请刷新");
  if (fundingCardId && previous?.fundingCardId !== fundingCardId) {
    const card = await tx.fundingCard.findUnique({ where: { id: fundingCardId } });
    if (!card || effectiveStatus(card, purchasedOn) !== "ACTIVE")
      throw new ResourceError("请检查购卡信用卡状态和购买日期");
  }
  const fields = { fundingCardId, cost, costCurrency, region, amount, currency, purchasedOn, status };
  if (input.op === "gift.edit") {
    return tx.appleGiftCard.update({
      where: { id: input.id, version: input.version },
      data: { ...fields, version: { increment: 1 } },
      select: { id: true },
    });
  }
  const id = randomUUID();
  const { encrypted, ...masked } = protect("gift", id, input.code);
  return tx.appleGiftCard.create({
    data: { ...fields, id, stockNo: "GC-" + id.substring(0, 8).toUpperCase(), codeEnc: encrypted, ...masked },
    select: { id: true },
  });
}

export async function redeem(tx: Tx, actor: AuditActor, input: Operation<"gift.redeem">) {
  const { id, version, accountId, accountVersion, redeemedAt, mode } = input;
  const gift = await tx.appleGiftCard.findUnique({
    where: { id },
    select: {
      status: true,
      version: true,
      amount: true,
      currency: true,
      region: true,
      stockNo: true,
      purchasedOn: true,
    },
  });
  if (!gift || gift.status !== "AVAILABLE" || gift.version !== version)
    throw new ResourceError("礼品卡已兑换、暂停或发生变化，请刷新核对");
  if (gift.purchasedOn > businessDate(new Date(redeemedAt)))
    throw new ResourceError("兑换时间不能早于购买日期");
  const a = await tx.paymentAccount.findUnique({
    where: { id: accountId },
    select: { provider: true, status: true, currency: true, balance: true, region: true, updatedAt: true },
  });
  if (!a || a.provider !== "APPLE" || a.updatedAt.toISOString() !== accountVersion)
    throw new ResourceError("苹果账号资料已变更，请刷新后重新选择");
  if (storeRegion(a.region) !== gift.region || (a.currency && a.currency !== gift.currency))
    throw new ResourceError("礼品卡与苹果账号的地区或币种不匹配");
  let entryId: number | null = null;
  if (mode === "CREDIT") {
    if (a.status !== "ACTIVE") throw new ResourceError("只能向状态正常的苹果账号登记充值");
    const next = new Prisma.Decimal(a.balance ?? 0).plus(gift.amount);
    if (next.gte("1000000000000")) throw new ResourceError("入账后余额超出范围");
    const balance = next.toFixed(Math.max(2, next.decimalPlaces()));
    const entry = await recordEntry(
      tx,
      actor,
      accountId,
      a.balance,
      balance,
      gift.currency,
      "TOPUP",
      "礼品卡 " + gift.stockNo,
    );
    if (!entry) throw new ResourceError("无法生成礼品卡流水");
    entryId = entry.id;
    await tx.paymentAccount.update({
      where: { id: accountId, updatedAt: a.updatedAt },
      data: {
        balance,
        currency: gift.currency,
        updatedAt: new Date(Math.max(Date.now(), +a.updatedAt + 1)),
      },
    });
    await writeAudit(tx, {
      ...actor,
      action: "payment_account.gift",
      targetType: "payment_account",
      targetId: accountId,
      before: { balance: a.balance },
      after: { balance, currency: gift.currency, giftId: id, entryId },
    });
  } else if (!a.currency || a.balance === null) {
    throw new ResourceError("补录历史兑换前，请先核对并登记账号余额");
  }
  // The card version, unique ledger reference and account version change in the same transaction.
  await tx.appleGiftCard.update({
    where: { id, version, status: "AVAILABLE" },
    data: { status: "REDEEMED", accountId, entryId, redeemedAt, version: { increment: 1 } },
  });
  await writeAudit(tx, {
    ...actor,
    action: mode === "CREDIT" ? "gift.redeem" : "gift.history",
    targetType: "gift",
    targetId: id,
    after: { accountId, entryId, amount: gift.amount, currency: gift.currency, redeemedAt },
  });
  return { id };
}
