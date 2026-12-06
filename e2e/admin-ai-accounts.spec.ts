import { expect, test } from "@playwright/test";

test("an administrator records, checks and marks an AI account sold", async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-real-ip": "192.0.2.212" });
  await page.goto("/login?next=/admin/ai-accounts");
  await page.getByLabel("邮箱").fill("e2e-admin@example.com");
  await page.getByLabel("密码", { exact: true }).fill("e2e-admin-pass");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page.getByRole("heading", { name: "AI 账号库" })).toBeVisible();

  const reference = "演练账号 " + Date.now();
  const form = page.getByRole("form", { name: "录入账号" });
  await form.getByLabel("平台", { exact: true }).fill("演练平台");
  await form.getByLabel("账号标识").fill(reference);
  await form.getByRole("button", { name: "录入账号" }).click();

  const row = page.getByRole("article", { name: reference });
  await expect(row.getByText("在库", { exact: true })).toBeVisible();
  await expect(row.locator(".badge").filter({ hasText: /^待确认$/ })).toBeVisible();
  await row.getByLabel("检查结果").selectOption("BANNED");
  await row.getByRole("button", { name: "保存检查结果" }).click();
  await expect(row.locator(".badge").filter({ hasText: /^已封禁$/ })).toBeVisible();

  await row.getByRole("button", { name: "标为已售" }).click();
  await expect(row.getByText("已售", { exact: true })).toBeVisible();
  await expect(row.getByRole("button", { name: "保存检查结果" })).toHaveCount(0);
  await row.getByRole("button", { name: "放回库存" }).click();
  await expect(row.getByText("在库", { exact: true })).toBeVisible();
  await expect(row.locator(".badge").filter({ hasText: /^待确认$/ })).toBeVisible();
});
