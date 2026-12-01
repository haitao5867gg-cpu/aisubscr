import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountFrame } from "@/components/AccountFrame";
import { EmptyState } from "@/components/EmptyState";
import { ShopSearchForm } from "@/components/ShopSearchForm";
import { StatusBadge } from "@/components/StatusBadge";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { prisma } from "@/lib/db";
import { formatRmb } from "@/lib/money";
import { expireDueOrders } from "@/lib/order-expiry";
import { formatDay, renewalDate } from "@/lib/renewal";
import { pageMeta } from "@/lib/seo";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.ordersTitle, description: t.seo.ordersDescription, path: "/orders", index: false });
}

function ordersHref(query: string, group: string, page = 1) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (group !== "all") params.set("status", group);
  if (page !== 1) params.set("page", String(page));
  const search = params.toString();
  return search ? "/orders?" + search : "/orders";
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; status?: string | string[]; page?: string | string[] }>;
}) {
  const [t, session, params] = await Promise.all([getLocale().then(getDict), getSession(), searchParams]);
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const groups = [
    { id: "all", label: t.storefront.orderAll },
    { id: "unpaid", label: t.storefront.orderUnpaid, statuses: ["PENDING", "PAYING", "FAILED"] },
    { id: "paid", label: t.storefront.orderPaid, statuses: ["PAID", "COMPLETED"] },
    { id: "refund", label: t.storefront.orderRefund, statuses: ["REFUNDING", "REFUNDED"] },
    { id: "closed", label: t.storefront.orderClosed, statuses: ["EXPIRED", "CANCELLED"] },
  ];
  const group = groups.find((item) => item.id === params.status) ?? groups[0];
  const page = typeof params.page === "string" && /^[1-9]\d{0,4}$/.test(params.page) ? Number(params.page) : 1;
  const filtered = Boolean(query) || group.id !== "all";
  if (!session.isLoggedIn || !session.userId) {
    redirect("/login?next=" + encodeURIComponent(ordersHref(query, group.id, page)));
  }
  await expireDueOrders();

  const results = await prisma.order.findMany({
    where: {
      userId: session.userId,
      ...(group.statuses && { status: { in: group.statuses } }),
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
            <a key={item.id} href={ordersHref(query, item.id)} aria-current={item.id === group.id ? "page" : undefined}>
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
          filters={group.id === "all" ? undefined : { status: group.id }}
        />
      </div>
      {!orders.length && (
        <EmptyState
          title={filtered || page > 1 ? t.storefront.noMatchingOrders : t.shop.noOrders}
          href={page > 1 ? ordersHref(query, group.id) : filtered ? "/orders" : "/products"}
          action={page > 1 ? t.storefront.firstPage : filtered ? t.storefront.clearFilters : t.storefront.browse}
        />
      )}
      {orders.length > 0 && (
        <div className="card account-list">
          {orders.map((order) => {
            const renews = renewalDate(order);
            return (
              <Link key={order.id} href={"/orders/" + order.id} className="ledger-row">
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
              </Link>
            );
          })}
        </div>
      )}
      {(page > 1 || hasNext) && (
        <nav className="order-pages" aria-label={t.storefront.orderPagination}>
          {page > 1 && <a className="btn btn-secondary" href={ordersHref(query, group.id, page - 1)}>{t.storefront.previousPage}</a>}
          <span className="muted" aria-current="page">{t.storefront.pageNumber.replace("{n}", String(page))}</span>
          {hasNext && <a className="btn btn-secondary" href={ordersHref(query, group.id, page + 1)}>{t.storefront.nextPage}</a>}
        </nav>
      )}
    </AccountFrame>
  );
}
