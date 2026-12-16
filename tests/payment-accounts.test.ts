import { POST as operation } from "@/app/api/admin/payment-accounts/operations/route";
import { csvRows, importRows } from "@/lib/store-files";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as addAi } from "@/app/api/admin/ai-accounts/route";
import { POST as create } from "@/app/api/admin/payment-accounts/route";
import { PATCH as edit } from "@/app/api/admin/payment-accounts/[id]/route";
import {
  GET as candidates,
  PUT as changeBinding,
} from "@/app/api/admin/payment-accounts/[id]/bindings/route";
import { POST as reveal } from "@/app/api/admin/payment-accounts/[id]/password/route";
import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { listPaymentAccounts, readPaymentAccount } from "@/lib/payment-accounts";
import { jsonRequest, routeContext } from "./http";

const path = "/api/admin/payment-accounts";
const fixturePassword = " test credential with spaces ";

function values(provider = "APPLE", email = `store-${crypto.randomUUID()}@example.invalid`) {
  return {
    provider,
    email,
    status: "UNKNOWN",
    region: "US",
    registeredAt: "2024-02-29T13:05",
    balance: "0.00",
    currency: "usd",
    note: null,
  };
}

beforeEach(() => {
  vi.stubEnv("AISUBSCR_ENV", "staging");
  vi.stubEnv("PAYMENT_ACCOUNT_ENCRYPTION_KEY", "1a".repeat(32));
});

afterEach(() => vi.unstubAllEnvs());

async function signIn(role: "ADMIN" | "USER") {
  const email = `store-test-${crypto.randomUUID()}@example.invalid`;
  const password = "fixture-login-password";
  await prisma.user.create({ data: { email, role, passwordHash: await hashPassword(password) } });
  expect((await login(jsonRequest("/api/auth/login", { body: { email, password } }))).status).toBe(200);
}

function register(account = values(), password = fixturePassword) {
  return create(jsonRequest(path, { body: { ...account, password } }));
}

async function addAccount(account = values()) {
  const response = await register(account);
  expect(response.status).toBe(201);
  return (await response.json()).id as string;
}

async function addAiAccount(platform: string) {
  const accountRef = `link-${crypto.randomUUID()}@example.invalid`;
  const response = await addAi(jsonRequest("/api/admin/ai-accounts", { body: { platform, accountRef } }));
  expect(response.status).toBe(201);
  const { id } = (await response.json()).account as { id: string };
  return { id, accountRef };
}

function passwordRequest(id: string) {
  return reveal(jsonRequest(`${path}/${id}/password`, { method: "POST" }), routeContext({ id }));
}

function bind(
  id: string,
  service: "CLAUDE" | "GPT",
  aiAccountId: string | null,
  expectedAiAccountId: string | null = null,
) {
  return changeBinding(
    jsonRequest(`${path}/${id}/bindings`, {
      method: "PUT",
      body: { service, aiAccountId, expectedAiAccountId },
    }),
    routeContext({ id }),
  );
}

it("limits management to staging administrators and audits password access without exposing secrets", async () => {
  expect((await register()).status).toBe(401);
  await signIn("USER");
  expect((await register()).status).toBe(403);
  expect((await passwordRequest("missing")).status).toBe(403);

  await signIn("ADMIN");
  const details = values();
  const id = await addAccount(details);
  expect((await register({ ...details, email: details.email.toUpperCase() })).status).toBe(409);
  expect((await register({ ...values(), registeredAt: "2025-02-29" })).status).toBe(400);
  expect((await register({ ...values(), currency: "" })).status).toBe(400);
  const stored = await prisma.paymentAccount.findUniqueOrThrow({ where: { id } });
  expect(stored.passwordEnc).not.toContain(fixturePassword.trim());
  expect(stored).toMatchObject({ balance: "0.00", currency: "USD", registeredAt: "2024-02-29T13:05" });
  expect(await readPaymentAccount(id)).not.toHaveProperty("passwordEnc");
  expect(JSON.stringify(await listPaymentAccounts({ q: details.email }))).not.toContain(stored.passwordEnc);

  const wrongOrigin = await reveal(
    jsonRequest(`${path}/${id}/password`, {
      method: "POST",
      headers: { origin: "https://other.example.invalid" },
    }),
    routeContext({ id }),
  );
  expect(wrongOrigin.status).toBe(403);
  const response = await passwordRequest(id);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ password: fixturePassword });
  const logs = await prisma.auditLog.findMany({ where: { targetType: "payment_account", targetId: id } });
  expect(logs.map((log) => log.action).sort()).toEqual([
    "payment_account.create",
    "payment_account.password_viewed",
  ]);
  expect(JSON.stringify(logs)).not.toContain(fixturePassword.trim());
  expect(JSON.stringify(logs)).not.toContain(stored.passwordEnc);

  vi.stubEnv("PAYMENT_ACCOUNT_ENCRYPTION_KEY", "");
  expect((await passwordRequest(id)).status).toBe(503);
  vi.stubEnv("AISUBSCR_ENV", "production");
  expect((await passwordRequest(id)).status).toBe(404);
});

