import { afterEach, expect, it, vi } from "vitest";
import { accountStockForProducts } from "@/lib/account-stock";
import { checkoutCartKey } from "@/lib/checkout";
import { prisma } from "@/lib/db";
import { checkoutMethods, getPaymentProvider } from "@/lib/payments";
import { confirmOrderPayment } from "@/lib/payments/confirm";
import { createOrderFromItems } from "@/lib/orders";
import { expireDueOrders } from "@/lib/order-expiry";
import { saveOrderDelivery } from "@/lib/order-delivery";
import { offerVersion } from "@/lib/offer-terms";

afterEach(() => vi.unstubAllEnvs());

async function fixtures() {
  const key = crypto.randomUUID();
  const user = await prisma.user.create({ data: { email: key + "@example.invalid", passwordHash: "fixture" } });
  const product = await prisma.product.create({
    data: {
      name: "演练周期", description: "测试库存", priceCents: 12900, usesAccountStock: true,
      accessDays: 30, deliveryMinutes: 60, supportTerms: "演练售后条款",
    },
  });
  const account = await prisma.aiAccount.create({
    data: {
      platform: "演练", platformKey: "演练", accountRef: key, accountRefKey: key,
      checkStatus: "ACTIVE", checkedAt: new Date(), productId: product.id,
    },
  });
  return { user, product, account, items: [{ productId: product.id, quantity: 1 }] };
}

it("closes checkout when the live adapter cannot start a charge", async () => {
  vi.stubEnv("AISUBSCR_ENV", "");
  vi.stubEnv("AISUBSCR_SALES_MODE", "live");
  vi.stubEnv("PAYMENT_PROVIDER", "alipay");
  expect(checkoutMethods()).toEqual([]);
  expect(getPaymentProvider("MOCK")).toBeNull();
  expect(getPaymentProvider("ALIPAY")).toBeNull();
  const { user, items, account } = await fixtures();
  await expect(createOrderFromItems(user.id, items)).rejects.toThrow("CHECKOUT_PAUSED");
  expect(await prisma.order.count({ where: { userId: user.id } })).toBe(0);
  expect(await prisma.aiAccount.findUnique({ where: { id: account.id } })).toMatchObject({ orderItemId: null });
});

it("reserves the last checked account once, returns an unpaid hold, and keeps delivery tied to its order", async () => {
  vi.stubEnv("AISUBSCR_ENV", "staging");
  const { user, product, account, items } = await fixtures();
  await prisma.aiAccount.create({
    data: {
      platform: "演练", platformKey: "演练", accountRef: account.accountRef + "-banned",
      accountRefKey: account.accountRefKey + "-banned", checkStatus: "BANNED", checkedAt: new Date(), productId: product.id,
    },
  });
  expect((await accountStockForProducts([product]))[0].stock).toBe(1);
  const attempts = await Promise.allSettled([createOrderFromItems(user.id, items), createOrderFromItems(user.id, items)]);
  const accepted = attempts.filter((result) => result.status === "fulfilled");
  expect(accepted).toHaveLength(1);
  expect(await prisma.order.count({ where: { userId: user.id } })).toBe(1);
  if (!accepted[0]) throw new Error("No checkout was accepted");
  const held = accepted[0].value;
  expect(await prisma.aiAccount.findUnique({ where: { id: account.id } })).toMatchObject({ orderItemId: held.items[0].id, stockStatus: "IN_STOCK" });
  expect((await accountStockForProducts([product]))[0].stock).toBe(0);
  expect(held.items[0]).toMatchObject({ accessDays: 30, deliveryMinutes: 60, supportTerms: product.supportTerms });
  await prisma.order.update({ where: { id: held.id }, data: { expiresAt: new Date(Date.now() - 1_000) } });
  await expireDueOrders();
  expect(await prisma.aiAccount.findUnique({ where: { id: account.id } })).toMatchObject({ orderItemId: null });
  const order = await createOrderFromItems(user.id, items);
  expect(await confirmOrderPayment({
    orderNo: order.orderNo, provider: "MOCK", providerEventId: "account-sale-" + order.id,
    amountCents: order.totalCents, method: "MOCK", success: true,
  })).toMatchObject({ ok: true, applied: true });
  const delivery = { action: "publish" as const, version: 0, planName: product.name, subscriptionEndsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), instructions: "演练指引" };
  const actor = { actorId: user.id, actorEmail: user.email };
  await prisma.aiAccount.update({ where: { id: account.id }, data: { checkStatus: "BANNED" } });
  await expect(saveOrderDelivery(order.id, delivery, actor)).rejects.toThrow("ACCOUNT_UNAVAILABLE");
  expect(await prisma.orderDelivery.findUnique({ where: { orderId: order.id } })).toMatchObject({ publishedAt: null });
  await prisma.aiAccount.update({ where: { id: account.id }, data: { checkStatus: "ACTIVE", checkedAt: new Date() } });
  await saveOrderDelivery(order.id, delivery, actor);
  expect(await prisma.aiAccount.findUnique({ where: { id: account.id } })).toMatchObject({
    orderItemId: order.items[0].id, stockStatus: "SOLD",
  });
  expect((await accountStockForProducts([product]))[0].stock).toBe(0);
});

