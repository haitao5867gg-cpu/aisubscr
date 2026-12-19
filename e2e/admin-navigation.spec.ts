import { expect, test } from "@playwright/test";

for (const width of [1280, 390]) {
  test(`admin navigation follows links and browser history at ${width}px`, async ({ page }, info) => {
    test.setTimeout(90_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": `192.0.2.${174 + (width === 390 ? 10 : 0) + info.retry}` });
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/login?next=/admin/products");
    await page.getByLabel("邮箱").fill("e2e-admin@example.com");
    await page.getByLabel("密码", { exact: true }).fill("e2e-admin-pass");
    await page.getByRole("button", { name: "登录", exact: true }).click();

    const nav = page.locator("main .side-nav");
    async function selected(path: string) {
      await expect(page).toHaveURL((url) => url.pathname === path);
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      await expect(nav.locator('[aria-current="page"]')).toHaveAttribute("href", path);
    }
    async function visit(path: string) {
      await nav.locator(`a[href="${path}"]`).click();
      await selected(path);
    }

    await selected("/admin/products");
    await page.locator("html").evaluate((element) => element.setAttribute("data-e2e-admin-document", "same"));
    await page.getByRole("link", { name: "管理账号库存", exact: true }).first().click();
    await expect(page.getByRole("heading", { name: "AI 账号库", exact: true })).toBeVisible();
    await selected("/admin/ai-accounts");

    const securityLink = page.locator('main .alert-mock a[href="/admin/security"]');
    await securityLink.click();
    await selected("/admin/security");
    await expect(securityLink).toHaveCount(0);
    if (width === 390) {
      await expect.poll(() => nav.evaluate((rail) => {
        const link = rail.querySelector('[aria-current="page"]')?.getBoundingClientRect();
        const left = rail.getBoundingClientRect().left + rail.clientLeft;
        return Boolean(link && link.left >= left - 1 && link.right <= left + rail.clientWidth + 1);
      })).toBe(true);
    }

    const paths = await nav.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
    const paymentAccounts = "/admin/payment-accounts";
    const stagingLinks = [paymentAccounts, "/admin/mailboxes", "/admin/resources", "/admin/funding", "/admin/worklist"];
    if (process.env.AISUBSCR_ENV === "staging") {
      for (const href of stagingLinks) expect(paths).toContain(href);
    } else {
      for (const href of stagingLinks) expect(paths).not.toContain(href);
    }
    expect(paths.filter((path) => !stagingLinks.includes(path))).toHaveLength(13);
    for (const path of paths) await visit(path);

    await visit("/admin/orders");
    await visit("/admin/users");
    await page.goBack();
    await selected("/admin/orders");
    await page.goForward();
    await selected("/admin/users");
    await expect(page.locator("html")).toHaveAttribute("data-e2e-admin-document", "same");
  });
}
