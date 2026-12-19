import { expect, test, type Page } from "@playwright/test";

test.use({ timezoneId: "Asia/Shanghai", actionTimeout: 10000 });

test.beforeEach(async ({ page }, info) => {
  test.skip(process.env.AISUBSCR_ENV !== "staging", "Staging inventory only");
  test.setTimeout(110_000);
  await page.setExtraHTTPHeaders({ "x-real-ip": "192.0.2." + (171 + info.retry) });
  const session = await page.request.post("/api/auth/login", {
    data: { email: "e2e-admin@example.com", password: "e2e-admin-pass" },
  });
  expect(session.ok()).toBe(true);
});

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const drawer = (page: Page) => page.getByRole("dialog");
const field = (page: Page, name: string) => drawer(page).getByLabel(name);
async function close(page: Page) {
  await drawer(page).getByRole("button", { name: "关闭", exact: true }).click();
  await expect(drawer(page)).toHaveCount(0);
  await expect(page).toHaveURL((url) => !url.searchParams.has("tab") && !url.searchParams.has("item"));
}
async function fits(page: Page) {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(
      1,
    );
    if (await drawer(page).count())
      expect(await drawer(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
}

test("links registration resources and traces a flagged IP across the account chain", async ({
  page,
}, info) => {
  const suffix = Date.now(),
    ip = "203.0.113." + (190 + 2 * info.repeatEachIndex + info.retry),
    email = "ops-" + suffix + "@example.invalid",
    recovery = "recovery-" + suffix + "@example.invalid",
    apple = "store-" + email;
  await page.goto("/admin/resources");
  await button(page, "新增代理 IP").click();
  await drawer(page).getByLabel("出口 IP").fill(ip);
  await field(page, "服务商").fill("Fixture network");
  await button(page, "保存代理 IP").click();
  await expect(drawer(page).getByRole("heading", { name: ip })).toBeVisible();
  const ipId = new URL(page.url()).searchParams.get("item")!;
  await close(page);
  await page.getByRole("link", { name: "手机号", exact: true }).click();
  await button(page, "新增手机号").click();
  const number = "+120255501" + (40 + 2 * info.repeatEachIndex + info.retry);
  await drawer(page).getByLabel("国际手机号").fill(number);
  await field(page, "号码名称").fill("北美测试");
  await field(page, "国家或地区").fill("美国");
  await button(page, "保存手机号").click();
  await expect(drawer(page).getByRole("heading", { name: /北美测试/ })).toBeVisible();
  const phoneId = new URL(page.url()).searchParams.get("item")!;
  await expect(page.locator("body")).not.toContainText(number);
  await button(page, "查看完整号码").click();
  await expect(drawer(page).getByText(number)).toBeVisible();
  await close(page);
  await page.getByRole("link", { name: "辅助邮箱", exact: true }).click();
  await button(page, "新增辅助邮箱").click();
  await field(page, "辅助邮箱地址").fill(recovery);
  await field(page, "关联上限").fill("2");
  await field(page, "状态").selectOption("ACTIVE");
  await drawer(page).getByRole("checkbox").check();
  await button(page, "保存辅助邮箱").click();
  await expect(drawer(page).getByRole("heading", { name: recovery })).toBeVisible();
  await close(page);
  await page.goto("/admin/mailboxes");
  await button(page, "＋ 新增邮箱").click();
  const main = page.locator(".mbx");
  await main.getByLabel("邮箱地址").fill(email);
  await main.getByLabel("注册 IP", { exact: true }).selectOption(ipId);
  await main.getByLabel("辅助邮箱", { exact: true }).fill(recovery);
  await main.locator('[name="health"]').selectOption("ACTIVE");
  await button(page, "保存").click();
  await expect(main.getByRole("status")).toHaveText("邮箱已保存");
  await main.getByText(email, { exact: true }).click();
  await button(page, "AI 账号").click();
  const create = button(page, "新增 GPT 账号记录");
  await create.locator("xpath=..").getByLabel("注册 IP").selectOption(ipId);
  page.once("dialog", (dialog) => dialog.accept());
  await create.click();
  await expect(main.getByText("查看 AI 账号 ›")).toBeVisible();
  await page.goto("/admin/payment-accounts?tab=new");
  await field(page, "登录邮箱").fill(apple);
  await field(page, "商店区服").fill("US");
  await field(page, "账号密码").fill("fake-password");
  await field(page, "注册 IP").selectOption(ipId);
  await field(page, "关联手机号").selectOption(phoneId);
  await field(page, "账号状态").selectOption("ACTIVE");
  await button(page, "保存").click();
  await expect(drawer(page).getByRole("heading", { name: apple })).toBeVisible();
  await expect(field(page, "注册 IP")).toHaveValue(ipId);
  await expect(field(page, "关联手机号")).toHaveValue(phoneId);
  await fits(page);
  await page.goto("/admin/resources?kind=ip&item=" + ipId);
  const sheet = drawer(page);
  await expect(sheet.getByText(apple, { exact: true })).toBeVisible();
  await expect(sheet.getByText(email, { exact: true })).toBeVisible();
  await expect(sheet.getByText("GPT · " + email, { exact: true })).toBeVisible();
  const legacy = "legacy-" + email;
  const imported = await page.request.post("/api/admin/mailboxes", {
    data: { op: "create", batch: "待补录", rows: [{ email: legacy }] },
  });
  expect(imported.ok()).toBe(true);
  await button(page, "补录关联账号").click();
  await sheet.getByRole("searchbox", { name: "搜索未登记账号" }).fill(legacy);
  await sheet.getByRole("checkbox", { name: new RegExp("legacy-ops-") }).check();
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "确认补录 1 条").click();
  await expect(sheet.getByText(legacy, { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "邮箱 2", exact: true }).click();
  await expect(sheet.getByText("GPT · " + email, { exact: true })).toHaveCount(0);
  await expect(sheet.getByText(email, { exact: true })).toBeVisible();
  await button(page, "编辑资料").click();
  await field(page, "状态").selectOption("RISK");
  await button(page, "保存修改").click();
  await expect(sheet.getByText(/已停止新关联/)).toBeVisible();
  await fits(page);
  await close(page);
  await page.goto("/admin/worklist?category=risk");
  await page.getByRole("link", { name: ip, exact: true }).click();
  await sheet.getByText("GPT · " + email, { exact: true }).click();
  await expect(sheet.getByRole("heading", { name: email })).toBeVisible();
  await expect(sheet.getByText("关联 IP 待查")).toBeVisible();
  await field(page, "订阅开通日").fill("2026-12-01");
  await field(page, "平台订阅到期日").fill("2027-01-01");
  await button(page, "保存订阅日期").click();
  await expect(sheet.getByText("订阅日期已保存")).toBeVisible();
  await page.reload();
  await expect(field(page, "平台订阅到期日")).toHaveValue("2027-01-01");
  await fits(page);
});

test("records a credit card purchase and one gift credit, with masked data and repeat protection", async ({
  page,
}, info) => {
  const date = Date.now();
  const email = "redeem-" + date + "@example.invalid";
  const added = await page.request.post("/api/admin/payment-accounts", {
    data: {
      provider: "APPLE",
      email,
      region: "US",
      password: "fictional-password",
      balance: "3.80",
      currency: "USD",
      registeredAt: null,
      status: "ACTIVE",
      note: null,
    },
  });
  expect(added.status()).toBe(201);
  const accountId = (await added.json()).id;
  await page.goto("/admin/funding?kind=card");
  await button(page, "新增信用卡").click();
  await field(page, "卡片名称").fill("采购卡 " + info.repeatEachIndex + "-" + info.retry);
  await field(page, "发卡机构").fill("Fixture bank");
  await field(page, "卡片尾号").fill("0191");
  await button(page, "保存信用卡").click();
  const sheet = drawer(page);
  await expect(sheet.getByRole("heading", { name: /采购卡/ })).toBeVisible();
  const cardId = new URL(page.url()).searchParams.get("item")!;
  await close(page);
  await page.getByRole("link", { name: "礼品卡", exact: true }).click();
  await button(page, "礼品卡入库").click();
  const code = "TESTGIFT" + date;
  await sheet.getByLabel("兑换编号").fill(code);
  await field(page, "礼品卡面额").fill("20.25");
  await field(page, "实付金额").fill("141");
  await field(page, "实付币种").fill("CNY");
  await sheet.getByLabel("购卡信用卡").selectOption(cardId);
  await button(page, "保存礼品卡").click();
  await expect(sheet.getByRole("heading", { name: /GC-/ })).toBeVisible();
  const id = new URL(page.url()).searchParams.get("item")!;
  await expect(page.locator("body")).not.toContainText(code);
  await sheet.getByRole("button", { name: "登记兑换" }).click();
  await field(page, "兑换到苹果账号").selectOption(accountId);
  await expect(sheet.getByText(/本次增加 20.25 USD/)).toBeVisible();
  await fits(page);
  await sheet.getByRole("checkbox").check();
  await button(page, "确认登记并入账").click();
  await expect(sheet.getByText("已登记兑换，苹果余额及流水已更新")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "登记兑换" })).toHaveCount(0);
  await sheet.getByRole("link", { name: email, exact: true }).click();
  await expect(sheet.getByRole("heading", { name: /24.05 USD/ })).toBeVisible();
  await expect(sheet.getByText("充值 · +20.25 USD")).toHaveCount(1);
  await sheet.getByRole("link", { name: /礼品卡 GC-/ }).click();
  await expect(page).toHaveURL(
    (url) => url.pathname === "/admin/funding" && url.searchParams.get("item") === id,
  );
  await expect(sheet.getByRole("link", { name: email, exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "查看兑换编号" })).toHaveCount(0);
  await close(page);
  await fits(page);
  await page.goto("/admin/funding?kind=card&item=" + cardId);
  await expect(sheet.getByText(/GC-/)).toBeVisible();
  await page.goto("/admin/audit?type=gift");
  await expect(page.locator("body")).not.toContainText(code);
  await expect(page.getByText("登记兑换并入账", { exact: true }).first()).toBeVisible();
});

test("mobile quick navigation and desktop keyboard access", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/admin");
  await button(page, "全部菜单").click();
  await drawer(page).getByRole("link", { name: "礼品卡", exact: true }).click();
  await expect(page.getByRole("heading", { name: "购卡与兑换", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.keyboard.press("Control+k");
  const search = drawer(page).getByRole("searchbox");
  await search.fill("手机号");
  await search.press("Enter");
  await expect(page).toHaveURL(/resources\?kind=phone/);
});