it("invalidates a checkout quote when the delivery promise changes", async () => {
  vi.stubEnv("AISUBSCR_ENV", "staging");
  const { user, product, account, items } = await fixtures();
  const cartKey = checkoutCartKey([{ ...items[0], unitPriceCents: product.priceCents, offerVersion: offerVersion(product) }]);
  await prisma.product.update({ where: { id: product.id }, data: { deliveryMinutes: 90 } });
  await expect(createOrderFromItems(user.id, items, { expected: { cartKey, totalCents: product.priceCents } }))
    .rejects.toThrow("CHECKOUT_CHANGED");
  expect(await prisma.aiAccount.findUnique({ where: { id: account.id } })).toMatchObject({ orderItemId: null });
});

it("keeps mock callbacks away from live orders and notices tied to their original order", async () => {
  vi.stubEnv("AISUBSCR_ENV", "staging");
  const { user, items } = await fixtures();
  const demo = await createOrderFromItems(user.id, items);
  const notice = {
    orderNo: demo.orderNo, provider: "MOCK", providerEventId: "cross-" + demo.id,
    amountCents: demo.totalCents, method: "MOCK", success: true,
  };
  expect(await confirmOrderPayment(notice)).toMatchObject({ ok: true, applied: true });
  const live = await prisma.order.create({
    data: { orderNo: "LIVE-" + demo.id, userId: user.id, totalCents: demo.totalCents, salesMode: "LIVE", paymentProvider: "ALIPAY" },
  });
  expect(await confirmOrderPayment({ ...notice, orderNo: live.orderNo })).toMatchObject({ ok: false, reason: "STATE" });
  expect(await confirmOrderPayment({ ...notice, orderNo: live.orderNo, providerEventId: "new-" + demo.id })).toMatchObject({ ok: false, reason: "STATE" });
  expect(await prisma.order.findUnique({ where: { id: live.id } })).toMatchObject({ status: "PENDING" });
});

it("keeps production demo orders from taking an available account", async () => {
  vi.stubEnv("AISUBSCR_ENV", "");
  vi.stubEnv("AISUBSCR_SALES_MODE", "demo");
  const { user, product, items, account } = await fixtures();
  expect(checkoutMethods()).toEqual(["MOCK"]);
  await expect(createOrderFromItems(user.id, items)).rejects.toThrow("CHECKOUT_PAUSED");
  expect(await prisma.order.count({ where: { userId: user.id } })).toBe(0);
  expect(await prisma.aiAccount.findUnique({ where: { id: account.id } })).toMatchObject({
    orderItemId: null, stockStatus: "IN_STOCK",
  });
  expect((await accountStockForProducts([product]))[0].stock).toBe(1);
});
