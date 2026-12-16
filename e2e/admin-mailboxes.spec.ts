import { test, expect } from "@playwright/test";
test("staging mailbox inventory, encrypted details and AI link", async ({ page }) => {
  test.skip(process.env.AISUBSCR_ENV !== "staging");
  await page.setExtraHTTPHeaders({ "x-real-ip": "192.0.2.139" });
  await page.goto("/login?next=/admin/mailboxes");
  await page.getByLabel("邮箱").fill("e2e-admin@example.com");
  await page.getByLabel("密码", { exact: true }).fill("e2e-admin-pass");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  const main = page.locator(".mbx");
  const click = (name: string) => main.getByRole("button", { name, exact: true }).click();
  await click("＋ 新增邮箱");
  const address = "e2e-" + Date.now() + "@example.invalid";
  await main.getByLabel("邮箱地址").fill(address);
  await main.getByLabel("邮箱密码", { exact: true }).fill("e2e-only");
  await main.locator('[name="health"]').selectOption("ACTIVE");
  await click("预览");
  await click("确认添加并关联");
  await main.getByText(address, { exact: true }).click();
  await click("查看");
  await expect(main.getByText("e2e-only")).toBeVisible();
  await click("收件箱");
  await expect(main.getByText(/模拟预览/)).toBeVisible();
  await click("AI 账号");
  page.once("dialog", (d) => d.accept());
  await click("新增 CLAUDE 账号记录");
  await expect(main.getByText("查看 AI 账号 ›")).toBeVisible();
  for (const w of [320, 390]) {
    await page.setViewportSize({ width: w, height: 840 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
  await page.goto("/admin/mailboxes");
  await expect(main.getByText(address, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
