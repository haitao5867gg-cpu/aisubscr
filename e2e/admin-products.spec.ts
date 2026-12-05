import { expect, test } from "@playwright/test";

let octet = 90;

test.beforeEach(async ({ page }, info) => {
  octet += 1;
  const host = (Date.now() + octet * 11 + info.retry * 40) % 200 + 20;
  await page.setExtraHTTPHeaders({ "x-real-ip": `192.0.2.${host}` });
  await page.goto("/login?next=/admin/products");
  await page.getByLabel("邮箱").fill("e2e-admin@example.com");
  await page.getByLabel("密码", { exact: true }).fill("e2e-admin-pass");
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/products");
});

test("product validation names the affected fields and moves focus to the first error", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const form = page.locator("form").filter({ has: page.locator("#new-name") });
  const save = form.getByRole("button", { name: "保存" });
  const name = form.getByLabel("名称", { exact: true });
  const description = form.getByLabel("描述", { exact: true });
  const days = form.getByLabel("使用天数");
  const productName = `商品表单验证 ${Date.now()}`;

  await save.click();
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport();
  await expect(name).toHaveAccessibleDescription("请填写商品名称。");
  await expect(description).toHaveAccessibleDescription("请填写商品描述。");
  await expect(name).toHaveAttribute("aria-invalid", "true");

  await name.fill(productName);
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await save.click();
  await expect(description).toBeFocused();
  await description.fill("用于验证字段提示与正常保存。");

  await days.fill("0");
  const [response] = await Promise.all([
    page.waitForResponse((result) => result.url().endsWith("/api/admin/products") && result.request().method() === "POST"),
    save.click(),
  ]);
  expect(response.status()).toBe(400);
  await expect(days).toBeFocused();
  await expect(days).toHaveAccessibleDescription("使用天数请输入 1 到 3,660 之间的整数，或留空。");
  await expect(name).toHaveValue(productName);

  await days.fill("30");
  await form.getByRole("checkbox", { name: "在商城显示" }).uncheck();
  await save.click();
  const row = page.locator("details").filter({ hasText: productName });
  await expect(row.locator("summary")).toContainText("下架");
  await row.locator("summary").click();
  await row.getByRole("button", { name: "删除" }).click();
  await expect(row).toHaveCount(0);
});

test("an admin creates, edits, unlists, and deletes a product", async ({ page }) => {
  test.setTimeout(60_000);
  const name = `冒烟商品 ${Date.now()}`;
  await page.locator("#new-name").fill(name);
  await page.locator("#new-description").fill("质量回归用的商品，不含账号交付。");
  await page.locator("#new-price").fill("12.50");
  await page.locator("#new-stock").fill("4");
  await page.locator("form").filter({ has: page.locator("#new-name") }).getByRole("button", { name: "保存" }).click();

  const row = page.locator("details").filter({ hasText: name });
  await expect(row.locator("summary")).toContainText("¥12.50");
  await expect(row.locator("summary")).toContainText("上架");
  await expect(row.locator("summary")).toContainText("库存 4");

  await page.goto("/products");
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();

  await page.goto("/admin/products");
  if (!(await row.getByLabel("价格（元）").isVisible())) await row.locator("summary").click();
  const stock = row.getByLabel("库存", { exact: true });
  const productId = (await stock.getAttribute("id"))!.replace(/-stock$/, "");
  const endpoint = "/api/admin/products/" + productId;
  await row.getByLabel("价格（元）").fill("15.00");
  expect((await page.request.patch(endpoint, { data: { stock: 3, expectedStock: 4 } })).status()).toBe(200);
  await row.getByRole("button", { name: "保存" }).click();
  await expect(row.locator("summary")).toContainText("¥15.00");
  await expect(stock).toHaveValue("3");

  await stock.fill("6");
  expect((await page.request.patch(endpoint, { data: { stock: 2, expectedStock: 3 } })).status()).toBe(200);
  await row.getByRole("button", { name: "保存" }).click();
  await expect(row.getByText("库存已更新。请查看最新剩余数量后重新提交。")).toBeVisible();
  await expect(stock).toHaveValue("2");

  await stock.fill("0");
  await row.getByRole("button", { name: "保存" }).click();
  await expect(row.locator("summary")).toContainText("库存 0");
  await row.getByRole("checkbox", { name: "在商城显示" }).uncheck();
  await row.getByRole("button", { name: "保存" }).click();
  await expect(row.locator("summary")).toContainText("¥15.00");
  await expect(row.locator("summary")).toContainText("下架");

  await page.goto("/products");
  await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(0);

  await page.goto("/admin/products");
  if (!(await row.getByRole("button", { name: "删除" }).isVisible())) await row.locator("summary").click();
  await row.getByRole("button", { name: "删除" }).click();
  await expect(page.locator("details").filter({ hasText: name })).toHaveCount(0);
});
