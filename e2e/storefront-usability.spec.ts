import { expect, test } from "@playwright/test";

test("registration highlights the field to correct and can reveal the password", async ({ page }) => {
  await page.goto("/register");
  const submit = page.getByRole("button", { name: "注册账号" });
  const email = page.getByLabel("邮箱", { exact: true });
  const password = page.getByLabel("密码", { exact: true });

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
