import { expect, test, type Page } from "@playwright/test";

test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

async function openCart(page: Page, ip: string) {
  await page.setExtraHTTPHeaders({ "x-real-ip": ip });
  await page.goto("/products");
  await page.getByRole("link", { name: "查看详情 · 示例商品 A" }).tap();
  await page.getByRole("button", { name: "加入购物车并去结算" }).tap();
  await expect(page.locator(".cart-line-total")).toHaveText("¥99.00");
  await expect(page.locator("main").getByRole("link", { name: "登录并返回结算" })).toHaveCount(1);
  await page.locator("main").getByRole("link", { name: "注册", exact: true }).tap();
  await page.getByLabel("邮箱", { exact: true }).fill("pilot-" + ip.replaceAll(".", "-") + "-" + Date.now() + "@example.com");
  await page.getByLabel("密码", { exact: true }).fill("secret12");
  await page.getByRole("button", { name: "注册账号" }).tap();
  await expect(page).toHaveURL((url) => url.pathname === "/cart");
  await expect(page.locator(".cart-line-total")).toHaveText("¥99.00");
}

async function openOrder(page: Page) {
  await page.getByRole("button", { name: "提交订单" }).tap();
  await expect(page).toHaveURL((url) => url.pathname.startsWith("/orders/"));
  await expect(page.getByRole("button", { name: "去支付" })).toBeEnabled();
}

test("recalculates an applied discount and recovers from an interrupted payment", async ({ page }, info) => {
  await openCart(page, "198.19.12." + (40 + info.retry));
  await page.getByLabel("优惠码", { exact: true }).fill("SAVE10");
  await page.getByRole("button", { name: "使用", exact: true }).tap();
  await expect(page.locator(".checkout-payable strong")).toHaveText("¥89.10");
  await page.getByRole("button", { name: "增加", exact: true }).tap();
  await expect(page.locator(".checkout-payable strong")).toHaveText("¥178.20");
  await openOrder(page);
  await expect(page.locator(".summary-card")).toContainText("¥178.20");

  const start = "**/api/orders/*/pay";
  await page.route(start, (request) => request.abort());
  await page.getByRole("button", { name: "去支付" }).tap();
  await expect(page.getByText("订单仍待付款。可以重新尝试支付。")).toBeVisible();
  await page.unroute(start);

  // The successful payment response is lost after the server records it.
  await page.route((url) => url.pathname.endsWith("/mock-pay"), async (route) => {
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.abort();
  });
  await page.getByRole("button", { name: "去支付" }).tap();
  await expect(page.getByText("支付成功", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "已付款，待交付" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "问题描述", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "生成演示交付" }).tap();
  await expect(page.getByRole("heading", { name: "已交付，待验收" })).toBeVisible();
  const confirm = page.getByRole("button", { name: "确认交付可用" });
  await expect(confirm).toBeDisabled();
  await page.getByLabel("已查看演示交付说明").check();
  await page.getByLabel("已核对示例方案和到期时间").check();
  await page.getByLabel("已完成验收演练").check();
  await confirm.tap();
  await expect(page.getByRole("heading", { name: "交付已确认" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "问题描述", exact: true })).toHaveCount(0);

  const orderPath = new URL(page.url()).pathname;
  const orderNo = (await page.getByRole("heading", { level: 1 }).innerText()).trim();
  await page.getByRole("button", { name: "菜单", exact: true }).tap();
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "售后服务", exact: true }).tap();
  await expect(page).toHaveURL((url) => url.pathname === "/tickets");
  await page.getByRole("link", { name: "新建工单", exact: true }).tap();
  await expect(page).toHaveURL((url) => url.pathname === "/tickets/new");
  await page.getByLabel("关联订单", { exact: true }).selectOption({ label: orderNo });
  await page.getByLabel("分类", { exact: true }).selectOption("order");
  const subject = "关联订单的售后工单";
  await page.getByLabel("主题", { exact: true }).fill(subject);
  await page.getByLabel("问题描述", { exact: true }).fill("通过独立入口提交的订单问题。");
  await page.getByRole("button", { name: "提交", exact: true }).tap();
  await expect(page.getByRole("heading", { level: 1, name: subject, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: orderNo, exact: true })).toHaveAttribute("href", orderPath);
});

test("publishes an estimated time and instructions only in the buyer's order", async ({ page, browser }, info) => {
  await openCart(page, "198.19.12." + (80 + info.retry));
  await openOrder(page);
  await page.getByRole("button", { name: "去支付" }).tap();
  await expect(page.getByText("支付成功", { exact: true })).toBeVisible();
  const orderPath = new URL(page.url()).pathname;
  const id = orderPath.split("/").pop();
  const publicPath = await page.locator(".order-share a").getAttribute("href");
  const operator = await browser.newContext({ baseURL: new URL(page.url()).origin });
  try {
    const admin = await operator.newPage();
    await admin.setExtraHTTPHeaders({ "x-real-ip": "198.19.12." + (120 + info.retry) });
    await admin.goto("/login?next=/admin/orders/" + id);
    await admin.getByLabel("邮箱", { exact: true }).fill("e2e-admin@example.com");
    await admin.getByLabel("密码", { exact: true }).fill("e2e-admin-pass");
    await admin.getByRole("button", { name: "登录", exact: true }).click();
    await expect(admin).toHaveURL((url) => url.pathname === "/admin/orders/" + id);
    const estimate = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 16);
    await admin.getByLabel("预计交付", { exact: true }).fill(estimate);
    await admin.getByRole("button", { name: "保存预计交付时间" }).click();
    await expect(admin.getByText("order.delivery_estimate", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("等待客服确认", { exact: true })).toHaveCount(0);
    const formatted = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date(estimate + "+08:00"));
    await expect(page.locator(".order-delivery")).toContainText(formatted);

    const instructions = "请在演示中核对方案和到期日。";
    await admin.getByLabel("交付方案", { exact: true }).fill("试点验收样例");
    await admin.getByLabel("查收与使用说明", { exact: true }).fill(instructions);
    await admin.getByRole("button", { name: "保存并发布交付" }).click();
    await expect(admin.getByText("order.delivery_publish", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.locator(".order-delivery")).toContainText(instructions);
    const shared = await page.request.get(publicPath!);
    expect(shared.ok()).toBe(true);
    expect(await shared.text()).not.toContain(instructions);
  } finally {
    await operator.close();
  }
});
