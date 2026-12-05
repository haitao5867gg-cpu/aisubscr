import { expect, test, type Page } from "@playwright/test";

test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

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
  await page.goto("/");
  const announcement = page.locator(".announce");
  await announcement.getByRole("button", { name: "关闭", exact: true }).tap();
  await expect(announcement).toHaveCount(0);
  await page.locator("header").getByRole("link", { name: "登录", exact: true }).tap();
  await expect(page).toHaveURL(/\/login\?next=\/account$/);
  await expect(announcement).toHaveCount(0);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/", "/products", "/help", "/contact", "/login", "/cart", "/blog"]) {
      await noSideScroll(page, path);
    }
  }
  const product = page.getByRole("link", { name: /查看详情 · / }).first();
  await page.goto("/products");
  await product.tap();
  await expect(page).toHaveURL(/\/products\//);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const menu = page.locator("header .menu-btn");
  const mobileNav = page.getByRole("navigation", { name: "主导航" });
  await menu.tap();
  await expect(mobileNav).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeFocused();
  await menu.tap();
  await page.touchscreen.tap(20, 824);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await menu.tap();
  await mobileNav.getByRole("link", { name: "我的订单" }).tap();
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

test("the first catalog offer is visible before scrolling at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/products");
  const offer = page.locator(".plan-card").first();
  await expect(offer.getByRole("heading")).toBeVisible();
  const detail = offer.getByRole("link", { name: /查看详情/ });
  const button = await detail.boundingBox();
  expect(button && button.y + button.height).toBeLessThanOrEqual(720);
  await page.getByText("筛选与排序", { exact: true }).tap();
  await expect(page.getByRole("navigation", { name: "商品排序" })).toBeVisible();
});

test("compact checkout and support work from a 320px touch screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/products");
  await page.getByRole("link", { name: "查看详情 · 示例商品 A", exact: true }).tap();
  const purchase = page.locator(".purchase-panel");
  const description = page.locator(".store-detail .detail-main");
  await expect(purchase).toBeVisible();
  expect((await purchase.boundingBox())!.y).toBeLessThan((await description.boundingBox())!.y);
  await purchase.getByRole("button", { name: "加入购物车并去结算", exact: true }).tap();
  await expect(page).toHaveURL((url) => url.pathname === "/cart");
  await page.getByRole("link", { name: "注册", exact: true }).last().tap();
  await expect(page).toHaveURL((url) => url.pathname === "/register" && url.searchParams.get("next") === "/cart");
  await page.getByLabel("邮箱", { exact: true }).fill(`mobile-cart-${Date.now()}@example.com`);
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "注册账号", exact: true }).tap();
  await expect(page).toHaveURL((url) => url.pathname === "/cart");
  await expect(page.locator(".checkout-steps [aria-current=step]")).toHaveText("3. 提交订单");
  await expect(page.locator(".cart-line-total")).toHaveText("¥99.00");
  await page.getByRole("button", { name: "增加", exact: true }).tap();
  await expect(page.locator(".cart-line-total")).toHaveText("¥198.00");

  const coupon = page.getByLabel("优惠码", { exact: true });
  expect((await coupon.boundingBox())!.height).toBeLessThan(64);
  await coupon.fill("SAVE10");
  await coupon.press("Enter");
  await expect(page.getByText("¥178.20", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "提交订单", exact: true }).tap();
  await expect(page).toHaveURL((url) => url.pathname.startsWith("/orders/"));

  await page.getByRole("button", { name: "菜单", exact: true }).tap();
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "联系客服", exact: true }).tap();
  await expect(page).toHaveURL((url) => url.pathname === "/contact");
  await expect(page.getByRole("link", { name: "Telegram 客服群", exact: true }))
    .toHaveAttribute("href", "https://t.me/+i1L8T93oLU44NWU1");
});
