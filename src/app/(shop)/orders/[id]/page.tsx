import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { listHref, readListSearch, type ListSearchParams } from "@/lib/list-page";
import { orderFilters } from "@/lib/order-filters";
import { formatDay, renewalDate } from "@/lib/renewal";
import { StatusBadge } from "@/components/StatusBadge";
import { PayPanel } from "@/components/PayPanel";
import { RenewButton } from "@/components/RenewButton";
import { OrderTimeline } from "@/components/OrderTimeline";
import { OrderSummary } from "@/components/OrderSummary";
import { OrderDeliveryPanel } from "@/components/OrderDeliveryPanel";
import { EmailHandoffPanel } from "@/components/EmailHandoffPanel";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { OrderCountdown } from "@/components/OrderCountdown";
import { expireDueOrders } from "@/lib/order-expiry";
import { pageMeta } from "@/lib/seo";
import { paymentMethodsForOrder } from "@/lib/payments";
import { readEmailHandoff } from "@/lib/email-handoff";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.orderTitle, description: t.seo.orderDescription, path: `/orders/${id}`, index: false });
}

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<ListSearchParams & { paid?: string }>;
}) {
  const locale = await getLocale();
  const zh = getDict(locale);
  const { id } = await params;
  const sp = await searchParams;
  const { query, status, page } = readListSearch(sp, orderFilters);
  const orderPath = listHref("/orders/" + encodeURIComponent(id), query, status, page);
  const returnPath = listHref("/orders", query, status, page);
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) redirect("/login?next=" + encodeURIComponent(orderPath));
  await expireDueOrders();
  const order = await prisma.order.findFirst({
    where: { id, userId: session.userId },
    include: { items: true, delivery: true },
  });
  if (!order) notFound();
  const emailHandoff = await readEmailHandoff(order.id, session.userId);
  const methods = paymentMethodsForOrder(order);
  const canRenew = ["PAID", "COMPLETED"].includes(order.status) && order.items.some((item) => item.isSubscription && !item.usesAccountStock);
  const renews = renewalDate(order);
  const shareUrl = `/order/${order.publicToken}`;

  return (
    <div className="stack">
      <p className="store-breadcrumb"><a href={returnPath}>{zh.storefront.backToOrders}</a></p>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <p className="eyebrow">{zh.order.title}</p>
          <h1 className="page-title" style={{ margin: 0 }}>
            {order.orderNo}
          </h1>
        </div>
        <StatusBadge status={order.status} />
      </div>
      {sp.paid === "1" && (order.status === "PAID" || order.status === "COMPLETED") && (
        <div className="alert alert-info" role="status">{zh.payment.success}</div>
      )}
      {(order.status === "PENDING" || order.status === "PAYING") && order.expiresAt && (
        <OrderCountdown expiresAt={order.expiresAt.toISOString()} />
      )}

      <div className="detail-grid">
        <OrderSummary
          orderNo={order.orderNo}
          status={order.status}
          totalCents={order.totalCents}
          subtotalCents={order.subtotalCents}
          discountCents={order.discountCents}
          couponCode={order.couponCode}
          paymentMethod={order.paymentMethod}
          paymentProvider={order.paymentProvider}
          salesMode={order.salesMode}
          isRenewal={order.isRenewal}
          renewalDay={renews ? formatDay(renews) : null}
          items={order.items}
        />
        <div className="detail-main stack">
          {(order.status === "PENDING" || order.status === "PAYING") && (methods.length ? (
            <PayPanel
              key={order.status}
              orderId={order.id}
              methods={methods}
              xiaodouSandbox={order.paymentProvider === "XIAODOU"}
              awaitingConfirmation={order.status === "PAYING" && Boolean(order.paymentProvider && order.paymentProvider !== "MOCK")}
            />
          ) : <div className="alert alert-warn" role="status">{zh.payment.notReady}</div>)}
          {emailHandoff ? <EmailHandoffPanel orderId={order.id} initial={emailHandoff} /> : <OrderDeliveryPanel
            orderId={order.id}
            status={order.status}
            demo={order.paymentProvider === "MOCK" || order.paymentProvider === "XIAODOU"}
            delivery={order.delivery}
            t={zh}
            locale={locale}
          />}
          <OrderTimeline status={order.status} />
          {canRenew && <div className="row"><RenewButton orderId={order.id} /></div>}
          <details className="card order-share">
            <summary>{zh.order.shareHint}</summary>
            <Link href={shareUrl} className="text-link">{shareUrl}</Link>
          </details>
        </div>
      </div>
    </div>
  );
}
