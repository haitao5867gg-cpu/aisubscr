import { expect, it, vi, afterEach } from "vitest";
import { prisma } from "@/lib/db";
import { schema, changeMail, mailData, seal } from "@/lib/mailboxes";
import { createAiAccount } from "@/lib/ai-accounts";
import { releaseAccountStock, reserveAccountStock, sellAccountStock } from "@/lib/account-stock";
import { inbox, startConsent, finishConsent } from "@/lib/mail-graph";
import { POST } from "@/app/api/admin/mailboxes/route";
import { NextRequest } from "next/server";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
async function setup() {
  vi.stubEnv("AISUBSCR_ENV", "staging");
  vi.stubEnv("PAYMENT_ACCOUNT_ENCRYPTION_KEY", "bc".repeat(32));
  const email = crypto.randomUUID() + "@example.invalid";
  const user = await prisma.user.create({ data: { email, passwordHash: "fixture" } });
  const actor = { actorId: user.id, actorEmail: email };
  const run = (input: object) => changeMail(schema.parse(input), actor);
  const rows = [{ email, password: "test-hidden", health: "ACTIVE" }, { email: email.toUpperCase() }];
  const result = await run({ op: "import", batch: "test", rows });
  expect(result).toMatchObject({ count: 1 });
  const box = await prisma.mailbox.findUniqueOrThrow({ where: { email } });
  return { box, actor, run, user, email, id: box.id };
}
it("hides the module outside staging, rejects unauthenticated staging requests", async () => {
  const req = new NextRequest("http://localhost/api/admin/mailboxes", { method: "POST" });
  vi.stubEnv("AISUBSCR_ENV", "");
  expect((await POST(req)).status).toBe(404);
  vi.stubEnv("AISUBSCR_ENV", "staging");
  expect((await POST(req)).status).toBe(401);
});
it("keeps secrets out of list, details and audit, reads mail only with actor-bound consent", async () => {
  const { id, actor, run, box } = await setup();
  expect(box.secret).not.toContain("test-hidden");
  expect(await run({ op: "reveal", field: "secret", purpose: "copy", id })).toEqual({ value: "test-hidden" });
  const data = await mailData(id, actor.actorId);
  expect(JSON.stringify(data)).not.toContain("test-hidden");
  expect(JSON.stringify(data)).not.toContain(box.secret);
  await prisma.mailbox.update({
    where: { id },
    data: {
      grant: seal(id, "grant", "fixture"),
      grantActor: actor.actorId,
      expires: new Date(Date.now() + 100000),
    },
  });
  const fetch = vi.fn(async () =>
    Response.json({ value: [{ subject: "demo", body: { content: "private message" } }] }),
  );
  vi.stubGlobal("fetch", fetch);
  await expect(inbox(id, 0, { ...actor, actorId: "other" })).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
  expect((await inbox(id, 0, actor)).messages[0].title).toBe("demo");
  await run({ op: "disconnect", id });
  await expect(inbox(id, 0, actor)).rejects.toThrow();
  expect(JSON.stringify(await mailData(id, actor.actorId))).not.toContain("private message");
});
it("keeps both services with one owner, releases abandoned holds and closes access after simulation", async () => {
  const { actor, run, user, email, id } = await setup();
  const other = await prisma.user.create({ data: { email: "two" + email, passwordHash: "fixture" } });
  async function fixture(platform: string) {
    const product = await prisma.product.create({
      data: { name: platform, description: "test", priceCents: 1, usesAccountStock: true },
    });
    const a = await createAiAccount({ platform, accountRef: email, productId: product.id }, actor);
    await prisma.aiAccount.update({
      where: { id: a.id },
      data: { checkStatus: "ACTIVE", checkedAt: new Date() },
    });
    return (
      await prisma.order.create({
        data: {
          orderNo: crypto.randomUUID(),
          userId: user.id,
          totalCents: 1,
          status: "PAID",
          items: {
            create: {
              productId: product.id,
              productName: platform,
              usesAccountStock: true,
              quantity: 1,
              unitPriceCents: 1,
            },
          },
        },
        include: { items: true },
      })
    ).items[0];
  }
  const a = await fixture("Claude"),
    b = await fixture("ChatGPT");
  const reserve = (line: typeof a) => prisma.$transaction((tx) => reserveAccountStock(tx, line, new Date()));
  await expect(createAiAccount({ platform: "GPT", accountRef: email }, actor)).rejects.toThrow();
  await reserve(a);
  await prisma.order.update({ where: { id: b.orderId }, data: { userId: other.id } });
  await expect(reserve(b)).rejects.toThrow("OUT_OF_STOCK");
  await prisma.$transaction((tx) => releaseAccountStock(tx, a.orderId));
  expect((await prisma.mailbox.findUniqueOrThrow({ where: { id } })).ownerId).toBeNull();
  await prisma.order.update({ where: { id: b.orderId }, data: { userId: user.id } });
  await reserve(a);
  await prisma.$transaction((tx) => sellAccountStock(tx, a.orderId, new Date()));
  await expect(run({ op: "deliver", id })).rejects.toThrow();
  await reserve(b);
  await prisma.$transaction((tx) => sellAccountStock(tx, b.orderId, new Date()));
  await run({ op: "deliver", id });
  await expect(run({ op: "reveal", field: "secret", purpose: "view", id })).rejects.toThrow();
  await expect(run({ op: "bulk", ids: [id], value: "archive" })).rejects.toThrow();
});

