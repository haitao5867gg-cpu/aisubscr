import { expect, test } from "@playwright/test";

test.use({ timezoneId: "Asia/Shanghai" });

test("a staging administrator records a store account and manages both AI links", async ({ page }) => {
  test.skip(process.env.AISUBSCR_ENV !== "staging", "The account inventory is enabled on staging.");
  test.setTimeout(60_000);
  await page.setExtraHTTPHeaders({ "x-real-ip": "192.0.2.215" });
  await page.goto("/login?next=/admin");
  await page.getByLabel("邮箱").fill("e2e-admin@example.com");
  await page.getByLabel("密码", { exact: true }).fill("e2e-admin-pass");
  await page.getByRole("button", { name: "登录" }).click();
  await page.getByRole("link", { name: "苹果与谷歌账号管理" }).click();
  await page.clock.setFixedTime(new Date("2026-12-09T16:37:45Z"));
  await page.getByRole("button", { name: "录入账号" }).click();

  const suffix = Date.now();
  const email = `store-${suffix}@example.invalid`;
  const password = "fictional store password";
  const create = page.getByRole("form", { name: "录入账号" });
  await expect(create.getByLabel("注册日期")).toHaveValue("2026-12-10");
  await expect(create.getByLabel("当地时间（选填）")).toHaveValue("00:37");
  await create.getByLabel("登录邮箱").fill(email);
  await create.getByLabel("账号密码").fill(password);
  await create.getByLabel("商店区服").fill("US");
  await create.getByLabel("账号余额").fill("0.00");
  await create.getByLabel("币种（如 USD）").fill("USD");
  await create.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.getByRole("heading", { name: email })).toBeVisible();

  const edit = page.getByRole("form", { name: "账号资料" });
  await expect(edit.getByLabel("注册日期")).toHaveValue("2026-12-10");
  await expect(edit.getByLabel("当地时间（选填）")).toHaveValue("00:37");
  await expect(edit.getByLabel("更换账号密码")).toHaveValue("");
  await expect(edit.getByText(password, { exact: true })).toHaveCount(0);
  await edit.getByRole("button", { name: "查看密码" }).click();
  await expect(edit.getByText(password, { exact: true })).toBeVisible();
  await edit.getByRole("button", { name: "隐藏密码" }).click();
  await expect(edit.getByText(password, { exact: true })).toHaveCount(0);
  await edit.getByLabel("账号状态").selectOption("ACTIVE");
  await edit.getByLabel("账号余额").fill("12.35");
  await edit.getByLabel("注册日期").fill("2025-06-14");
  await edit.getByLabel("当地时间（选填）").fill("14:30");
  await edit.getByRole("button", { name: "保存", exact: true }).click();
  await expect(edit.getByRole("status")).toHaveText("已保存");

  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "资金流水" }).click();
  await expect(drawer.getByText("校正至 · +12.35 USD")).toBeVisible();
  await drawer.getByLabel("金额", {exact:true}).fill("0.10");
  await drawer.getByRole("button", { name: "确认入账" }).click();
  await expect(drawer.getByText("充值 · +0.1 USD")).toBeVisible();
  await drawer.getByRole("button", { name: "AI 账号绑定" }).click();
  const references = {
    Claude: `claude-${suffix}@example.invalid`,
    GPT: `gpt-${suffix}@example.invalid`,
  };
  for (const [platform, accountRef] of Object.entries(references)) {
    const created = await page.request.post("/api/admin/ai-accounts", { data: { platform, accountRef } });
    expect(created.status()).toBe(201);
    const { account } = await created.json();
    const slot = page.getByRole("article", { name: platform, exact: true });
    await slot.getByRole("searchbox").fill(accountRef);
    await slot.getByRole("button", { name: "搜索" }).click();
    await slot.getByRole("combobox").selectOption(account.id);
    await slot.getByRole("button", { name: "绑定", exact: true }).click();
    await expect(slot.getByRole("link", { name: accountRef })).toBeVisible();
  }

  await page.getByRole("article", { name: "Claude", exact: true }).getByRole("link").click();
  await expect(page.getByRole("article", { name: references.Claude }).getByRole("link", { name: `苹果 · ${email}` })).toBeVisible();
  await page.getByRole("link", { name: `苹果 · ${email}` }).click();
  const gpt = page.getByRole("article", { name: "GPT", exact: true });
  page.once("dialog", dialog => dialog.accept());
  await gpt.getByRole("button", { name: "解绑" }).click();
  await expect(gpt.getByText("未绑定", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "查看绑定历史" }).click();
  await expect(page.getByText("payment_account.unbind", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "账号资料", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole("link", { name: "返回苹果与谷歌账号库" }).click();
  const row = page.locator("tbody tr").filter({hasText:email});
  await expect(row.getByText("12.45 USD", { exact: true })).toBeVisible();
  await expect(row.getByText("2025-06-14 14:30", { exact: true })).toBeVisible();
  await expect(row.locator("select.storeState")).toHaveValue("ACTIVE");
  await expect(row.getByText(references.Claude, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