it("updates state and balance independently of the password and rejects stale edits", async () => {
  await signIn("ADMIN");
  const account = values("GOOGLE");
  const id = await addAccount(account);
  const persisted = await readPaymentAccount(id);
  const save = (fields: Record<string, unknown>) =>
    edit(
      jsonRequest(`${path}/${id}`, {
        method: "PATCH",
        body: { ...account, expectedUpdatedAt: persisted?.updatedAt, ...fields },
      }),
      routeContext({ id }),
    );

  expect((await save({ status: "ISSUE", balance: "18.27" })).status).toBe(204);
  expect((await save({ status: "ACTIVE" })).status).toBe(409);
  expect(await readPaymentAccount(id)).toMatchObject({ status: "ISSUE", balance: "18.27" });
  expect(await (await passwordRequest(id)).json()).toEqual({ password: fixturePassword });
  const current = await readPaymentAccount(id);
  expect(
    (await save({ expectedUpdatedAt: current?.updatedAt, password: "new fixture credential" })).status,
  ).toBe(204);
  expect(await (await passwordRequest(id)).json()).toEqual({ password: "new fixture credential" });
});

it("keeps one current Claude and GPT slot per account and preserves history when replacing a binding", async () => {
  await signIn("ADMIN");
  const appleId = await addAccount();
  const googleId = await addAccount(values("GOOGLE"));
  const claude = await addAiAccount("Claude");
  const nextClaude = await addAiAccount("Anthropic");
  const gpt = await addAiAccount("ChatGPT");
  const gemini = await addAiAccount("Gemini");

  expect((await bind(appleId, "CLAUDE", gemini.id)).status).toBe(400);
  expect((await bind(appleId, "CLAUDE", claude.id)).status).toBe(204);
  expect((await bind(appleId, "GPT", gpt.id)).status).toBe(204);
  expect((await bind(googleId, "GPT", gpt.id)).status).toBe(409);
  expect((await bind(appleId, "CLAUDE", nextClaude.id)).status).toBe(409);
  expect(await readPaymentAccount(appleId)).toMatchObject({
    bindings: expect.arrayContaining([
      { service: "CLAUDE", aiAccount: expect.objectContaining({ id: claude.id }) },
      { service: "GPT", aiAccount: expect.objectContaining({ id: gpt.id }) },
    ]),
  });

  const search = (ref: string) =>
    candidates(jsonRequest(`${path}/${appleId}/bindings?service=CLAUDE&q=${encodeURIComponent(ref)}`));
  expect(await (await search(claude.accountRef)).json()).toEqual({ candidates: [] });
  expect(await (await search(nextClaude.accountRef)).json()).toEqual({
    candidates: [{ ...nextClaude, platform: "Anthropic" }],
  });
  expect((await bind(appleId, "CLAUDE", nextClaude.id, claude.id)).status).toBe(204);
  expect((await bind(appleId, "CLAUDE", nextClaude.id, claude.id)).status).toBe(204);
  expect((await bind(googleId, "CLAUDE", claude.id)).status).toBe(204);
  expect((await bind(appleId, "GPT", null, gpt.id)).status).toBe(204);
  expect(await prisma.paymentAccountBinding.findMany({ where: { paymentAccountId: appleId } })).toEqual([
    { paymentAccountId: appleId, service: "CLAUDE", aiAccountId: nextClaude.id },
  ]);
  const logs = await prisma.auditLog.findMany({
    where: { targetType: "payment_account", targetId: appleId },
  });
  expect(logs.filter((log) => log.action === "payment_account.rebind")).toHaveLength(1);
  const replaced = logs.find((log) => log.action === "payment_account.rebind");
  expect(replaced?.beforeJson).toContain(claude.id);
  expect(replaced?.afterJson).toContain(nextClaude.id);
});

it("keeps concurrent writes to the same slot from creating two current bindings", async () => {
  await signIn("ADMIN");
  const id = await addAccount();
  const first = await addAiAccount("Claude");
  const second = await addAiAccount("Claude");
  const responses = await Promise.all([bind(id, "CLAUDE", first.id), bind(id, "CLAUDE", second.id)]);
  expect(responses.map((response) => response.status).sort()).toEqual([204, 409]);
  expect((await readPaymentAccount(id))?.bindings).toHaveLength(1);
  expect(await prisma.auditLog.count({ where: { targetId: id, action: "payment_account.bind" } })).toBe(1);
});

