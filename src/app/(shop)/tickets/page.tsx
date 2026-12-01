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
import { parseListPage } from "@/lib/list-page";
import { formatDay } from "@/lib/renewal";
import { pageMeta } from "@/lib/seo";
import { getSession } from "@/lib/session";
import { TICKET_STATUSES, isTicketStatus } from "@/lib/tickets";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

export async function generateMetadata(): Promise<Metadata> {
  const t = getDict(await getLocale());
  return pageMeta({ title: t.seo.ticketsTitle, description: t.seo.ticketsDescription, path: "/tickets", index: false });
}

function ticketsHref(query: string, status: string, page = 1) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (status) params.set("status", status);
  if (page !== 1) params.set("page", String(page));
  const search = params.toString();
  return search ? "/tickets?" + search : "/tickets";
}

export default async function TicketsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; status?: string | string[]; page?: string | string[] }>;
}) {
  const [t, session, params] = await Promise.all([getLocale().then(getDict), getSession(), searchParams]);
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const status = typeof params.status === "string" && isTicketStatus(params.status) ? params.status : "";
  const page = parseListPage(params.page);
  if (!session.isLoggedIn || !session.userId) {
    redirect("/login?next=" + encodeURIComponent(ticketsHref(query, status, page)));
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
            <a key={item.id} href={ticketsHref(query, item.id)} aria-current={item.id === status ? "page" : undefined}>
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
          href={page > 1 ? ticketsHref(query, status) : filtered ? "/tickets" : undefined}
          action={page > 1 ? t.storefront.firstPage : filtered ? t.storefront.clearFilters : undefined}
        />
      )}
      {tickets.length > 0 && (
        <div className="card account-list">
          {tickets.map((ticket) => (
            <Link key={ticket.id} href={"/tickets/" + ticket.id} className="ledger-row">
              <strong>{ticket.subject}</strong>
              <span className="muted">
                {categories[ticket.category] || ticket.category}
                {ticket.order && " · " + t.shop.orderRef + " " + ticket.order.orderNo}
              </span>
              <time className="muted" dateTime={ticket.updatedAt.toISOString()}>{formatDay(ticket.updatedAt)}</time>
              <StatusBadge status={ticket.status} kind="ticket" />
            </Link>
          ))}
        </div>
      )}
      <PaginationControls
        label={t.storefront.ticketPagination}
        labels={t.storefront}
        page={page}
        previousHref={page > 1 ? ticketsHref(query, status, page - 1) : undefined}
        nextHref={result.length > PAGE_SIZE ? ticketsHref(query, status, page + 1) : undefined}
      />
    </AccountFrame>
  );
}
