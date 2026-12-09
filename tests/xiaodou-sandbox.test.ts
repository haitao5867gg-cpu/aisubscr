import { createHash, generateKeyPairSync, sign, verify } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as createOrder } from "@/app/api/orders/route";
import { POST as startPayment } from "@/app/api/orders/[id]/pay/route";
import { POST as mockPayment } from "@/app/api/orders/[id]/mock-pay/route";
import { POST as sandboxPayment } from "@/app/api/orders/[id]/pay/sandbox/route";
import { POST as notify } from "@/app/api/payments/notify/[provider]/route";
import { prisma } from "@/lib/db";
import { checkoutMethods, getProviderByName } from "@/lib/payments";
import { resetCookieJar } from "./cookie-jar";
import { jsonRequest, routeContext } from "./http";

const merchant = generateKeyPairSync("rsa", { modulusLength: 2048 });
const platform = generateKeyPairSync("rsa", { modulusLength: 2048 });
const keyId = "test-platform";
const appId = "xdop_0123456789ABCDEF";
const folder = mkdtempSync(path.join(tmpdir(), "aisubscr-xiaodou-test-"));
const privateKeyFile = path.join(folder, "merchant.pem");
const platformKeysFile = path.join(folder, "platform.json");
writeFileSync(privateKeyFile, merchant.privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
writeFileSync(platformKeysFile, JSON.stringify({ [keyId]: platform.publicKey.export({ format: "pem", type: "spki" }) }));

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const now = () => String(Math.floor(Date.now() / 1000));

beforeEach(() => {
  vi.stubEnv("AISUBSCR_ENV", "staging");
  vi.stubEnv("AISUBSCR_SALES_MODE", "demo");
  vi.stubEnv("XIAODOU_SANDBOX_ENABLED", "true");
  vi.stubEnv("XIAODOU_SANDBOX_APP_ID", appId);
  vi.stubEnv("XIAODOU_SANDBOX_BASE_URL", "https://payments.example.invalid/api/open/v1");
  vi.stubEnv("XIAODOU_SANDBOX_PRIVATE_KEY_FILE", privateKeyFile);
  vi.stubEnv("XIAODOU_SANDBOX_PLATFORM_KEYS_FILE", platformKeysFile);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

async function demoOrder() {
  const ip = "8.8.4.4";
  const email = `sandbox-${crypto.randomUUID()}@example.invalid`;
  expect((await register(jsonRequest("/api/auth/register", { body: { email, password: "sandbox-secret" } }))).status).toBe(200);
  const product = await prisma.product.create({
    data: { name: "Sandbox fixture", description: "No delivery", priceCents: 1250, active: true, stock: 2 },
  });
  const created = await createOrder(jsonRequest("/api/orders", { body: { items: [{ productId: product.id, quantity: 1 }] } }));
  expect(created.status).toBe(200);
  const { order } = await created.json();
  return {
    id: order.id as string,
    orderNo: order.orderNo as string,
    totalCents: order.totalCents as number,
    route: routeContext({ id: order.id }),
    pay: (method: string) => startPayment(
      jsonRequest(`/api/orders/${order.id}/pay`, { ip, body: { method, amountFen: 1 } }),
      routeContext({ id: order.id }),
    ),
    sandbox: (action: string) => sandboxPayment(
      jsonRequest(`/api/orders/${order.id}/pay/sandbox`, { body: { action } }),
      routeContext({ id: order.id }),
    ),
  };
}

function signedResponse(headers: Headers, data: object, status = 200, tampered = false) {
  const requestId = headers.get("x-xd-request-id")!;
  const body = JSON.stringify({ ...data, requestId });
  const timestamp = now();
  const nonce = crypto.randomUUID();
  const message = ["XD-Response-v1", status, "application/json", requestId, timestamp, nonce, keyId, digest(body)].join("\n");
  return new Response(tampered ? body + " " : body, {
    status,
    headers: {
      "content-type": "Application/JSON; charset=utf-8",
      "x-xd-request-id": requestId,
      "x-xd-response-key-id": keyId,
      "x-xd-response-timestamp": timestamp,
      "x-xd-response-nonce": nonce,
      "x-xd-response-sign": sign("RSA-SHA256", Buffer.from(message), platform.privateKey).toString("base64"),
    },
  });
}

function gateway(order: Awaited<ReturnType<typeof demoOrder>>, channel = "ALIPAY_H5") {
  const snapshot = {
    openOrderId: "op_sandbox_test",
    outTradeNo: order.orderNo,
    channel,
    attach: order.id,
    amountFen: order.totalCents,
    currency: "CNY",
    payUrl: "https://cashier.example.invalid/sandbox-test",
  };
  const state = { status: "CREATED", nextAction: null as "CREATE_ATTEMPT" | null };
  const options = { failAfterCreate: false, tamperRead: false, wrongAmount: false };
  const creations: { id: string | null; nonce: string | null }[] = [];
  const fetch = vi.fn(async (input: string | URL, init: RequestInit) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    const rawBody = typeof init.body === "string" ? init.body : "";
    expect(url.origin).toBe("https://payments.example.invalid");
    expect(init.redirect).toBe("error");
    expect(headers.get("x-xd-app-id")).toBe(appId);
    expect(headers.get("x-xd-key-id")).toBe(
      "mkid_" + digest(merchant.publicKey.export({ format: "pem", type: "spki" }).toString().trim()).slice(0, 16),
    );
    const message = [
      "XD-Signature-v1", init.method, url.pathname, "",
      headers.get("x-xd-timestamp"), headers.get("x-xd-nonce"), appId, headers.get("x-xd-key-id"),
      headers.get("x-xd-request-id"), headers.get("content-type") ?? "", digest(rawBody),
    ].join("\n");
    expect(verify("RSA-SHA256", Buffer.from(message), merchant.publicKey, Buffer.from(headers.get("x-xd-sign")!, "base64"))).toBe(true);

    const base = "/api/open/v1/payments";
    if (url.pathname === base) {
      expect(init.method).toBe("POST");
      expect(JSON.parse(rawBody)).toEqual({
        outTradeNo: order.orderNo, channel, amountFen: order.totalCents, currency: "CNY",
        tradeScope: "CARD_VIRTUAL", subject: `测试订单 ${order.orderNo}`, payerClientIp: "8.8.4.4", attach: order.id,
      });
      creations.push({ id: headers.get("x-xd-request-id"), nonce: headers.get("x-xd-nonce") });
      if (options.failAfterCreate && creations.length === 1) throw new Error("Response lost after creation");
      return signedResponse(headers, { ...snapshot, ...state }, creations.length === 1 ? 201 : 200);
    }
    if (url.pathname === `${base}/${order.orderNo}`) {
      expect(init.method).toBe("GET");
      expect(init.body).toBeUndefined();
      return signedResponse(headers, {
        ...snapshot, ...state, amountFen: options.wrongAmount ? 1 : order.totalCents,
      }, 200, options.tamperRead);
    }
    if (url.pathname === `${base}/${order.orderNo}/attempts`) {
      expect(init.method).toBe("POST");
      expect(state.nextAction).toBe("CREATE_ATTEMPT");
      state.nextAction = null;
      return signedResponse(headers, { ...snapshot, ...state }, 201);
    }

    expect(url.pathname).toBe(`${base}/${order.orderNo}/sandbox`);
    expect(init.method).toBe("POST");
    const { action } = JSON.parse(rawBody);
    if (action === "PAY_FAILED") state.nextAction = "CREATE_ATTEMPT";
    if (action === "PAY_SUCCESS") {
      expect(state.nextAction).toBeNull();
      state.status = "SUCCEEDED";
    }
    return signedResponse(headers, { ...snapshot, ...state, action });
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, state, options, creations };
}

function event(order: Awaited<ReturnType<typeof demoOrder>>, options: {
  eventId?: string;
  app?: string;
  amount?: number;
  attach?: string;
  type?: "PAYMENT_SUCCEEDED" | "PAYMENT_FAILED";
  timestamp?: string;
  tampered?: boolean;
} = {}) {
  const id = options.eventId ?? "wev_" + digest(order.orderNo).slice(0, 24);
  const eventType = options.type ?? "PAYMENT_SUCCEEDED";
  const timestamp = options.timestamp ?? now();
  const nonce = crypto.randomUUID();
  const body = JSON.stringify({
    appId: options.app ?? appId, eventId: id, eventType, outTradeNo: order.orderNo,
    outRefundNo: null, status: eventType === "PAYMENT_SUCCEEDED" ? "SUCCEEDED" : "FAILED",
    eventAmountFen: eventType === "PAYMENT_SUCCEEDED" ? options.amount ?? order.totalCents : 0,
    grossAmountFen: options.amount ?? order.totalCents, attach: options.attach ?? order.id,
  }, null, 1);
  const message = ["XD-Webhook-v1", id, eventType, timestamp, nonce, keyId, digest(body)].join("\n");
  return new NextRequest("https://staging.aisubscr.com/api/payments/notify/xiaodou", {
    method: "POST",
    body: options.tampered ? body + "\n" : body,
    headers: {
      "content-type": "application/json",
      "x-xd-webhook-key-id": keyId,
      "x-xd-webhook-timestamp": timestamp,
      "x-xd-webhook-nonce": nonce,
      "x-xd-webhook-event-id": id,
      "x-xd-webhook-event-type": eventType,
      "x-xd-webhook-signature": sign("RSA-SHA256", Buffer.from(message), platform.privateKey).toString("base64"),
    },
  });
}
const notifyPath = routeContext({ provider: "xiaodou" });

it("reuses the sandbox payment after a lost response, and verifies successful payment without a webhook", async () => {
  expect(checkoutMethods()).toEqual(["MOCK", "ALIPAY", "WECHAT"]);
  const order = await demoOrder();
  const fake = gateway(order);
  fake.options.failAfterCreate = true;
  expect((await order.pay("ALIPAY")).status).toBe(503);
  const retried = await order.pay("ALIPAY");
  expect(retried.status).toBe(200);
  expect(await retried.json()).toEqual({ payment: { provider: "XIAODOU", sandbox: true, paymentId: "op_sandbox_test" } });
  expect(fake.creations[0].id).toBe(fake.creations[1].id);
  expect(fake.creations[0].nonce).not.toBe(fake.creations[1].nonce);
  expect((await order.pay("WECHAT")).status).toBe(503);
  expect((await mockPayment(jsonRequest(`/api/orders/${order.id}/mock-pay`, { method: "POST" }), order.route)).status).toBe(400);
  expect(await (await order.sandbox("CHECK")).json()).toEqual({ state: "PAYING" });
  expect(await (await order.sandbox("PAY_SUCCESS")).json()).toEqual({ state: "ORDER_UPDATED", paid: true });
  expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({ status: "PAID", paymentMethod: "ALIPAY", salesMode: "DEMO" });
  const callback = await notify(event(order), notifyPath);
  expect(callback.status).toBe(200);
  expect(await callback.text()).toBe("success");
  expect(await prisma.paymentNotice.count({ where: { orderNo: order.orderNo, outcome: "APPLIED" } })).toBe(1);
});

it("keeps a failed WeChat sandbox attempt unpaid and lets the owner try again", async () => {
  const order = await demoOrder();
  gateway(order, "WECHAT_H5");
  expect((await order.pay("WECHAT")).status).toBe(200);
  expect(await (await order.sandbox("PAY_FAILED")).json()).toEqual({ state: "FAILED_ATTEMPT" });
  expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({ status: "PAYING", paidAt: null });
  expect(await (await order.sandbox("PAY_SUCCESS")).json()).toEqual({ state: "ORDER_UPDATED", paid: true });
  expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({ status: "PAID", paymentMethod: "WECHAT" });
});

it("rejects unverified notices and mismatched fingerprints before updating the order", async () => {
  const order = await demoOrder();
  const fake = gateway(order);
  expect((await order.pay("ALIPAY")).status).toBe(200);
  expect((await notify(event(order, { tampered: true }), notifyPath)).status).toBe(401);
  expect((await notify(event(order, { timestamp: "1" }), notifyPath)).status).toBe(401);
  expect((await notify(event(order, { app: "xdop_FEDCBA9876543210" }), notifyPath)).status).toBe(400);
  expect((await notify(event(order, { attach: "wrong-order" }), notifyPath)).status).toBe(400);
  expect((await notify(event(order, { amount: 1, eventId: "wev_aaaaaaaaaaaaaaaaaaaaaaaa" }), notifyPath)).status).toBe(400);
  expect((await notify(event(order, { type: "PAYMENT_FAILED" }), notifyPath)).status).toBe(200);

  fake.state.status = "SUCCEEDED";
  fake.options.tamperRead = true;
  expect((await order.sandbox("CHECK")).status).toBe(503);
  fake.options.tamperRead = false;
  fake.options.wrongAmount = true;
  expect((await order.sandbox("CHECK")).status).toBe(503);
  expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({ status: "PAYING", paidAt: null });
  for (let retry = 0; retry < 2; retry += 1) {
    const callback = await notify(event(order), notifyPath);
    expect(callback.status).toBe(200);
    expect(await callback.text()).toBe("success");
  }
  expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({ status: "PAID" });
  expect(await prisma.paymentNotice.count({ where: { orderNo: order.orderNo, outcome: "APPLIED" } })).toBe(1);
});

it("allows only the order owner and stays disabled outside staging", async () => {
  const order = await demoOrder();
  const fake = gateway(order);
  expect((await order.pay("ALIPAY")).status).toBe(200);
  resetCookieJar();
  expect((await order.sandbox("PAY_SUCCESS")).status).toBe(401);
  const email = `other-${crypto.randomUUID()}@example.invalid`;
  expect((await register(jsonRequest("/api/auth/register", { body: { email, password: "sandbox-secret" } }))).status).toBe(200);
  expect((await order.sandbox("PAY_SUCCESS")).status).toBe(404);
  vi.stubEnv("AISUBSCR_ENV", "production");
  expect(checkoutMethods()).toEqual(["MOCK"]);
  expect(getProviderByName("XIAODOU")).toBeNull();
  expect((await order.sandbox("PAY_SUCCESS")).status).toBe(404);
  expect((await notify(event(order), notifyPath)).status).toBe(404);
  expect(fake.fetch).toHaveBeenCalledTimes(1);
});