it("requires batch approval to associate a pre-existing identity and never overwrites stock", async () => {
  const { run, actor } = await setup();
  const email = crypto.randomUUID() + "@example.invalid";
  const account = await createAiAccount({ platform: "Claude", accountRef: email }, actor);
  const params = { batch: "history", rows: [{ email }] };
  expect(await run({ ...params, op: "preview" })).toMatchObject({ matches: [{ id: account.id }] });
  await expect(run({ ...params, op: "import" })).rejects.toThrow();
  await run({ ...params, op: "import", matches: [account.id] });
  const after = await prisma.aiAccount.findUniqueOrThrow({ where: { id: account.id } });
  expect(after.mailboxService).toBe("CLAUDE");
  expect(after.stockStatus).toBe(account.stockStatus);
});

it("rejects a mismatched Microsoft address and accepts the intended account only", async () => {
  const { id, email, actor } = await setup();
  vi.stubEnv("MAILBOX_MS_CLIENT_ID", "fixture-client");
  vi.stubEnv("MAILBOX_MS_CLIENT_SECRET", "fixture-secret");
  const response = await startConsent(id, actor);
  const url = new URL((await response.json()).url);
  expect(url.searchParams.get("scope")).toBe("User.Read Mail.Read");
  expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  const state = url.searchParams.get("state");
  const cookie = response.cookies.getAll()[0];
  const callback = () =>
    finishConsent(
      new NextRequest("https://localhost/api/admin/mailboxes/callback?code=demo&state=" + state, {
        headers: { cookie: cookie.name + "=" + cookie.value },
      }),
      actor,
    );
  let address = "other@example.invalid";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith("/token")
        ? Response.json({ access_token: "demo", expires_in: 600 })
        : Response.json({ mail: address }),
    ),
  );
  expect((await callback()).headers.get("location")).toContain("auth=failed");
  address = email;
  expect((await callback()).headers.get("location")).toContain("auth=ok");
  expect((await mailData(id, actor.actorId)).box?.grant).toBe(true);
});

it("saves one mailbox directly, linking eligible accounts without overwriting existing records", async () => {
  const { run, actor } = await setup();
  const email = crypto.randomUUID() + "@example.invalid";
  const account = await createAiAccount({ platform: "Claude", accountRef: email }, actor);
  const input = { op: "create", batch: "single", rows: [{ email }] };
  expect(schema.safeParse({ ...input, rows: [{ email }, { email }] }).success).toBe(false);
  expect(await run(input)).toMatchObject({ count: 1, matches: [{ id: account.id }] });
  await expect(run({ ...input, batch: "duplicate" })).rejects.toThrow("该邮箱已存在");
  const box = await prisma.mailbox.findUniqueOrThrow({ where: { email }, include: { accounts: true } });
  expect(box.batch).toBe("single");
  expect(box.accounts.map((a) => a.id)).toEqual([account.id]);
  const sold = crypto.randomUUID() + "@example.invalid";
  const other = await createAiAccount({ platform: "GPT", accountRef: sold }, actor);
  await prisma.aiAccount.update({ where: { id: other.id }, data: { stockStatus: "SOLD" } });
  await expect(run({ ...input, rows: [{ email: sold }] })).rejects.toThrow("订单或平台冲突");
  expect(await prisma.mailbox.findUnique({ where: { email: sold } })).toBeNull();
});
