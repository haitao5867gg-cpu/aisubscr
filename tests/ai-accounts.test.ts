import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET as listAccounts, POST as createAccount } from "@/app/api/admin/ai-accounts/route";
import { PATCH as editAccount } from "@/app/api/admin/ai-accounts/[id]/route";
import { POST as login } from "@/app/api/auth/login/route";
import { GET as checkQueue } from "@/app/api/integrations/ai-accounts/route";
import { PATCH as reportCheck } from "@/app/api/integrations/ai-accounts/[id]/status/route";
import { hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { resetCookieJar } from "./cookie-jar";
import { jsonRequest, routeContext } from "./http";

const adminPath = "/api/admin/ai-accounts";
const queuePath = "/api/integrations/ai-accounts";
const testToken = "fixture-account-check-token-42-characters";
const bearer = { authorization: "Bearer " + testToken };

beforeEach(() => {
  resetCookieJar();
  vi.stubEnv("AI_ACCOUNT_CHECK_TOKEN", testToken);
});

afterEach(() => vi.unstubAllEnvs());

async function signIn(role: "ADMIN" | "USER") {
  const email = "inventory-" + role.toLowerCase() + "-" + crypto.randomUUID() + "@example.invalid";
  await prisma.user.create({ data: { email, passwordHash: await hashPassword("secret12"), role } });
  expect((await login(jsonRequest("/api/auth/login", { body: { email, password: "secret12" } }))).status).toBe(200);
}

async function add(platform: string, accountRef: string) {
  const response = await createAccount(jsonRequest(adminPath, { body: { platform, accountRef } }));
  expect(response.status).toBe(201);
  return (await response.json()).account as { id: string };
}

function report(id: string, checkStatus: string, checkedAt: string, headers: Record<string, string> = bearer) {
  return reportCheck(jsonRequest(queuePath + "/" + id + "/status", {
    method: "PATCH", headers, body: { checkStatus, checkedAt },
  }), routeContext({ id }));
}

function edit(id: string, change: { stockStatus: string } | { checkStatus: string }) {
  return editAccount(jsonRequest(adminPath + "/" + id, { method: "PATCH", body: change }), routeContext({ id }));
}

it("gates account management behind admin sessions and checking behind a dedicated token", async () => {
  expect((await listAccounts(jsonRequest(adminPath))).status).toBe(401);
  expect((await createAccount(jsonRequest(adminPath, {
    headers: bearer, body: { platform: "Claude", accountRef: "sample" },
  }))).status).toBe(401);
  await signIn("USER");
  expect((await listAccounts(jsonRequest(adminPath))).status).toBe(403);
  expect((await createAccount(jsonRequest(adminPath, {
    body: { platform: "Claude", accountRef: "sample" },
  }))).status).toBe(403);
  expect((await checkQueue(jsonRequest(queuePath))).status).toBe(401);
  expect((await report("unknown", "ACTIVE", new Date().toISOString(), { authorization: "Bearer wrong" })).status).toBe(401);
  vi.stubEnv("AI_ACCOUNT_CHECK_TOKEN", "");
  expect((await checkQueue(jsonRequest(queuePath, { headers: bearer }))).status).toBe(404);
});

it("returns only in-stock references, normalizes duplicate identities, and paginates", async () => {
  await signIn("ADMIN");
  const a = await add("Fixture Claude", "owner+lookup@example.invalid");
  const b = await add("fixture claude", "Second fixture");
  const sold = await add("Fixture Claude", "Sold fixture");
  await add("Fixture Gemini", "Gemini fixture");
  expect((await edit(sold.id, { stockStatus: "SOLD" })).status).toBe(200);
  const duplicate = await createAccount(jsonRequest(adminPath, {
    body: { platform: " fixture CLAUDE ", accountRef: "OWNER+LOOKUP@example.invalid" },
  }));
  expect(duplicate.status).toBe(409);

  const listed = await listAccounts(jsonRequest(adminPath + "?platform=FIXTURE%20CLAUDE&stock=IN_STOCK"));
  expect(listed.status).toBe(200);
  expect(listed.headers.get("cache-control")).toContain("no-store");
  expect((await listed.json()).accounts.map((account: { id: string }) => account.id).sort()).toEqual([a.id, b.id].sort());

  const path = queuePath + "?platform=FIXTURE%20CLAUDE&limit=1";
  const first = await checkQueue(jsonRequest(path, { headers: bearer }));
  expect(first.headers.get("cache-control")).toContain("no-store");
  const page = await first.json();
  expect(page.accounts).toHaveLength(1);
  expect(page.accounts[0]).toEqual({
    id: expect.any(String), platform: "Fixture Claude", accountRef: expect.any(String),
    checkStatus: "UNKNOWN", checkedAt: null,
  });
  const second = await checkQueue(jsonRequest(path + "&cursor=" + page.nextCursor, { headers: bearer }));
  const next = await second.json();
  expect(next).toMatchObject({ accounts: [expect.any(Object)], nextCursor: null });
  expect(new Set([page.accounts[0].id, next.accounts[0].id])).toEqual(new Set([a.id, b.id]));
  expect((await checkQueue(jsonRequest(queuePath + "?limit=101", { headers: bearer }))).status).toBe(400);
});

it("preserves the latest confirmed result through retries and inventory changes", async () => {
  await signIn("ADMIN");
  const account = await add("Fixture report platform", "Report fixture");
  const time = new Date().toISOString();
  const result = await report(account.id, "BANNED", time);
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ applied: true, account: { checkStatus: "BANNED", checkedAt: time } });
  expect(await (await report(account.id, "BANNED", time)).json()).toMatchObject({ applied: false });
  expect(await (await report(account.id, "ACTIVE", time)).json()).toMatchObject({ code: "STALE_CHECK" });
  expect((await report(account.id, "UNKNOWN", time)).status).toBe(400);
  const extras = await reportCheck(jsonRequest(queuePath + "/" + account.id + "/status", {
    method: "PATCH", headers: bearer, body: { checkStatus: "ACTIVE", checkedAt: time, stockStatus: "SOLD" },
  }), routeContext({ id: account.id }));
  expect(extras.status).toBe(400);

  const earlier = new Date(Date.now() - 600_000).toISOString();
  expect((await report(account.id, "ACTIVE", earlier)).status).toBe(409);
  expect(await prisma.aiAccount.findUnique({ where: { id: account.id } })).toMatchObject({
    stockStatus: "IN_STOCK", checkStatus: "BANNED", checkSource: "TOOL",
  });
  const cutoff = encodeURIComponent(new Date(Date.parse(time) - 1).toISOString());
  const outdated = await checkQueue(jsonRequest(queuePath + "?platform=Fixture%20report%20platform&checkedBefore=" + cutoff, { headers: bearer }));
  expect(await outdated.json()).toMatchObject({ accounts: [] });

  expect((await edit(account.id, { stockStatus: "SOLD" })).status).toBe(200);
  expect(await (await report(account.id, "ACTIVE", time)).json()).toMatchObject({ code: "ACCOUNT_SOLD" });
  expect((await edit(account.id, { checkStatus: "ACTIVE" })).status).toBe(409);

  const restored = await edit(account.id, { stockStatus: "IN_STOCK" });
  expect(await restored.json()).toMatchObject({ account: { stockStatus: "IN_STOCK", checkStatus: "UNKNOWN", checkedAt: null } });
  expect(await (await report(account.id, "ACTIVE", earlier)).json()).toMatchObject({ code: "STALE_CHECK" });
  const manual = await edit(account.id, { checkStatus: "ACTIVE" });
  expect(await manual.json()).toMatchObject({ account: { checkStatus: "ACTIVE", checkSource: "ADMIN" } });
  expect(await prisma.auditLog.count({ where: { targetType: "ai_account", targetId: account.id } })).toBe(4);
});
