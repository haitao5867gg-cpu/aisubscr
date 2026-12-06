import { expect, test } from "@playwright/test";

test("an administrator promotes and demotes another user from the account details", async ({ page, request }, info) => {
  const email = `role-check-${Date.now()}@example.com`;
  const registered = await request.post("/api/auth/register", {
    headers: { "x-real-ip": `198.51.100.${216 + info.retry}` },
    data: { email, password: "secret12" },
  });
  expect(registered.ok()).toBeTruthy();

  await page.setExtraHTTPHeaders({ "x-real-ip": `203.0.113.${216 + info.retry}` });
  await page.goto("/login?next=/admin/users");
  await page.getByLabel("邮箱").fill("e2e-admin@example.com");
  await page.getByLabel("密码", { exact: true }).fill("e2e-admin-pass");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/users");
  await page.goto(`/admin/users?q=${encodeURIComponent(email)}`);
  await page.getByRole("link", { name: email }).click();
  await expect(page.locator('main .side-nav [aria-current="page"]')).toHaveAttribute("href", "/admin/users");

  const role = page.getByLabel("角色", { exact: true });
  const save = page.getByRole("button", { name: "保存角色" });
  await expect(role).toHaveValue("USER");
  await expect(save).toBeDisabled();
  await role.selectOption("ADMIN");
  await save.click();
  await expect(page.locator(".page-desc")).toContainText("角色 管理员");
  await expect(page.getByText("角色已更新", { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();

  await role.selectOption("USER");
  await save.click();
  await expect(page.locator(".page-desc")).toContainText("角色 普通用户");
  await expect(save).toBeDisabled();

  await page.getByRole("link", { name: "返回", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/users" && url.searchParams.get("q") === email);
  await expect(page.getByLabel("搜索邮箱或昵称")).toHaveValue(email);
});
