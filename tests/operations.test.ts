import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/admin/resources/route";
import { POST as login } from "@/app/api/auth/login/route";
import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { changeMail, schema } from "@/lib/mailboxes";
import { aiAccountCreate, createAiAccount, aiAccountAdminEdit, editAiAccount } from "@/lib/ai-accounts";
import { reviewAccount, reviewSelect, taskTotals, workItems } from "@/lib/operations/worklist";
import {
  changePaymentBinding,
  contacts,
  createPaymentAccount,
  paymentAccountCreate,
  paymentAccountEdit,
  updatePaymentAccount,
} from "@/lib/payment-accounts";
import { linkedRecords } from "@/lib/operations/impact";
import { resourceInventory } from "@/lib/operations/inventory";
import { registrationChoices } from "@/lib/operations/registration";
import { mutateResource } from "@/lib/operations/mutations";
import { resourceMutation } from "@/lib/operations/input";
import { businessDate } from "@/lib/operations/shared";
import { jsonRequest } from "./http";

const path = "/api/admin/resources";
const email = () => crypto.randomUUID() + "@example.invalid";
const proxy = {
  provider: "Example",
  region: "US",
  protocol: "SOCKS5",
  host: "proxy.example.invalid",
  port: 3128,
  expiresOn: null,
  status: "ACTIVE",
  note: null,
};
const gift = {
  op: "gift.create",
  code: "DEMO-1234-ABCD-0000",
  region: "US",
  currency: "USD",
  amount: "10.05",
  purchasedOn: "2024-01-01",
  cost: "71.2",
  costCurrency: "CNY",
  fundingCardId: null,
  status: "AVAILABLE",
};
const card = {
  op: "card.create",
  network: "Visa",
  issuer: "Fixture",
  label: "Example",
  lastFour: "0123",
  expiresOn: "2035-12",
  status: "ACTIVE",
};
const store = () => ({
  email: email(),
  provider: "APPLE",
  status: "ACTIVE",
  region: "US",
  registeredAt: null,
  balance: "1.15",
  currency: "USD",
  note: null,
});
let actor: { actorId: string; actorEmail: string };
const act = (body: object) => mutateResource(resourceMutation.parse(body), actor);
async function add(body: object) {
  const r = await act(body);
  if (!("id" in r)) throw Error("Expected id");
  return r.id;
}
const addStore = (values: object = {}) =>
  createPaymentAccount(paymentAccountCreate.parse({ ...store(), ...values, password: "fixture" }), actor);
const register = (rows: object[], op = "create") =>
  changeMail(schema.parse({ op, batch: "local", rows }), actor);
async function redemption(id: string, accountId: string) {
  const account = await prisma.paymentAccount.findUniqueOrThrow({ where: { id: accountId } });
  return {
    op: "gift.redeem",
    mode: "CREDIT",
    id,
    version: 0,
    accountId,
    accountVersion: account.updatedAt.toISOString(),
    redeemedAt: new Date().toISOString(),
  };
}

beforeEach(async () => {
  vi.stubEnv("PAYMENT_ACCOUNT_ENCRYPTION_KEY", "e3".repeat(32));
  vi.stubEnv("AISUBSCR_ENV", "staging");
  const user = await prisma.user.create({ data: { email: email(), passwordHash: "local", role: "ADMIN" } });
  actor = { actorId: user.id, actorEmail: user.email };
});
afterEach(() => vi.unstubAllEnvs());

