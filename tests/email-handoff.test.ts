import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sellAccountStock } from "@/lib/account-stock";
import { prisma } from "@/lib/db";
import { advanceEmailHandoff, readEmailHandoff } from "@/lib/email-handoff";
import { emailHandoffConfig } from "@/lib/email-handoff-config";
import { cloudflareEmailRouting, type EmailRouting } from "@/lib/cloudflare-email-routing";
import { handleCustomerDelivery } from "@/lib/order-delivery";
import { createOrderFromItems } from "@/lib/orders";
import { confirmOrderPayment } from "@/lib/payments/confirm";

beforeEach(() => {
  vi.stubEnv("AISUBSCR_ENV", "staging");
  vi.stubEnv("AISUBSCR_SALES_MODE", "demo");
});
afterEach(() => vi.unstubAllEnvs());

async function setup(checkBuyerScope = false) {
  const key = crypto.randomUUID();
  const buyer = await prisma.user.create({
    data: { email: `buyer-${key}@example.invalid`, passwordHash: "fixture" },
  });
  const product = await prisma.product.create({
    data: {
      name: "Email handoff fixture", description: "Isolated checkout", priceCents: 100, usesAccountStock: true,
    },
  });
  const alias = `${key}@example.invalid`;
  const account = await prisma.aiAccount.create({
    data: {
      platform: "Claude", platformKey: "claude", accountRef: alias, accountRefKey: alias,
      checkStatus: "ACTIVE", checkedAt: new Date(), productId: product.id,
    },
  });
  for (const [name, value] of Object.entries({
    ENABLED: "1", TOKEN: "a-fixture-token-for-tests",
    CF_ACCOUNT: "1".repeat(32), CF_ZONE: "2".repeat(32), CF_RULE: "3".repeat(32), ACCOUNT_ID: account.id,
    ALIAS: alias, SOURCE: "before@example.invalid", RECIPIENT: "receiver@example.invalid", BUYER: buyer.email,
  })) vi.stubEnv("AISUBSCR_EMAIL_HANDOFF_" + name, value);
  const config = emailHandoffConfig()!;
  if (checkBuyerScope) {
    const other = await prisma.user.create({
      data: { email: `other-${key}@example.invalid`, passwordHash: "fixture" },
    });
    await expect(createOrderFromItems(other.id, [{ productId: product.id, quantity: 1 }])).rejects.toThrow("OUT_OF_STOCK");
  }
  const order = await createOrderFromItems(buyer.id, [{ productId: product.id, quantity: 1 }]);
  return { buyer, order, config, account };
}

async function pay(order: Awaited<ReturnType<typeof createOrderFromItems>>) {
  expect(await confirmOrderPayment({
    provider: "MOCK", providerEventId: "handoff-" + order.id, orderNo: order.orderNo,
    amountCents: order.totalCents, method: "MOCK", success: true,
  })).toMatchObject({ ok: true });
}

it("completes the mock order only after verification and routing, without buyer confirmation", async () => {
  const { buyer, order, config, account } = await setup(true);
  const destination = { id: "4".repeat(32), email: config.recipient, verified: null as string | null };
  let target = config.source;
  const routing = {
    findOrAddDestination: vi.fn(async () => destination),
    readDestination: vi.fn(async () => destination),
    readTarget: vi.fn(async () => target),
    switchToRecipient: vi.fn(async () => { target = config.recipient; }),
  } satisfies EmailRouting;

  expect(await advanceEmailHandoff(config, routing)).toBe("idle");
  expect(routing.readTarget).not.toHaveBeenCalled();
  await pay(order);
  vi.stubEnv("AISUBSCR_EMAIL_HANDOFF_TOKEN", "");
  expect(await readEmailHandoff(order.id, buyer.id)).toEqual({ status: "PREPARING", recipient: config.recipient });
  expect(await readEmailHandoff(order.id, "another-buyer")).toBeNull();
  await expect(handleCustomerDelivery(order.id, buyer.id, { action: "demo" }, {
    actorId: buyer.id, actorEmail: buyer.email,
  }, { planName: "sample", instructions: "sample" })).rejects.toThrow("ORDER_DELIVERY_CONFLICT");

  expect(await advanceEmailHandoff(config, routing)).toBe("verification");
  expect(await advanceEmailHandoff(config, routing)).toBe("verification");
  expect(routing.findOrAddDestination).toHaveBeenCalledTimes(1);
  expect(routing.switchToRecipient).not.toHaveBeenCalled();
  expect(await readEmailHandoff(order.id, buyer.id)).toEqual({ status: "VERIFYING", recipient: config.recipient });
  expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({ status: "PAID" });
  destination.verified = new Date().toISOString();

  expect(await advanceEmailHandoff(config, routing)).toBe("completed");
  expect(await advanceEmailHandoff(config, routing)).toBe("idle");
  expect(routing.switchToRecipient).toHaveBeenCalledTimes(1);
  expect(await prisma.aiAccount.findUnique({ where: { id: account.id } })).toMatchObject({ stockStatus: "SOLD" });
  expect(await prisma.order.findUnique({ where: { id: order.id }, include: { delivery: true } })).toMatchObject({
    status: "COMPLETED", delivery: { confirmedAt: null, publishedAt: expect.any(Date) },
  });
  expect(await readEmailHandoff(order.id, buyer.id)).toMatchObject({ status: "COMPLETED", loginEmail: config.alias });
  expect(await readEmailHandoff(order.id, "another-buyer")).toBeNull();
  expect(await prisma.auditLog.count({ where: { targetId: order.id, action: "order.email_handoff_complete" } })).toBe(1);
  expect(await prisma.auditLog.count({ where: { targetId: order.id, action: "order.delivery_confirm" } })).toBe(0);
});