function operate(body: object) {
  return operation(jsonRequest(path + "/operations", { body }));
}
it("posts exact movements, rejects stale, negative and cross-currency writes", async () => {
  const details = values();
  await signIn("ADMIN");
  const id = await addAccount(details);
  const version = async () => ({ id, updatedAt: (await readPaymentAccount(id))!.updatedAt });
  const first = {
    ...(await version()),
    op: "entry",
    kind: "TOPUP",
    amount: "12.0001",
    currency: "USD",
    note: "test",
  };
  expect((await operate(first)).status).toBe(200);
  expect((await operate(first)).status).toBe(409);
  expect((await operate({ ...first, ...(await version()), currency: "JPY" })).status).toBe(400);
  expect((await operate({ ...first, ...(await version()), kind: "SPEND", amount: "15" })).status).toBe(400);
  for (const [kind, amount] of [
    ["SPEND", "0.1001"],
    ["REFUND", "0.1"],
    ["ADJUST", "10"],
  ]) {
    expect((await operate({ ...first, ...(await version()), kind, amount })).status).toBe(200);
  }
  expect((await readPaymentAccount(id))?.balance).toBe("10.00");
  expect(
    (await prisma.paymentEntry.findMany({ where: { accountId: id }, orderBy: { id: "asc" } })).map(
      (e) => e.delta,
    ),
  ).toEqual(["0", "12.0001", "-0.1001", "0.1", "-2"]);
  expect(
    (await listPaymentAccounts({ min: "9", max: "11", q: details.email, CLAUDE: "no", sort: "balance" }))
      .count,
  ).toBe(1);
  expect((await listPaymentAccounts({ min: "11", q: details.email })).count).toBe(0);
});
it("previews imports, protects contacts and rolls back a stale batch", async () => {
  expect((await operate({ op: "contacts", id: "no" })).status).toBe(401);
  await signIn("ADMIN");
  const r = {
    ...values(),
    password: fixturePassword,
    phone: "+123456789",
    recovery: "help@example.invalid",
    cost: "8.50",
    costCurrency: "EUR",
    source: "demo",
    twoFactor: "ON",
    purchasedAt: "2026-12-10",
  };
  const batch = { op: "import", rows: [r, { ...r, provider: "GOOGLE" }], preview: true };
  expect(await (await operate(batch)).json()).toEqual({ errors: ["", ""] });
  expect((await operate({ ...batch, rows: [r, r], preview: false })).status).toBe(400);
  expect((await listPaymentAccounts({ q: r.email })).count).toBe(0);
  expect((await operate({ ...batch, preview: false })).status).toBe(200);
  const results = await listPaymentAccounts({ q: r.email });
  expect(results.count).toBe(2);
  const rows = results.accounts.map(({ id, updatedAt }) => ({ id, updatedAt }));
  const id = rows[0].id;
  expect(JSON.stringify(results)).not.toContain(r.phone);
  expect(JSON.stringify(await prisma.auditLog.findMany({ where: { targetId: id } }))).not.toContain(
    r.recovery,
  );
  expect(await (await operate({ op: "contacts", id })).json()).toEqual({
    phone: r.phone,
    recovery: r.recovery,
  });
  expect(
    (
      await operate({
        op: "batch",
        rows: [rows[0], { ...rows[1], updatedAt: new Date(0).toISOString() }],
        status: "ACTIVE",
      })
    ).status,
  ).toBe(409);
  expect((await readPaymentAccount(id))?.status).toBe("UNKNOWN");
  expect((await operate({ op: "batch", rows, status: "ACTIVE", region: "JP" })).status).toBe(200);
  expect((await listPaymentAccounts({ q: r.email, region: "JP", status: "ACTIVE" })).count).toBe(2);
  vi.stubEnv("AISUBSCR_ENV", "production");
  expect((await operate({ op: "contacts", id })).status).toBe(404);
});
it("reads quoted CSV and preserves password whitespace", async () => {
  expect(csvRows('"hello, ""world""",a\r\n"b\nc",d')).toEqual([
    ['hello, "world"', "a"],
    ["b\nc", "d"],
  ]);
  const file = new File(
    [
      "provider,email,password,region,status,balance,currency,registeredAt,note,recovery,phone,twoFactor,cost,costCurrency,source,purchasedAt\nAPPLE,store@example.invalid, secret ",
    ],
    "store.csv",
  );
  expect((await importRows(file))[0]).toMatchObject({
    provider: "APPLE",
    status: "UNKNOWN",
    password: " secret ",
    balance: null,
  });
});
