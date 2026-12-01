import { expect, test, type Page } from "@playwright/test";

let octet = 110;

test.beforeEach(async ({ page }, info) => {
  octet += 1;
  const host = (Date.now() + octet * 7 + info.retry * 40) % 200 + 20;
  await page.setExtraHTTPHeaders({ "x-real-ip": `203.0.113.${host}` });
});

async function noSideScroll(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("main")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, path).toBeLessThanOrEqual(1);
}

test("phone-width storefront and account pages stay within the viewport", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator("header").getByRole("link", { name: "登录", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=\/account$/);
  for (const path of ["/", "/products", "/help", "/contact", "/login", "/cart", "/blog"]) {
    await noSideScroll(page, path);
  }
  const product = page.getByRole("link", { name: /查看详情 · / }).first();
  await page.goto("/products");
  await product.click();
  await expect(page).toHaveURL(/\/products\//);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await page.getByRole("button", { name: "菜单" }).click();
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "我的订单" }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await expect(page.getByRole("button", { name: "菜单" })).toHaveAttribute("aria-expanded", "false");

  const email = `mobile-${Date.now()}@example.com`;
  await page.goto("/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "注册账号" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");
  for (const path of ["/account", "/account/security", "/orders"]) {
    await noSideScroll(page, path);
  }
});
