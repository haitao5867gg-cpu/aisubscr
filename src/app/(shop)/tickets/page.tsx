import type { Metadata } from "next";
import Link from "next/link";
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
import { formatDay } from "@/lib/renewal";
import { pageMeta } from "@/lib/seo";
import { getSession } from "@/lib/session";
import { TICKET_STATUSES } from "@/lib/tickets";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.ticketsTitle, description: t.seo.ticketsDescription, path: "/tickets", index: false });
}

export default async function TicketsPage({
  searchParams,
}: {
  searchParams: Promise<ListSearchParams>;
}) {
  const [t, session, params] = await Promise.all([getLocale().then(getDict), getSession(), searchParams]);
  const { query, status, page } = readListSearch(params, TICKET_STATUSES);
  if (!session.isLoggedIn || !session.userId) {
    redirect("/login?next=" + encodeURIComponent(listHref("/tickets", query, status, page)));
  }
  const filtered = Boolean(query || status);
  const result = await prisma.ticket.findMany({
    where: {
      userId: session.userId,
      ...(status && { status }),
      ...(query && {
        OR: [
          { subject: { contains: query } },
          { order: { is: { orderNo: { contains: query } } } },
        ],
      }),
    },
    select: {
      id: true,
      subject: true,
      status: true,
      category: true,
      updatedAt: true,
      order: { select: { orderNo: true } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE + 1,
  });
  const tickets = result.slice(0, PAGE_SIZE);
  const statuses = [
    { id: "", label: t.storefront.ticketAll },
    ...TICKET_STATUSES.map((item) => ({ id: item, label: t.ticket.status[item] })),
  ];
  const categories: Record<string, string> = t.ticket.categories;

  return (
    <AccountFrame current="tickets">
      <header className="store-page-intro account-welcome account-intro-action">
        <div>
          <h1 className="page-title">{t.ticket.title}</h1>
          <p className="page-desc">{t.storefront.ticketLead}</p>
        </div>
        <Link href="/tickets/new" className="btn btn-primary">{t.ticket.newTicket}</Link>
      </header>
      <div className="card catalog-tools order-tools">
        <nav className="catalog-types" aria-label={t.storefront.ticketFilter}>
          {statuses.map((item) => (
            <a key={item.id} href={listHref("/tickets", query, item.id)} aria-current={item.id === status ? "page" : undefined}>
              {item.label}
            </a>
          ))}
        </nav>
        <ShopSearchForm
          action="/tickets"
          label={t.storefront.ticketSearchLabel}
          placeholder={t.storefront.ticketSearchPlaceholder}
          submitLabel={t.storefront.searchAction}
          query={query}
          filters={status ? { status } : undefined}
        />
      </div>
      {!tickets.length && (
        <EmptyState
          title={filtered || page > 1 ? t.storefront.ticketNoMatches : t.shop.noTickets}
          href={page > 1 ? listHref("/tickets", query, status) : filtered ? "/tickets" : undefined}
          action={page > 1 ? t.storefront.firstPage : filtered ? t.storefront.clearFilters : undefined}
        />
      )}
      {tickets.length > 0 && (
        <div className="card account-list">
          {tickets.map((ticket) => (
            <a key={ticket.id} href={listHref("/tickets/" + ticket.id, query, status, page)} className="ledger-row">
              <strong>{ticket.subject}</strong>
              <span className="muted">
                {categories[ticket.category] || ticket.category}
                {ticket.order && " · " + t.shop.orderRef + " " + ticket.order.orderNo}
              </span>
              <time className="muted" dateTime={ticket.updatedAt.toISOString()}>{formatDay(ticket.updatedAt)}</time>
              <StatusBadge status={ticket.status} kind="ticket" />
            </a>
          ))}
        </div>
      )}
      <PaginationControls
        label={t.storefront.ticketPagination}
        labels={t.storefront}
        page={page}
        previousHref={page > 1 ? listHref("/tickets", query, status, page - 1) : undefined}
        nextHref={result.length > PAGE_SIZE ? listHref("/tickets", query, status, page + 1) : undefined}
      />
    </AccountFrame>
  );
}
