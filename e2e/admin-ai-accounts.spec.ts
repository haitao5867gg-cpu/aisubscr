import { expect, test } from "@playwright/test";

test("an administrator records, checks and marks an AI account sold", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setExtraHTTPHeaders({ "x-real-ip": "192.0.2.212" });
  await page.goto("/login?next=/admin/ai-accounts");
  await page.getByLabel("邮箱").fill("e2e-admin@example.com");
  await page.getByLabel("密码", { exact: true }).fill("e2e-admin-pass");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page.getByRole("heading", { name: "AI 账号库" })).toBeVisible();

  const created = await page.request.post("/api/admin/products", {
    data: { name: "库存演练 " + "W".repeat(68), description: "后台移动布局测试", priceCents: 100, active: false },
  });
  expect(created.status()).toBe(200);
  const { product } = await created.json();
  await page.reload();
  const reference = "演练账号 " + Date.now() + "W".repeat(145);
  const staging = process.env.AISUBSCR_ENV === "staging";
  if (staging) await page.getByRole("button", { name: "录入账号", exact:true }).click();
  const form = page.getByRole("form", { name: "录入账号" });
  await form.getByLabel("平台", { exact: true }).fill("演练平台" + "W".repeat(55));
  await form.getByLabel("账号标识").fill(reference);
  await form.getByLabel("关联商品").selectOption(product.id);
  await page.locator("html").evaluate((element) => element.setAttribute("data-e2e-inventory-document", "same"));
  await form.getByRole("button", { name: "录入账号" }).click();

  const row = page.getByRole("article", { name: reference });
  await expect(row.getByText("在库", { exact: true })).toBeVisible();
  await expect(row.locator(".badge").filter({ hasText: /^待确认$/ })).toBeVisible();
  await expect(staging ? page.locator(".ops-ok[role=status]") : form.getByRole("status")).toHaveText("已保存");
  if (staging) await row.getByRole("button", { name:"管理", exact:true }).click();
  const editor = staging ? page.getByRole("dialog") : row;
  await editor.getByLabel("检查结果").selectOption("BANNED");
  await editor.getByRole("button", { name: "保存检查结果" }).click();
  await expect(editor.locator(".badge").filter({ hasText: /^已封禁$/ })).toBeVisible();
  await expect(editor.getByRole("status")).toHaveText("已保存");

  await editor.getByRole("button", { name: "标为已售" }).click();
  await expect(editor.getByText("已售", { exact: true })).toBeVisible();
  await expect(editor.getByRole("button", { name: "保存检查结果" })).toHaveCount(0);
  await editor.getByRole("button", { name: "放回库存" }).click();
  await expect(editor.getByText("在库", { exact: true })).toBeVisible();
  if (staging) await editor.getByRole("button", {name:"关闭"}).click();
  await expect(row.getByText("在库", { exact: true })).toBeVisible();
  await expect(row.locator(".badge").filter({ hasText: /^待确认$/ })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-e2e-inventory-document", "same");

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/admin/ai-accounts", "/admin/products", "/admin/audit"]) {
      await page.goto(path);
      await expect(page.locator("main .page-title")).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
  expect((await page.request.delete("/api/admin/products/" + product.id)).status()).toBe(200);
});