it("reconciles a switch that succeeded before a provider timeout", async () => {
  const { buyer, order, config } = await setup();
  await pay(order);
  const destination = { id: "4".repeat(32), email: config.recipient, verified: new Date().toISOString() };
  let target = config.source;
  let changes = 0;
  const routing: EmailRouting = {
    findOrAddDestination: async () => destination,
    readDestination: async () => destination,
    readTarget: async () => target,
    switchToRecipient: async () => {
      if (target === config.recipient) return;
      target = config.recipient;
      changes++;
      throw new Error("provider timeout");
    },
  };
  expect(await advanceEmailHandoff(config, routing)).toBe("verification");
  expect(await advanceEmailHandoff(config, routing)).toBe("retry");
  expect(await readEmailHandoff(order.id, buyer.id)).toEqual({ status: "SWITCHING", recipient: config.recipient });
  expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({ status: "PAID" });
  expect(await advanceEmailHandoff(config, routing)).toBe("completed");
  expect(changes).toBe(1);
  expect(await readEmailHandoff(order.id, buyer.id)).toMatchObject({ status: "COMPLETED" });
});

async function alreadyDelivered() {
  const fixture = await setup();
  const { order, account, config } = fixture;
  await pay(order);
  const now = new Date();
  const destination = { id: "4".repeat(32), email: config.recipient, verified: now.toISOString() };
  await prisma.$transaction(async (tx) => {
    await sellAccountStock(tx, order.id, now);
    await tx.orderDelivery.update({
      where: { orderId: order.id }, data: { version: 1, publishedAt: now },
    });
    await tx.orderEmailHandoff.create({
      data: {
        orderId: order.id, aiAccountId: account.id, recipient: config.recipient, status: "DELIVERED",
        destinationId: destination.id, switchStartedAt: now, deliveredAt: now,
      },
    });
  });
  const routing = {
    findOrAddDestination: vi.fn(async () => destination),
    readDestination: vi.fn(async () => ({ ...destination, verified: destination.verified as string | null })),
    readTarget: vi.fn(async () => config.recipient),
    switchToRecipient: vi.fn(async () => {}),
  } satisfies EmailRouting;
  return { ...fixture, routing, destination };
}

it("finishes a previously delivered order by reading the live binding only", async () => {
  const { buyer, order, config, routing } = await alreadyDelivered();
  expect(await readEmailHandoff(order.id, buyer.id)).toMatchObject({ status: "DELIVERED" });
  await expect(handleCustomerDelivery(order.id, buyer.id, {
    action: "confirm", version: 1, checks: { login: true, plan: true, use: true },
  }, { actorId: buyer.id, actorEmail: buyer.email }, { planName: "sample", instructions: "sample" }))
    .rejects.toThrow("ORDER_DELIVERY_CONFLICT");

  expect(await advanceEmailHandoff(config, routing)).toBe("completed");
  expect(await advanceEmailHandoff(config, routing)).toBe("idle");
  expect(routing.readTarget).toHaveBeenCalledTimes(1);
  expect(routing.readDestination).toHaveBeenCalledTimes(1);
  expect(routing.findOrAddDestination).not.toHaveBeenCalled();
  expect(routing.switchToRecipient).not.toHaveBeenCalled();
  expect(await readEmailHandoff(order.id, buyer.id)).toMatchObject({ status: "COMPLETED" });
  expect(await prisma.orderDelivery.findUnique({ where: { orderId: order.id } })).toMatchObject({
    version: 1, confirmedAt: null,
  });
});

it.each(["address no longer verified", "forwarding changed"])("keeps a delivered order open when %s", async (reason) => {
  const { buyer, order, config, routing, destination } = await alreadyDelivered();
  if (reason === "forwarding changed") routing.readTarget.mockResolvedValue(config.source);
  else routing.readDestination.mockResolvedValue({ ...destination, verified: null });
  expect(await advanceEmailHandoff(config, routing)).toBe("attention");
  expect(routing.findOrAddDestination).not.toHaveBeenCalled();
  expect(routing.switchToRecipient).not.toHaveBeenCalled();
  expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({ status: "PAID" });
  expect(await readEmailHandoff(order.id, buyer.id)).toEqual({ status: "ATTENTION", recipient: config.recipient });
});

it("refuses to update an unexpected routing match", async () => {
  const { config } = await setup();
  const fetch = vi.fn(async () => Response.json({
    success: true,
    result: {
      id: config.ruleId, enabled: true, source: "api",
      actions: [{ type: "forward", value: [config.source] }],
      matchers: [{ type: "literal", field: "to", value: "another@example.invalid" }],
    },
  }));
  vi.stubGlobal("fetch", fetch);
  try {
    await expect(cloudflareEmailRouting(config).switchToRecipient()).rejects.toThrow("EMAIL_ROUTE_CONFLICT");
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
