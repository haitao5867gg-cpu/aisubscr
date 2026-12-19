import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminPage } from "@/lib/admin-page";
import { prisma } from "@/lib/db";
import { formatRmb } from "@/lib/money";
import { formatShanghai } from "@/lib/admin-stats";
import { AdminOrderActions } from "@/components/AdminOrderActions";
import { AdminDeliveryForm } from "@/components/AdminDeliveryForm";
import { isStaging } from "@/lib/site";
import { OrderReview } from "@/components/admin/OrderReview";
import { StatusBadge } from "@/components/StatusBadge";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";

export const dynamic = "force-dynamic";

function pretty(json: string | null) {
  if (!json) return null;
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

export default async function AdminOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const locale = await getLocale();
  const zh = getDict(locale);
  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    include: { user: { select: { id: true, email: true, name: true } }, items: { include: { aiAccounts: { select: { id: true, platform: true, accountRef: true, checkStatus: true, subscriptionEndsOn: true } } } }, delivery: true },
  });
  if (!order) notFound();
  const confirmedAt = order.delivery?.confirmedAt;
  const confirmationTime = order.paidAt && confirmedAt
    ? new Intl.NumberFormat(locale === "zh" ? "zh-CN" : "en-US", { style: "unit", unit: "minute", maximumFractionDigits: 1 })
      .format(Math.max(0, (confirmedAt.getTime() - order.paidAt.getTime()) / 60_000))
    : null;
  const logs = await prisma.auditLog.findMany({
    where: { targetType: "order", targetId: order.id },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  const dates = order.items.flatMap(item=>item.aiAccounts.flatMap(a=>a.subscriptionEndsOn?[a.subscriptionEndsOn]:[]));
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div>
          <p className="eyebrow">{zh.admin.orders}</p>
          <h1 className="page-title" style={{ margin: 0 }}>{order.orderNo}</h1>
        </div>
        <StatusBadge status={order.status} />
      </div>
      <div className="card stack" style={{ padding: "1.1rem" }}>
        <div>
          <Link href={`/admin/users/${order.user.id}`}>{order.user.email}</Link>
          {order.user.name ? <span className="muted"> · {order.user.name}</span> : null}
        </div>
        <div>
          {order.discountCents > 0 && (
            <div className="muted">
              {zh.order.subtotal} {formatRmb(order.subtotalCents)} · {zh.order.discount}
              {order.couponCode ? ` ${order.couponCode}` : ""} -{formatRmb(order.discountCents)}
            </div>
          )}
          <div>
            {zh.shop.payable} {formatRmb(order.totalCents)}
          </div>
        </div>
        <div className="muted">{formatShanghai(order.createdAt, locale)}</div>
        <div className="muted">
          {zh.admin.shareLink}{zh.common.colon}/order/{order.publicToken}
        </div>
        <ul className="plain-list">
          {order.items.map((item) => (
            <li key={item.id}>
              {item.productName} × {item.quantity} · {formatRmb(item.unitPriceCents)}
              {item.aiAccounts.length > 0 && (
                <ul className="plain-list muted">
                  {item.aiAccounts.map((account) => (
                    <li key={account.id}>{account.platform} · {account.accountRef} · {
                      account.checkStatus === "ACTIVE" ? zh.admin.aiAccounts.checkStatus.ACTIVE :
                      account.checkStatus === "BANNED" ? zh.admin.aiAccounts.checkStatus.BANNED : zh.admin.aiAccounts.checkStatus.UNKNOWN
                    }</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        {order.delivery?.publishedAt && <div>{zh.delivery.deliveredAt} · {formatShanghai(order.delivery.publishedAt, locale)}</div>}
        {confirmedAt && <div>{zh.delivery.confirmedAt} · {formatShanghai(confirmedAt, locale)}</div>}
        {confirmationTime && <div>{zh.delivery.confirmationTime} · {confirmationTime}</div>}
        <AdminOrderActions orderId={order.id} status={order.status} tracksDelivery={Boolean(order.delivery)} live={order.salesMode === "LIVE"} />
      </div>
      {isStaging() && <OrderReview orderId={order.id} ownerId={order.userId} through={order.delivery?.subscriptionEndsAt??null}/>}
      {order.status === "PAID" && (
        <AdminDeliveryForm
          key={order.delivery?.version ?? 0}
          orderId={order.id}
          platformEndsOn={isStaging()?dates.sort()[0]:undefined}
          version={order.delivery?.version ?? 0}
          published={Boolean(order.delivery?.publishedAt)}
          requiresExpiry={order.items.some((item) => item.isSubscription || item.accessDays !== null)}
          estimatedAt={order.delivery?.estimatedAt?.toISOString() ?? null}
          subscriptionEndsAt={order.delivery?.subscriptionEndsAt?.toISOString() ?? null}
          planName={order.delivery?.planName ?? order.items[0]?.productName ?? ""}
          instructions={order.delivery?.instructions ?? ""}
        />
      )}
      {logs.length > 0 && (
        <section className="stack">
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{zh.admin.audit}</h2>
          {logs.map((log) => (
            <article key={log.id} className="card" style={{ padding: "0.9rem 1rem" }}>
              <strong>{log.action}</strong>
              <div className="muted">
                {log.actorEmail} · {formatShanghai(log.createdAt, locale)}
              </div>
              {log.note && <p style={{ margin: "0.4rem 0 0" }}>{log.note}</p>}
              {pretty(log.beforeJson) && <pre className="audit-json">{pretty(log.beforeJson)}</pre>}
              {pretty(log.afterJson) && <pre className="audit-json">{pretty(log.afterJson)}</pre>}
            </article>
          ))}
        </section>
      )}
      <Link href="/admin/orders" className="btn btn-secondary">{zh.common.back}</Link>
    </div>
  );
}
