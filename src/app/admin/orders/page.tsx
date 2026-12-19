import { listing, StatusFilters, ResultList } from "@/components/admin/Lists";
import { isStaging } from "@/lib/site";
import { requireAdminPage } from "@/lib/admin-page";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { formatRmb } from "@/lib/money";
import { adminOrderWhere, orderFilterQuery, readOrderFilters } from "@/lib/admin-orders";
import { formatShanghai } from "@/lib/admin-stats";
import { ORDER_STATUSES } from "@/lib/payments/states";
import { StatusBadge } from "@/components/StatusBadge";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminPage();
  const locale = await getLocale();
  const zh = getDict(locale);
  const params = await searchParams;
  const filters = readOrderFilters(params);
  const staging = isStaging();
  const groups = staging
    ? await prisma.order.groupBy({
        by: ["status"],
        where: adminOrderWhere({ ...filters, status: undefined }),
        _count: { _all: true },
      })
    : [];
  const count = (key?: string) =>
    groups.reduce((n, g) => n + (!key || key === g.status ? g._count._all : 0), 0);
  const list = listing("/admin/orders", params, count(filters.status));
  const orders = await prisma.order.findMany({
    where: adminOrderWhere(filters),
    include: { user: { select: { email: true } }, items: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(staging ? list.query : { take: 200, skip: 0 }),
  });
  const query = orderFilterQuery(filters);

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1 className="page-title" style={{ margin: 0 }}>
          {zh.admin.orders}
        </h1>
        <a className="btn btn-secondary" href={`/api/admin/orders/export${query}`}>
          {zh.admin.exportCsv}
        </a>
      </div>
      {staging && (
        <StatusFilters
          list={list}
          value={filters.status}
          entries={[
            ["", zh.admin.allStatuses, count()],
            ["PENDING", zh.order.status.PENDING, count("PENDING")],
            ["PAID", zh.order.status.PAID, count("PAID")],
            ["COMPLETED", zh.order.status.COMPLETED, count("COMPLETED")],
            ["REFUNDING", zh.order.status.REFUNDING, count("REFUNDING")],
            ["REFUNDED", zh.order.status.REFUNDED, count("REFUNDED")],
          ]}
        />
      )}
      <form key={JSON.stringify(params)} className="card filter-bar ops-record-filters" method="get">
        <div>
          <label className="label" htmlFor="order-q">
            {zh.admin.searchPlaceholder}
          </label>
          <input id="order-q" className="input" name="q" defaultValue={filters.q ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor="order-email">
            {zh.admin.filterEmail}
          </label>
          <input
            id="order-email"
            className="input"
            name="email"
            type="email"
            defaultValue={filters.email ?? ""}
          />
        </div>
        <div>
          <label className="label" htmlFor="order-status">
            {zh.admin.filterStatus}
          </label>
          <select id="order-status" className="select" name="status" defaultValue={filters.status ?? ""}>
            <option value="">{zh.admin.allStatuses}</option>
            {ORDER_STATUSES.map((status) => (
              <option key={status} value={status}>
                {zh.order.status[status]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="order-from">
            {zh.admin.filterFrom}
          </label>
          <input
            id="order-from"
            className="input"
            name="from"
            type="date"
            defaultValue={filters.from ?? ""}
          />
        </div>
        <div>
          <label className="label" htmlFor="order-to">
            {zh.admin.filterTo}
          </label>
          <input id="order-to" className="input" name="to" type="date" defaultValue={filters.to ?? ""} />
        </div>
        <div className="ops-bar">
          <button className="btn btn-primary" type="submit">
            {zh.admin.apply}
          </button>
          {staging && (
            <Link href="/admin/orders" className="text-link">
              {locale === "zh" ? "重置" : "Reset"}
            </Link>
          )}
        </div>
      </form>
      <ResultList list={staging ? list : null} locale={locale} empty={zh.admin.empty}>
        {orders.map((order) => (
          <Link key={order.id} href={`/admin/orders/${order.id}`} className="ledger-row">
            <strong>{order.orderNo}</strong>
            <span className="muted">
              {order.user.email} · {order.items.map((item) => item.productName).join(zh.common.listSep)} ·{" "}
              {formatShanghai(order.createdAt, locale)}
            </span>
            <span>{formatRmb(order.totalCents)}</span>
            <StatusBadge status={order.status} />
          </Link>
        ))}
      </ResultList>
    </div>
  );
}
