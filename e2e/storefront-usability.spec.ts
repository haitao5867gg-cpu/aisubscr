import { expect, test } from "@playwright/test";

test("registration waits for client code and highlights the field to correct", async ({ page, request }) => {
  const html = await (await request.get("/register")).text();
  expect(html.match(/<form\b[^>]*>/)?.[0]).toContain('method="post"');
  expect(html.match(/<button\b[^>]*type="submit"[^>]*>/)?.[0]).toContain("disabled");

  await page.goto("/register");
  const submit = page.getByRole("button", { name: "注册账号" });
  const email = page.getByLabel("邮箱", { exact: true });
  const password = page.getByLabel("密码", { exact: true });

  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(password).not.toHaveAttribute("aria-invalid", "true");

  await email.fill("registration-preview@example.com");
  await password.fill("abc");
  await submit.click();
  await expect(password).toBeFocused();
  await expect(password).toHaveAttribute("aria-invalid", "true");
  await expect(email).not.toHaveAttribute("aria-invalid", "true");

  await page.getByRole("button", { name: "显示密码" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "隐藏密码" }).click();
  await expect(password).toHaveAttribute("type", "password");
});

test("the reset form can retry a failed request and change the verification address", async ({ page }) => {
  const route = "**/api/auth/forgot-password";
  await page.route(route, (request) => request.abort());
  await page.goto("/forgot-password");
  const email = page.getByLabel("邮箱", { exact: true });
  const sendCode = page.getByRole("button", { name: "发送验证码", exact: true });
  await email.fill("password-recovery@example.com");
  await sendCode.click();
  await expect(page.locator("main").getByRole("alert")).toContainText("发送失败");
  await expect(sendCode).toBeEnabled();

  await page.unroute(route);
  await page.route(route, (request) => request.fulfill({
    json: { ok: true, status: "sent", email: "password-recovery@example.com" },
  }));
  await sendCode.click();
  await expect(page.getByLabel("验证码", { exact: true })).toBeVisible();
  await expect(email).not.toBeEditable();

  await page.getByRole("button", { name: "更换邮箱" }).click();
  await expect(email).toBeEditable();
  await expect(page.getByLabel("验证码", { exact: true })).not.toBeVisible();
});

test("help can find the relevant question and provides a direct contact path", async ({ page }) => {
  await page.goto("/help");
  await page.getByRole("searchbox", { name: "搜索常见问题" }).fill("订单号");
  await page.getByRole("button", { name: "搜索", exact: true }).click();
  const summary = page.getByText("怎样查看订单？", { exact: true });
  await expect(summary).toBeVisible();
  await summary.click();
  await expect(page.getByText(/可用订单号或商品名称搜索/)).toBeVisible();

  await page.goto("/contact");
  await page.getByRole("link", { name: "新建工单", exact: true }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  expect(new URL(page.url()).searchParams.get("next")).toBe("/tickets/new");
});

test("Escape closes the support panel and restores focus", async ({ page }) => {
  await page.goto("/help");
  const toggle = page.getByRole("button", { name: "联系客服", exact: true });
  await toggle.click();
  const panel = page.getByRole("complementary", { name: "联系客服", exact: true });
  const link = panel.getByRole("link", { name: "帮助中心", exact: true });
  await expect(link).toBeVisible();
  await link.focus();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(toggle).toBeFocused();
});

test("logout can be retried after a network failure", async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-real-ip": "198.51.100.237" });
  await page.goto("/register");
  await page.getByLabel("邮箱", { exact: true }).fill("logout-retry-" + Date.now() + "@example.com");
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "注册账号" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");

  const route = "**/api/auth/logout";
  const logout = page.getByRole("button", { name: "退出", exact: true });
  await page.route(route, (request) => request.abort());
  await logout.click();
  await expect(page.locator("header").getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/account");

  await page.unroute(route);
  await logout.click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
});

test("email changes keep each verification code bound to the chosen address", async ({ page }) => {
  await page.setExtraHTTPHeaders({ "x-real-ip": "198.51.100.238" });
  await page.goto("/register");
  await page.getByLabel("邮箱", { exact: true }).fill("email-form-" + Date.now() + "@example.com");
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "注册账号" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account");

  await page.goto("/account/security");
  await page.route("**/api/account/email", (request) => request.fulfill({
    json: { ok: true, email: request.request().postDataJSON().email },
  }));

  const address = page.getByLabel("新邮箱", { exact: true });
  const code = page.getByLabel("验证码", { exact: true });
  const send = page.getByRole("button", { name: "发送验证码", exact: true });
  await address.fill("first-email@example.com");
  await send.click();
  await expect(address).not.toBeEditable();
  await code.fill("123456");
  await page.getByRole("button", { name: "修改收验证码的邮箱", exact: true }).click();
  await expect(code).toHaveCount(0);
  await address.fill("second-email@example.com");
  await send.click();
  await expect(address).toHaveValue("second-email@example.com");
  await expect(code).toHaveValue("");
  await page.getByRole("button", { name: "确认更换邮箱", exact: true }).click();
  await expect(code).toBeFocused();
  await expect(code).toHaveAttribute("aria-invalid", "true");
});

test("the storefront guide links to the customer journey", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("footer").getByRole("link", { name: "商城使用指南", exact: true })).toHaveAttribute("href", "/help/getting-started");
  await page.locator("main").getByRole("link", { name: /^商城使用指南/ }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/help/getting-started");
  const steps = page.getByRole("list", { name: "商城使用指南", exact: true });
  await expect(steps.getByRole("listitem")).toHaveCount(4);
  await expect(steps.getByRole("link", { name: "注册账号", exact: true })).toBeVisible();
  await steps.getByRole("link", { name: "我的订单", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/login" && url.searchParams.get("next") === "/orders");
});