it("gates choices, writes and reveals by environment, role and origin", async () => {
  const read = () => GET(jsonRequest(path + "?choices=phone"));
  const write = (body: object, headers?: Record<string, string>) =>
    POST(jsonRequest(path, { body, headers }));
  vi.stubEnv("AISUBSCR_ENV", "");
  expect((await read()).status).toBe(404);
  expect((await write(card)).status).toBe(404);
  vi.stubEnv("AISUBSCR_ENV", "staging");
  expect((await read()).status).toBe(401);
  expect((await GET(jsonRequest(path + "?inventory=gift"))).status).toBe(401);
  const password = "local-admin-password";
  await prisma.user.update({
    where: { id: actor.actorId },
    data: { passwordHash: await hashPassword(password), role: "USER" },
  });
  const signIn = () => login(jsonRequest("/api/auth/login", { body: { email: actor.actorEmail, password } }));
  expect((await signIn()).ok).toBe(true);
  expect((await write({ op: "gift.reveal", id: "missing" })).status).toBe(403);
  await prisma.user.update({ where: { id: actor.actorId }, data: { role: "ADMIN" } });
  await signIn();
  expect((await read()).headers.get("cache-control")).toContain("no-store");
  expect((await GET(jsonRequest(path + "?inventory=unknown"))).status).toBe(400);
  const inventory = await GET(jsonRequest(path + "?inventory=gift"));
  expect(inventory.status).toBe(200);
  expect(inventory.headers.get("cache-control")).toContain("no-store");
  expect(await inventory.json()).toMatchObject({ kind: "gift" });
  expect((await GET(jsonRequest(path + "?inventory=card&item=missing"))).status).toBe(404);
  expect((await write(card, { origin: "https://other.example.invalid" })).status).toBe(403);
  expect((await write({ ...card, pan: "unwanted" })).status).toBe(400);
  expect((await write({ ...card, label: "1234 5678 1234 5678" })).status).toBe(400);
  expect((await write({ ...card, cvv: "123" })).status).toBe(400);
  expect((await write({ ...proxy, op: "ip.create", address: "999.0.0.0" })).status).toBe(400);
  expect(
    (await write({ ...proxy, op: "ip.create", address: "203.0.113.1", host: "x:password@example.invalid" }))
      .status,
  ).toBe(400);
});

it("distinguishes actual registration from dependencies and preserves history for a sold AI account", async () => {
  const id = await add({ op: "ip.create", ...proxy, address: "2001:0DB8:0000:0000::1" });
  expect((await prisma.proxyExit.findUniqueOrThrow({ where: { id } })).address).toBe("2001:db8::1");
  await expect(add({ op: "ip.create", ...proxy, address: "2001:db8::1" })).rejects.toThrow("重复");
  const address = email();
  await register([{ email: address, registrationIpId: id, health: "ACTIVE" }]);
  const ai = await createAiAccount(aiAccountCreate.parse({ platform: "GPT", accountRef: address }), actor);
  const apple = await addStore({ registrationIpId: id });
  await changePaymentBinding(apple, { aiAccountId: ai.id, service: "GPT", expectedAiAccountId: null }, actor);
  const product = await prisma.product.create({
    data: { name: "Fixture", description: "test", priceCents: 1 },
  });
  const order = await prisma.order.create({
    data: {
      orderNo: crypto.randomUUID(),
      userId: actor.actorId,
      totalCents: 1,
      status: "PAID",
      items: {
        create: {
          productId: product.id,
          productName: product.name,
          quantity: 1,
          unitPriceCents: 1,
          aiAccounts: { connect: { id: ai.id } },
        },
      },
    },
  });
  const sold = await prisma.aiAccount.update({ where: { id: ai.id }, data: { stockStatus: "SOLD" } });
  const groups = await linkedRecords("ip", id);
  expect(groups.map((s) => s.rows.length)).toEqual([1, 1, 1, 1, 1]);
  expect(groups[0].rows[0]).toMatchObject({ direct: false, name: "GPT · " + address });
  expect(groups[3].rows[0].name).toBe(order.orderNo);
  await act({ op: "ip.edit", ...proxy, id, status: "RISK", version: 0 });
  await expect(act({ op: "ip.edit", ...proxy, id, version: 0 })).rejects.toThrow("刷新");
  await expect(addStore({ registrationIpId: id })).rejects.toThrow("风险");
  await expect(register([{ email: email(), registrationIpId: id }])).rejects.toThrow("风险");
  await expect(
    createAiAccount({ accountRef: email(), platform: "GPT", registrationIpId: id }, actor),
  ).rejects.toThrow("风险");
  const correction = {
    op: "ip.correct",
    target: "ai_account",
    id: ai.id,
    updatedAt: sold.updatedAt.toISOString(),
    registrationIpId: id,
  };
  await act(correction);
  await expect(act({ ...correction, registrationIpId: null })).rejects.toThrow("刷新");
  expect((await linkedRecords("ip", id))[0].rows[0].direct).toBe(true);
  expect((await resourceInventory("ip", { status: "RISK", q: "db8" })).rows[0]).toMatchObject({
    _count: { payments: 1, mailboxes: 1, accounts: 1 },
  });
  expect(await prisma.aiAccount.findUnique({ where: { id: ai.id } })).toMatchObject({
    stockStatus: "SOLD",
    orderItemId: sold.orderItemId,
  });
  const now = new Date();
  const list = await workItems(now);
  expect(list.find((i) => i.name === order.orderNo)).toMatchObject({ category: "delivery", type: "待交付" });
  expect(list.find((i) => i.name === "2001:db8::1")).toMatchObject({ category: "risk", priority: 0 });
  const linked = await prisma.aiAccount.findUniqueOrThrow({ where: { id: ai.id }, select: reviewSelect });
  const checks = reviewAccount(linked, actor.actorId, null, now);
  expect(checks.problems).toContain("AI注册 IP 有风险");
  expect(checks.problems).toContain("邮箱归属与客户不一致");
  expect(checks.missing).toContain("苹果账号手机号关联");
});

