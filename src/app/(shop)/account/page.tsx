import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/db";
import { formatRmb } from "@/lib/money";
import { formatDay, renewalDate } from "@/lib/renewal";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { AccountFrame } from "@/components/AccountFrame";
import { StatusBadge } from "@/components/StatusBadge";
import { EmptyState } from "@/components/EmptyState";
import { pageMeta } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.accountTitle, description: t.seo.accountDescription, path: "/account", index: false });
}

export default async function AccountPage() {
  const zh = getDict(await getLocale());
  const session = await getSession();
  if (!session.isLoggedIn || !session.userId) redirect("/login?next=/account");

  const userId = session.userId;
  const [active, renewalOrders, tickets] = await Promise.all([
    prisma.order.findMany({
      where: { userId, status: { in: ["PENDING", "PAYING", "PAID"] } },
      select: {
        id: true,
        orderNo: true,
        status: true,
        totalCents: true,
        items: { select: { productName: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5,
    }),
    prisma.order.findMany({
      where: {
        userId,
        status: { in: ["PAID", "COMPLETED"] },
        items: { some: { isSubscription: true } },
      },
      select: {
        id: true,
        orderNo: true,
        status: true,
        paidAt: true,
        createdAt: true,
        items: { where: { isSubscription: true }, select: { productName: true, isSubscription: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 5,
    }),
    prisma.ticket.findMany({
      where: { userId },
      select: { id: true, subject: true, status: true, category: true, order: { select: { orderNo: true } } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 5,
    }),
  ]);
  const renewals = renewalOrders.flatMap((order) => {
    const date = renewalDate(order);
    return date ? [{ order, date }] : [];
  });

  const hasRecentActivity = active.length > 0 || renewals.length > 0 || tickets.length > 0;

  return (
    <AccountFrame current="home">
      <header className="store-page-intro account-welcome">
        <h1 className="page-title">{zh.nav.account}</h1>
        <p className="page-desc">
          {session.name && session.name !== session.email ? session.name + " · " : ""}
          {session.email}
        </p>
      </header>

      {hasRecentActivity ? (
        <>
          <section className="stack">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0, fontSize: "1.15rem" }}>{zh.storefront.recentActiveOrders}</h2>
              <Link href="/orders" className="text-link">
                {zh.storefront.orderAll}
              </Link>
            </div>
            {!active.length && <EmptyState title={zh.shop.noActive} href="/products" action={zh.storefront.browse} />}
            {active.length > 0 && (
              <div className="card account-list">
                {active.map((order) => (
                  <Link key={order.id} href={`/orders/${order.id}`} className="ledger-row">
                    <strong>{order.orderNo}</strong>
                    <span className="muted">{order.items.map((item) => item.productName).join(zh.common.listSep)}</span>
                    <span>{formatRmb(order.totalCents)}</span>
                    <StatusBadge status={order.status} />
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="stack">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0, fontSize: "1.15rem" }}>{zh.storefront.recentRenewals}</h2>
              {renewals.length > 0 && <Link href="/orders?status=paid" className="text-link">{zh.storefront.orderPaid}</Link>}
            </div>
            <p className="muted" style={{ margin: 0 }}>
              {zh.shop.renewalNote}
            </p>
            {!renewals.length && <EmptyState title={zh.shop.noRenewal} />}
            {renewals.length > 0 && (
              <div className="card account-list">
                {renewals.map(({ order, date }) => (
                  <Link key={order.id} href={`/orders/${order.id}`} className="ledger-row">
                    <strong>{order.items.map((item) => item.productName).join(zh.common.listSep)}</strong>
                    <span className="muted">{order.orderNo}</span>
                    <span className="muted">{zh.shop.nextRenewal}</span>
                    <strong>{formatDay(date)}</strong>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="stack">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0, fontSize: "1.15rem" }}>{zh.shop.myTickets}</h2>
              <Link href="/tickets" className="muted">
                {zh.shop.viewAll}
              </Link>
            </div>
            {!tickets.length && <EmptyState title={zh.shop.noTickets} href="/tickets/new" action={zh.ticket.newTicket} />}
            {tickets.length > 0 && (
              <div className="card account-list">
                {tickets.map((ticket) => (
                  <Link key={ticket.id} href={`/tickets/${ticket.id}`} className="ledger-row">
                    <strong>{ticket.subject}</strong>
                    <span className="muted">
                      {ticket.order ? `${zh.shop.orderRef} ${ticket.order.orderNo}` : zh.ticket.categories[ticket.category as keyof typeof zh.ticket.categories]}
                    </span>
                    <span />
                    <StatusBadge status={ticket.status} kind="ticket" />
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      ) : (
        <section className="card account-start">
          <h2>{zh.storefront.emptyAccountTitle}</h2>
          <p className="muted">{zh.storefront.emptyAccountLead}</p>
          <div className="row">
            <Link className="btn btn-primary" href="/products">{zh.storefront.browse}</Link>
            <Link className="btn btn-secondary" href="/orders">{zh.storefront.orderAll}</Link>
          </div>
        </section>
      )}
    </AccountFrame>
  );
}
