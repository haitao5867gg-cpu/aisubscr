import type { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { AdminAiAccountActions, AdminAiAccountCreate } from "@/components/AdminAiAccountControls";
import { PaginationControls } from "@/components/PaginationControls";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { formatShanghai } from "@/lib/admin-stats";
import { aiAccountCheckStatus, aiAccountStockStatus, aiPlatformKey } from "@/lib/ai-accounts";
import { prisma } from "@/lib/db";
import { parseListPage } from "@/lib/list-page";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

type PlatformSummary = {
  platform: string;
  IN_STOCK: number;
  SOLD: number;
  ACTIVE: number;
  BANNED: number;
  UNKNOWN: number;
  RESERVED: number;
};

export default async function AdminAiAccountsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  try {
    await requireAdmin();
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "UNAUTHORIZED") redirect("/login?next=/admin/ai-accounts");
      if (error.message === "FORBIDDEN") redirect("/");
      if (error.message === "TOTP_ENROLLMENT_REQUIRED") redirect("/admin/security");
    }
    throw error;
  }

  const [locale, params] = await Promise.all([getLocale(), searchParams]);
  const t = getDict(locale);
  const messages = t.admin.aiAccounts;
  const platform = typeof params.platform === "string" ? aiPlatformKey(params.platform.slice(0, 60)) : "";
  const reserved = params.stock === "RESERVED";
  const stock = aiAccountStockStatus.safeParse(params.stock);
  const status = aiAccountCheckStatus.safeParse(params.check);
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 180) : "";
  const where: Prisma.AiAccountWhereInput = {
    platformKey: platform || undefined,
    stockStatus: reserved ? "IN_STOCK" : stock.success ? stock.data : undefined,
    orderItemId: reserved ? { not: null } : stock.data === "IN_STOCK" ? null : undefined,
    checkStatus: status.success ? status.data : undefined,
    accountRef: query ? { contains: query } : undefined,
  };
  const [groups, reservedGroups, count, products] = await Promise.all([
    prisma.aiAccount.groupBy({
      by: ["platformKey", "platform", "stockStatus", "checkStatus"],
      where: { OR: [{ orderItemId: null }, { stockStatus: "SOLD" }] },
      _count: { _all: true },
      orderBy: [{ platformKey: "asc" }, { platform: "asc" }],
    }),
    prisma.aiAccount.groupBy({
      by: ["platformKey", "platform"],
      where: { stockStatus: "IN_STOCK", orderItemId: { not: null } },
      _count: { _all: true },
    }),
    prisma.aiAccount.count({ where }),
    prisma.product.findMany({ where: { usesAccountStock: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const platforms = new Map<string, PlatformSummary>();
  for (const group of groups) {
    const current = platforms.get(group.platformKey) ?? {
      platform: group.platform, IN_STOCK: 0, SOLD: 0, ACTIVE: 0, BANNED: 0, UNKNOWN: 0, RESERVED: 0,
    };
    const stockStatus = aiAccountStockStatus.parse(group.stockStatus);
    current[stockStatus] += group._count._all;
    if (stockStatus === "IN_STOCK") {
      current[aiAccountCheckStatus.parse(group.checkStatus)] += group._count._all;
    }
    platforms.set(group.platformKey, current);
  }
  for (const group of reservedGroups) {
    const current = platforms.get(group.platformKey) ?? {
      platform: group.platform, IN_STOCK: 0, SOLD: 0, ACTIVE: 0, BANNED: 0, UNKNOWN: 0, RESERVED: 0,
    };
    current.RESERVED += group._count._all;
    platforms.set(group.platformKey, current);
  }
  const totalPages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Math.min(parseListPage(params.page), totalPages);
  const accounts = await prisma.aiAccount.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    include: { product: { select: { name: true } }, orderItem: { select: { orderId: true } } },
  });
  const checkerEnabled = (process.env.AI_ACCOUNT_CHECK_TOKEN?.trim().length ?? 0) >= 32;

  function href(index: number) {
    const search = new URLSearchParams({ page: String(index) });
    if (platform) search.set("platform", platform);
    if (reserved) search.set("stock", "RESERVED");
    else if (stock.success) search.set("stock", stock.data);
    if (status.success) search.set("check", status.data);
    if (query) search.set("q", query);
    return "/admin/ai-accounts?" + search;
  }

  return (
    <div className="stack">
      <header className="row ai-account-heading">
        <h1 className="page-title">{messages.title}</h1>
        <div className="stack">
          <span className="muted">{checkerEnabled ? messages.integrationEnabled : messages.integrationDisabled}</span>
          <a className="text-link" href="/ai-account-check.openapi.json">{messages.integration}</a>
        </div>
      </header>
      {platforms.size > 0 && (
        <div className="ai-platform-summary">
          {[...platforms.entries()].map(([key, stats]) => (
            <section key={key} className="card ai-platform-card">
              <h2>{stats.platform}</h2>
              <dl>
                <div><dt>{messages.stockStatus.IN_STOCK}</dt><dd>{stats.IN_STOCK}</dd></div>
                <div><dt>{messages.ready}</dt><dd>{stats.ACTIVE}</dd></div>
                <div><dt>{messages.waiting}</dt><dd>{stats.UNKNOWN}</dd></div>
                <div><dt>{messages.blocked}</dt><dd>{stats.BANNED}</dd></div>
                <div><dt>{messages.reserveStatus}</dt><dd>{stats.RESERVED}</dd></div>
                <div><dt>{messages.stockStatus.SOLD}</dt><dd>{stats.SOLD}</dd></div>
              </dl>
            </section>
          ))}
        </div>
      )}
      <AdminAiAccountCreate platforms={[...platforms.values()].map((item) => item.platform)} products={products} />

      <form className="card filter-bar ai-account-filters" method="get">
        <div>
          <label className="label" htmlFor="ai-list-platform">{messages.platform}</label>
          <select className="input" id="ai-list-platform" name="platform" defaultValue={platform}>
            <option value="">{messages.allPlatforms}</option>
            {[...platforms.entries()].map(([key, item]) => <option key={key} value={key}>{item.platform}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ai-list-stock">{messages.stock}</label>
          <select className="input" id="ai-list-stock" name="stock" defaultValue={reserved ? "RESERVED" : stock.success ? stock.data : ""}>
            <option value="">{messages.allStock}</option>
            <option value="RESERVED">{messages.reserveStatus}</option>
            {Object.entries(messages.stockStatus).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ai-list-check">{messages.check}</label>
          <select className="input" id="ai-list-check" name="check" defaultValue={status.success ? status.data : ""}>
            <option value="">{messages.allChecks}</option>
            {Object.entries(messages.checkStatus).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ai-list-reference">{messages.filterRef}</label>
          <input id="ai-list-reference" className="input" name="q" defaultValue={query} maxLength={180} />
        </div>
        <button className="btn btn-primary" type="submit">{t.admin.searchAction}</button>
      </form>

      {!accounts.length && <p className="muted">{t.admin.empty}</p>}
      {accounts.map((account) => {
        const stockStatus = aiAccountStockStatus.parse(account.stockStatus);
        const checkStatus = aiAccountCheckStatus.parse(account.checkStatus);
        return (
          <article key={account.id} className="card ai-account-row" aria-label={account.accountRef}>
            <div className="ai-account-identity">
              <h2>{account.accountRef}</h2>
              <div className="row">
                <span className="muted">{account.platform}</span>
                <span className="badge badge-example">{stockStatus === "IN_STOCK" && account.orderItemId ? messages.reserveStatus : messages.stockStatus[stockStatus]}</span>
                <span className={"badge " + (checkStatus === "ACTIVE" ? "badge-paid" : checkStatus === "BANNED" ? "badge-failed" : "badge-example")}>
                  {messages.checkStatus[checkStatus]}
                </span>
              </div>
              {(account.product || account.orderItem) && (
                <div className="row">
                  {account.product && <span className="muted">{account.product.name}</span>}
                  {account.orderItem && <a className="text-link" href={"/admin/orders/" + account.orderItem.orderId}>{t.admin.orders}</a>}
                </div>
              )}
              <p className="muted">
                {account.checkedAt && account.checkSource
                  ? <>{messages.lastChecked} {formatShanghai(account.checkedAt, locale)} · {account.checkSource === "TOOL" ? messages.sourceTool : messages.sourceAdmin}</>
                  : messages.neverChecked}
              </p>
            </div>
            <AdminAiAccountActions
              account={{ id: account.id, stockStatus, checkStatus, productId: account.productId, allocated: Boolean(account.orderItemId) }}
              products={products}
            />
          </article>
        );
      })}
      <PaginationControls
        label={messages.title}
        page={page}
        previousHref={page > 1 ? href(page - 1) : undefined}
        nextHref={page < totalPages ? href(page + 1) : undefined}
        labels={t.storefront}
      />
    </div>
  );
}