it("prevents stale or inconsistent subscription dates and flags service coverage before delivery", async () => {
  const a = await createAiAccount({ platform: "GPT", accountRef: email() }, actor);
  const today = businessDate(),
    end = businessDate(new Date(Date.now() + 86400000));
  const dates = {
    subscriptionStartsOn: today,
    subscriptionEndsOn: end,
    updatedAt: a.updatedAt.toISOString(),
  };
  expect(aiAccountAdminEdit.safeParse({ ...dates, subscriptionEndsOn: "2001-01-01" }).success).toBe(false);
  expect((await editAiAccount(a.id, dates, actor)).kind).toBe("ok");
  expect((await editAiAccount(a.id, dates, actor)).kind).toBe("changed");
  const linked = await prisma.aiAccount.findUniqueOrThrow({ where: { id: a.id }, select: reviewSelect });
  expect(reviewAccount(linked, actor.actorId, "2090-01-01").problems).toContain("平台订阅早于客户服务期结束");
  const list = (await workItems()).filter((i) => i.href.endsWith(a.id));
  expect(taskTotals(list)).toEqual({ delivery: 0, risk: 0, check: 1, missing: 1, expiry: 1 });
  vi.stubEnv("AISUBSCR_ENV", "");
  await expect(createAiAccount({ ...dates, platform: "Claude", accountRef: email() }, actor)).rejects.toThrow(
    "测试环境",
  );
});

it("does not leak or drop an existing phone when saving an unrelated change", async () => {
  const values = store();
  const phone = "+447700900011";
  const id = await addStore({ ...values, phone });
  const before = await prisma.paymentAccount.findUniqueOrThrow({ where: { id } });
  expect(before.phoneLineId).not.toBeNull();
  await updatePaymentAccount(
    id,
    paymentAccountEdit.parse({
      ...values,
      note: "updated",
      expectedUpdatedAt: before.updatedAt.toISOString(),
    }),
    actor,
  );
  const after = await prisma.paymentAccount.findUniqueOrThrow({ where: { id } });
  expect(after.phoneLineId).toBe(before.phoneLineId);
  expect(after.phoneEnc).toBe(before.phoneEnc);
  expect(await contacts(id, actor)).toMatchObject({ phone });
  await updatePaymentAccount(
    id,
    paymentAccountEdit.parse({ ...values, phone: null, expectedUpdatedAt: after.updatedAt.toISOString() }),
    actor,
  );
  expect(await prisma.paymentAccount.findUnique({ where: { id } })).toMatchObject({
    phoneEnc: null,
    phoneLineId: null,
  });
});

it("backfills only selected blank IPs in a single audited transaction and rejects stale batches", async () => {
  const id = await add({ op: "ip.create", ...proxy, address: "203.0.113.176" });
  const box = await prisma.mailbox.create({ data: { email: email(), batch: "legacy" } });
  const storeId = await addStore();
  const a = await createAiAccount({ platform: "GPT", accountRef: email() }, actor);
  const candidates = async () => {
    const data = await resourceInventory("ip", { item: id, tab: "backfill" });
    return data.unassigned
      .filter((row) => [box.id, storeId, a.id].includes(row.id))
      .map(({ target, id, updatedAt }) => ({ target, id, updatedAt: updatedAt.toISOString() }));
  };
  const records = await candidates();
  expect(records).toHaveLength(3);
  const batch = { op: "ip.backfill", id, version: 0, records };
  await prisma.aiAccount.update({ where: { id: a.id }, data: { updatedAt: new Date(+a.updatedAt + 1000) } });
  await expect(act(batch)).rejects.toThrow("本批未保存");
  expect(await prisma.mailbox.count({ where: { registrationIpId: id } })).toBe(0);
  expect(await prisma.paymentAccount.count({ where: { registrationIpId: id } })).toBe(0);
  await act({ ...batch, records: await candidates() });
  expect(await candidates()).toHaveLength(0);
  expect((await linkedRecords("ip", id)).slice(0, 3).map((group) => group.rows.length)).toEqual([1, 1, 1]);
  const current = await prisma.mailbox.findUniqueOrThrow({ where: { id: box.id } });
  await expect(
    act({
      ...batch,
      records: [{ target: "mailbox", id: box.id, updatedAt: current.updatedAt.toISOString() }],
    }),
  ).rejects.toThrow("本批未保存");
  expect(
    await prisma.auditLog.count({ where: { targetType: "ip", targetId: id, action: "ip.backfill" } }),
  ).toBe(1);
});

