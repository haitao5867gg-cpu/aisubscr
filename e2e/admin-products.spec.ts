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
  if(process.env.AISUBSCR_ENV==="staging")await page.getByRole("button",{name:"新增商品"}).click();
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

test("an admin manages a product whose stock follows the linked account checks", async ({ page }) => {
  test.setTimeout(60_000);
  const name = `冒烟商品 ${Date.now()}`;
  const form = page.locator("form").filter({ has: page.locator("#new-name") });
  await expect(form.locator('input[name="stock"]')).toHaveCount(0);
  await expect(form.locator("#new-available-stock")).toHaveText("0");
  await page.locator("#new-name").fill(name);
  await page.locator("#new-description").fill("用于验证账号库库存的演练商品。");
  await page.locator("#new-price").fill("12.50");
  const [created] = await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/api/admin/products") && response.request().method() === "POST"),
    form.getByRole("button", { name: "保存" }).click(),
  ]);
  expect(created.ok()).toBeTruthy();
  const { product } = await created.json();
  expect(product).toMatchObject({ stock: 0, usesAccountStock: true });

  const row = page.locator("details").filter({ hasText: name });
  await expect(row.locator("summary")).toContainText("¥12.50");
  await expect(row.locator("summary")).toContainText("上架");
  await expect(row.locator("summary")).toContainText("库存 0");

  const endpoint = "/api/admin/products/" + product.id;
  expect((await page.request.patch(endpoint, { data: { stock: 9 } })).status()).toBe(400);
  const registered = await page.request.post("/api/admin/ai-accounts", {
    data: { platform: "库存演练", accountRef: name, productId: product.id },
  });
  expect(registered.status()).toBe(201);
  const { account } = await registered.json();
  await page.reload();
  await expect(row.locator("summary")).toContainText("库存 0");
  const accountEndpoint = "/api/admin/ai-accounts/" + account.id;
  expect((await page.request.patch(accountEndpoint, { data: { checkStatus: "ACTIVE" } })).status()).toBe(200);
  await page.reload();
  await expect(row.locator("summary")).toContainText("库存 1");

  await page.goto("/products");
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();

  await page.goto("/admin/products");
  if (!(await row.getByLabel("价格（元）").isVisible())) await row.locator("summary").click();
  const stock = row.locator("output");
  await expect(stock).toHaveText("1");
  await row.getByLabel("价格（元）").fill("15.00");
  await row.getByRole("button", { name: "保存" }).click();
  await expect(row.locator("summary")).toContainText("¥15.00");
  await expect(stock).toHaveText("1");

  expect((await page.request.patch(accountEndpoint, { data: { checkStatus: "BANNED" } })).status()).toBe(200);
  await page.reload();
  await expect(row.locator("summary")).toContainText("库存 0");
  await row.locator("summary").click();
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
