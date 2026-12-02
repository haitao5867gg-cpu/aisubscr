import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountFrame } from "@/components/AccountFrame";
import { EmptyState } from "@/components/EmptyState";
import { PaginationControls } from "@/components/PaginationControls";
import { ShopSearchForm } from "@/components/ShopSearchForm";
import { StatusBadge } from "@/components/StatusBadge";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { prisma } from "@/lib/db";
import { listHref, readListSearch, type ListSearchParams } from "@/lib/list-page";
import { formatRmb } from "@/lib/money";
import { expireDueOrders } from "@/lib/order-expiry";
import { orderFilters, orderFilterStatuses } from "@/lib/order-filters";
import { formatDay, renewalDate } from "@/lib/renewal";
import { pageMeta } from "@/lib/seo";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.ordersTitle, description: t.seo.ordersDescription, path: "/orders", index: false });
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<ListSearchParams>;
}) {
  const [t, session, params] = await Promise.all([getLocale().then(getDict), getSession(), searchParams]);
  const { query, status, page } = readListSearch(params, orderFilters);
  const labels: Record<(typeof orderFilters)[number], string> = {
    unpaid: t.storefront.orderUnpaid,
    paid: t.storefront.orderPaid,
    refund: t.storefront.orderRefund,
    closed: t.storefront.orderClosed,
  };
  const groups = [
    { id: "", label: t.storefront.orderAll },
    ...orderFilters.map((id) => ({ id, label: labels[id] })),
  ];
  const filtered = Boolean(query || status);
  if (!session.isLoggedIn || !session.userId) {
    redirect("/login?next=" + encodeURIComponent(listHref("/orders", query, status, page)));
  }
  await expireDueOrders();

  const results = await prisma.order.findMany({
    where: {
      userId: session.userId,
      ...(status && { status: { in: orderFilterStatuses[status] } }),
      ...(query && {
        OR: [
          { orderNo: { contains: query } },
          { items: { some: { productName: { contains: query } } } },
        ],
      }),
    },
    include: { items: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE + 1,
  });
  const orders = results.slice(0, PAGE_SIZE);
  const hasNext = results.length > PAGE_SIZE;

  return (
    <AccountFrame current="orders">
      <header className="store-page-intro account-welcome">
        <h1 className="page-title">{t.order.history}</h1>
        <p className="page-desc">{t.storefront.ordersLead}</p>
      </header>
      <div className="card catalog-tools order-tools">
        <nav className="catalog-types" aria-label={t.storefront.orderFilter}>
          {groups.map((item) => (
            <a key={item.id} href={listHref("/orders", query, item.id)} aria-current={item.id === status ? "page" : undefined}>
              {item.label}
            </a>
          ))}
        </nav>
        <ShopSearchForm
          action="/orders"
          label={t.storefront.orderSearchLabel}
          placeholder={t.storefront.orderSearchPlaceholder}
          submitLabel={t.storefront.searchAction}
          query={query}
          filters={status ? { status } : undefined}
        />
      </div>
      {!orders.length && (
        <EmptyState
          title={filtered || page > 1 ? t.storefront.noMatchingOrders : t.shop.noOrders}
          href={page > 1 ? listHref("/orders", query, status) : filtered ? "/orders" : "/products"}
          action={page > 1 ? t.storefront.firstPage : filtered ? t.storefront.clearFilters : t.storefront.browse}
        />
      )}
      {orders.length > 0 && (
        <div className="card account-list">
          {orders.map((order) => {
            const renews = renewalDate(order);
            return (
              <a key={order.id} href={listHref("/orders/" + order.id, query, status, page)} className="ledger-row">
                <span className="order-identity">
                  <strong>{order.orderNo}</strong>
                  <time className="muted" dateTime={order.createdAt.toISOString()}>{formatDay(order.createdAt)}</time>
                </span>
                <span className="muted">
                  {order.items.map((item) => item.productName).join(t.common.listSep)}
                  {order.isRenewal && " · " + t.shop.renewalTag}
                  {order.discountCents > 0 && order.couponCode && " · " + order.couponCode}
                  {renews && " · " + t.shop.nextRenewal + " " + formatDay(renews)}
                </span>
                <span>{formatRmb(order.totalCents)}</span>
                <StatusBadge status={order.status} />
              </a>
            );
          })}
        </div>
      )}
      <PaginationControls
        label={t.storefront.orderPagination}
        labels={t.storefront}
        page={page}
        previousHref={page > 1 ? listHref("/orders", query, status, page - 1) : undefined}
        nextHref={hasNext ? listHref("/orders", query, status, page + 1) : undefined}
      />
    </AccountFrame>
  );
}