it("only permits an explicit IP correction after mailbox delivery without reopening access", async () => {
  const box = await prisma.mailbox.create({
    data: { email: email(), deliveredAt: new Date(), health: "ACTIVE", batch: "past" },
  });
  const id = await add({ op: "ip.create", ...proxy, address: "198.51.100.222", status: "DISABLED" });
  await act({
    op: "ip.correct",
    target: "mailbox",
    id: box.id,
    updatedAt: box.updatedAt.toISOString(),
    registrationIpId: id,
  });
  expect(await prisma.mailbox.findUnique({ where: { id: box.id } })).toMatchObject({
    registrationIpId: id,
    deliveredAt: box.deliveredAt,
  });
  await expect(
    changeMail(schema.parse({ op: "reveal", id: box.id, field: "secret", purpose: "view" }), actor),
  ).rejects.toThrow("已模拟交付");
});

it("keeps old addresses but counts Gmail aliases once, enforces limits in preview and commit, and clears obsolete secrets", async () => {
  const base = "fixture" + Date.now();
  const recovery = base + "@gmail.com",
    alias = "f." + base.slice(1) + "+extra@googlemail.com";
  const id = await add({ op: "recovery.create", email: recovery, status: "ACTIVE", capacity: 1 });
  await expect(add({ op: "recovery.create", email: alias, status: "ACTIVE", capacity: 5 })).rejects.toThrow(
    "重复",
  );
  const first = { email: email(), recovery: alias, backup: "private" };
  const second = { email: email(), recovery };
  await expect(register([first, second], "preview")).rejects.toThrow("上限");
  await expect(register([first, second], "import")).rejects.toThrow("上限");
  expect(await prisma.mailbox.count({ where: { recoveryId: id } })).toBe(0);
  await register([first]);
  await expect(register([second])).rejects.toThrow("上限");
  const box = await prisma.mailbox.findUniqueOrThrow({ where: { email: first.email } });
  expect(box.recovery).toBe(alias);
  await act({ op: "recovery.edit", id, version: 0, status: "RISK", capacity: 2 });
  await expect(register([second])).rejects.toThrow("风险");
  const next = email();
  await changeMail(
    schema.parse({
      op: "edit",
      id: box.id,
      email: box.email,
      registering: false,
      recovery: next,
      version: box.updatedAt.toISOString(),
    }),
    actor,
  );
  expect(
    await prisma.mailbox.findUnique({ where: { id: box.id }, include: { recoveryInbox: true } }),
  ).toMatchObject({ recoverySecret: null, recoveryInbox: { status: "PENDING", email: next } });
  expect((await linkedRecords("recovery", id)).flatMap((g) => g.rows)).toHaveLength(0);
  await expect(register([{ email: alias, recovery }])).rejects.toThrow("同一收件箱");
});

it("masks international numbers, handles manual input and keeps contact access audited", async () => {
  const number = "+12025550199";
  const data = {
    op: "phone.create",
    label: "US line",
    region: "美国",
    number: "+1 (202) 555-0199",
    status: "ACTIVE",
    expiresOn: null,
  };
  const id = await add(data);
  await expect(add({ ...data, number })).rejects.toThrow("重复");
  const account = await addStore({ phoneLineId: id });
  await addStore({ phone: number });
  const choices = await registrationChoices("phone");
  expect(JSON.stringify(choices)).not.toContain(number);
  expect(JSON.stringify(await resourceInventory("phone", { item: id }))).not.toContain(number);
  expect((await linkedRecords("phone", id)).find((g) => g.title.startsWith("苹果"))?.rows.length).toBe(2);
  expect(await contacts(account, actor)).toMatchObject({ phone: number });
  expect(await act({ op: "phone.reveal", id })).toEqual({ value: number });
  const stored = await prisma.phoneLine.findUniqueOrThrow({ where: { id } });
  expect(stored.numberEnc).not.toContain(number);
  expect(JSON.stringify(await prisma.auditLog.findMany({ where: { actorId: actor.actorId } }))).not.toContain(
    number,
  );
  await act({
    op: "phone.edit",
    id,
    label: data.label,
    region: data.region,
    expiresOn: "2024-01-01",
    status: "ACTIVE",
    version: 0,
  });
  await expect(addStore({ phoneLineId: id })).rejects.toThrow("不可用");
});

