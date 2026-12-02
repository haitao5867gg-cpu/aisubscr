import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }, info) => {
  const bytes = createHash("sha256").update(info.title).digest();
  const host = (bytes[1] + info.retry) % 254 + 1;
  await page.setExtraHTTPHeaders({ "x-real-ip": `198.18.${bytes[0]}.${host}` });
});

test("home, health, plans redirect, structured data, and unknown paths", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const telegram = page.getByRole("link", { name: "Telegram 客服群", exact: true });
  await expect(telegram).toBeVisible();
  await expect(telegram).toHaveAttribute("href", "https://t.me/+i1L8T93oLU44NWU1");
  const organization = await page.locator('script[type="application/ld+json"]').textContent();
  expect(organization).toContain("Organization");
  expect(organization).toContain("aisubscr");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/brand\/storefront-share-202612\.png$/);

  await page.getByRole("link", { name: "查看 Claude Pro 试点说明", exact: true }).click();
  await expect(page).toHaveURL(/\/claude-pro$/);
  await expect(page.getByText("暂未开放购买", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "体验示例订单", exact: true }).click();
  await expect(page).toHaveURL(/\/products$/);

  const legacyCatalog = await request.get("/plans", { maxRedirects: 0 });
  expect(legacyCatalog.status()).toBe(308);
  expect(new URL(legacyCatalog.headers().location, legacyCatalog.url()).pathname).toBe("/products");
  await page.getByRole("link", { name: /查看详情 · / }).first().click();
  await expect(page).toHaveURL(/\/products\//);
  const productLd = await page.locator('script[type="application/ld+json"]').textContent();
  expect(productLd).toContain("Product");
  expect(productLd).toContain("CNY");

  const health = await request.get("/api/health");
  expect(health.ok()).toBeTruthy();
  const body = await health.json();
  expect(body).toMatchObject({ ok: true, db: true });
  expect(body).toHaveProperty("version");
  expect(body).toHaveProperty("commit");
  expect(JSON.stringify(body)).not.toContain("SESSION_SECRET");
  expect(health.headers()["content-security-policy"]).toBeUndefined();

  await page.goto("/this-page-is-missing");
  await expect(page.getByRole("heading", { name: "页面不存在" })).toBeVisible();
  await page.getByRole("link", { name: "浏览商品", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/products");
});

test("forgot password sends an unknown email to register", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("邮箱").fill("missing@example.com");
  await page.getByRole("button", { name: "发送验证码" }).click();
  await expect(page.getByText("该邮箱尚未注册")).toBeVisible();
  await page.waitForURL(/\/register\?/);
  const url = new URL(page.url());
  expect(url.pathname).toBe("/register");
  expect(url.searchParams.get("email")).toBe("missing@example.com");
  await expect(page.getByLabel("邮箱")).toHaveValue("missing@example.com");
});

