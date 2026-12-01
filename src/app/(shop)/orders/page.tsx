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

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.ordersTitle, description: t.seo.ordersDescription, path: "/orders", index: false });
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const [t, session, params] = await Promise.all([getLocale().then(getDict), getSession(), searchParams]);
  if (!session.isLoggedIn || !session.userId) redirect("/login?next=/orders");
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  await expireDueOrders();

  const orders = await prisma.order.findMany({
    where: {
      userId: session.userId,
      ...(query && {
        OR: [
          { orderNo: { contains: query } },
          { items: { some: { productName: { contains: query } } } },
        ],
      }),
    },
    include: { items: true },
    orderBy: { createdAt: "desc" },
  });

  return (
    <AccountFrame current="orders">
      <header className="store-page-intro account-welcome">
        <h1 className="page-title">{t.order.history}</h1>
        <p className="page-desc">{t.storefront.ordersLead}</p>
      </header>
      <div className="order-search">
        <ShopSearchForm action="/orders" label={t.storefront.orderSearchLabel} placeholder={t.storefront.orderSearchPlaceholder} submitLabel={t.storefront.searchAction} query={query} />
      </div>
      {!orders.length && (
        <EmptyState
          title={query ? t.storefront.noMatchingOrders : t.shop.noOrders}
          href={query ? "/orders" : "/products"}
          action={query ? t.storefront.clearFilters : t.storefront.browse}
        />
      )}
      {orders.length > 0 && (
        <div className="card account-list">
          {orders.map((order) => {
            const renews = renewalDate(order);
            return (
              <Link key={order.id} href={"/orders/" + order.id} className="ledger-row">
                <strong>{order.orderNo}</strong>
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
    </AccountFrame>
  );
}