describe("gift cards", () => {
  it("credits exact decimals once under simultaneous redemption, protects the code, and links both ledgers", async () => {
    const fundingCardId = await add(card);
    const id = await add({ ...gift, fundingCardId });
    await expect(add({ ...gift, code: gift.code.toLowerCase().replaceAll("-", "") })).rejects.toThrow("重复");
    const secret = gift.code.replaceAll("-", "");
    expect(JSON.stringify(await resourceInventory("gift", { item: id }))).not.toContain(secret);
    expect(await act({ op: "gift.reveal", id })).toEqual({ value: gift.code });
    const account = await addStore(),
      other = await addStore();
    const input = await redemption(id, account),
      otherInput = await redemption(id, other);
    const results = await Promise.allSettled([act(input), act(otherInput)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const done = await prisma.appleGiftCard.findUniqueOrThrow({
      where: { id },
      include: { entry: true, account: true },
    });
    expect(done).toMatchObject({
      status: "REDEEMED",
      entry: { kind: "TOPUP", delta: "10.05", balance: "11.20" },
      account: { balance: "11.20" },
    });
    expect(done.entry?.accountId).toBe(done.accountId);
    expect(
      await prisma.paymentEntry.count({ where: { kind: "TOPUP", accountId: { in: [account, other] } } }),
    ).toBe(1);
    await expect(act(input)).rejects.toThrow("已兑换");
    await expect(act({ op: "gift.reveal", id })).rejects.toThrow("待兑换");
    expect(
      JSON.stringify(await prisma.auditLog.findMany({ where: { actorId: actor.actorId } })),
    ).not.toContain(secret);
    expect((await linkedRecords("card", fundingCardId))[0].rows[0].hint).toContain(done.account!.email);
    await expect(
      updatePaymentAccount(
        done.accountId!,
        paymentAccountEdit.parse({
          ...store(),
          provider: "GOOGLE",
          expectedUpdatedAt: done.account!.updatedAt.toISOString(),
        }),
        actor,
      ),
    ).rejects.toThrow("不能更换");
  });

  it("rejects region, currency, status, version and provider mismatches, and distinguishes historical entries", async () => {
    const id = await add({ ...gift, code: "ABC0000001" });
    for (const invalid of [
      { provider: "GOOGLE" },
      { region: "JP" },
      { currency: "CNY" },
      { status: "ISSUE" },
    ]) {
      const accountId = await addStore(invalid);
      await expect(act(await redemption(id, accountId))).rejects.toThrow();
      expect(await prisma.paymentEntry.count({ where: { accountId, kind: "TOPUP" } })).toBe(0);
    }
    const account = await addStore();
    const data = await redemption(id, account);
    await expect(act({ ...data, accountVersion: new Date(0).toISOString() })).rejects.toThrow("变更");
    await expect(act({ ...data, redeemedAt: new Date(0).toISOString() })).rejects.toThrow("购买日期");
    await act({ ...data, mode: "HISTORY" });
    expect(await prisma.appleGiftCard.findUnique({ where: { id } })).toMatchObject({
      accountId: account,
      entryId: null,
      status: "REDEEMED",
    });
    expect(await prisma.paymentAccount.findUnique({ where: { id: account } })).toMatchObject({
      balance: "1.15",
    });
    expect(await prisma.paymentEntry.count({ where: { accountId: account } })).toBe(1);
    expect(resourceMutation.safeParse({ ...gift, amount: "0.00" }).success).toBe(false);
    expect(
      resourceMutation.safeParse({ ...gift, purchasedOn: businessDate(new Date(Date.now() + 86400000)) })
        .success,
    ).toBe(false);
  });
});