test("catalog search and type filters can be combined and cleared", async ({ page }) => {
  await page.goto("/products");
  await page.getByRole("link", { name: "单次商品", exact: true }).click();
  await expect(page).toHaveURL(/type=one-time/);
  await page.getByRole("link", { name: "价格升序", exact: true }).click();
  await expect(page.getByRole("link", { name: "价格升序", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("searchbox", { name: "搜索商品" }).fill("示例商品 A");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page).toHaveURL(/sort=price-low/);
  await expect(page.getByRole("link", { name: "查看详情 · 示例商品 A" })).toBeVisible();
  await page.getByRole("link", { name: "订阅商品", exact: true }).click();
  await expect(page.getByText("没有找到匹配的商品")).toBeVisible();
  await page.getByRole("link", { name: "清除筛选", exact: true }).click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("searchbox", { name: "搜索商品" })).toHaveValue("");
});

test("register, logout, and login", async ({ page }) => {
  const email = `e2e-${Date.now()}@example.com`;
  const password = "secret12";

  await page.goto("/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "注册账号" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");
  await expect(page.getByRole("heading", { name: "暂无近期记录", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "退出" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/");

  await page.goto("/login");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");
});

test("add to cart, mock pay, and mark the order paid", async ({ page }) => {
  const email = `pay-${Date.now()}@example.com`;
  await page.goto("/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "注册账号" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");

  await page.goto("/");
  await page.getByRole("link", { name: /查看详情 · / }).click();
  await page.getByRole("button", { name: "加入结算" }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByText("示例商品 A", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "提交订单" }).click();
  await expect(page).toHaveURL(/\/orders\//);
  await page.getByRole("button", { name: "去支付" }).click();
  await expect(page.getByText("支付成功")).toBeVisible();
  await expect(page.locator(".badge-paid").first()).toHaveText("已支付");

  await page.goto("/orders");
  await page.getByRole("searchbox", { name: "搜索我的订单" }).fill("示例商品 A");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  await expect(page.getByRole("link", { name: /示例商品 A/ })).toBeVisible();
  const status = page.getByRole("navigation", { name: "订单状态" });
  await status.getByRole("link", { name: "待付款", exact: true }).click();
  await expect(page.getByText("没有找到匹配的订单")).toBeVisible();
  await status.getByRole("link", { name: "已付款", exact: true }).click();
  const orderLink = page.getByRole("link", { name: /示例商品 A/ });
  await expect(orderLink).toHaveAttribute("href", /\/orders\/[^?]+\?/);
  const detailUrl = new URL((await orderLink.getAttribute("href"))!, page.url());
  await orderLink.click();
  await expect(page).toHaveURL(detailUrl.href);
  await page.getByRole("link", { name: "返回订单列表", exact: true }).click();
  await expect(page).toHaveURL((url) =>
    url.pathname === "/orders" && url.searchParams.get("q") === "示例商品 A" && url.searchParams.get("status") === "paid",
  );
});

test("account security changes the password and keeps this session", async ({ page }) => {
  const email = `sec-${Date.now()}@example.com`;
  await page.goto("/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "注册账号" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");

  await page.goto("/account/security");
  await expect(page.getByRole("heading", { name: "账号安全" })).toBeVisible();
  await page.getByLabel("当前密码").fill("secret12");
  await page.getByLabel("新密码", { exact: true }).fill("secret13");
  await page.getByLabel("再输入一次新密码").fill("secret13");
  await page.getByRole("button", { name: "修改密码" }).click();
  await expect(page.getByText("密码已更新")).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/account/security");

  await page.getByRole("button", { name: "退出" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await page.goto("/login");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page.getByText("邮箱或密码错误")).toBeVisible();
  await page.getByLabel("密码", { exact: true }).fill("secret13");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");
});

test("footer, help, policies, and contact are linked", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("示例公告")).toBeVisible();
  await page.getByRole("link", { name: "服务条款" }).click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(page.getByRole("note")).toContainText("试点预览和演示订单");
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { name: "隐私政策" })).toBeVisible();
  await page.goto("/refund");
  await expect(page.getByRole("heading", { name: "退款政策" })).toBeVisible();
  await page.goto("/help");
  await expect(page.getByText("支付会真实扣款吗？")).toBeVisible();
  await page.goto("/contact");
  await expect(page.getByText("aisubscr-demo")).toBeVisible();
  await expect(page.getByText("10000")).toBeVisible();
});

test("the language switch changes the home page copy", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Claude Pro pilot");
  await expect(page.getByRole("link", { name: "View the Claude Pro pilot", exact: true })).toBeVisible();
  await page.goto("/products");
  await expect(page.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/help");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Help center");
  await page.getByRole("button", { name: "中文" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("帮助中心");
});

test("a promo code discounts checkout and the unpaid order shows a countdown", async ({ page }) => {
  const email = `coupon-${Date.now()}@example.com`;
  await page.goto("/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "注册账号" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");

  await page.goto("/");
  await page.getByRole("link", { name: /查看详情 · / }).click();
  await page.getByRole("button", { name: "加入结算" }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await page.getByLabel("优惠码").fill("SAVE10");
  await page.getByRole("button", { name: "使用" }).click();
  await expect(page.getByText("¥89.10")).toBeVisible();
  await page.getByRole("button", { name: "提交订单" }).click();
  await expect(page).toHaveURL(/\/orders\//);
  await expect(page.getByText("SAVE10")).toBeVisible();
  await expect(page.getByText("¥89.10")).toBeVisible();
  await expect(page.getByText(/请在 \d{2}:\d{2} 内完成支付/)).toBeVisible();
});

test("admin dashboard is staff-only", async ({ page }) => {
  const email = `shopper-${Date.now()}@example.com`;
  await page.goto("/register");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "注册账号" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");
  await page.goto("/admin");
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await page.goto("/admin/coupons");
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await page.goto("/admin/faq");
  await expect(page).toHaveURL((url) => url.pathname === "/");

  await page.goto("/login?next=/admin");
  await page.getByLabel("邮箱").fill("e2e-admin@example.com");
  await page.getByLabel("密码", { exact: true }).fill("e2e-admin-pass");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin");
  await expect(page.getByRole("heading", { name: "今日", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "近 7 日收入", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "最近订单", exact: true })).toBeVisible();
  await page.goto("/admin/coupons");
  await expect(page.getByRole("heading", { name: "优惠码", exact: true })).toBeVisible();
  await page.goto("/admin/faq");
  await expect(page.getByRole("heading", { name: "帮助中心", exact: true })).toBeVisible();
});
