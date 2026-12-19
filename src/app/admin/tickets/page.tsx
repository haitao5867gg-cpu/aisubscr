import Link from "next/link";
import { listing, StatusFilters, ResultList } from "@/components/admin/Lists";
import { isStaging } from "@/lib/site";
import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/admin-page";
import { adminTicketWhere, readTicketFilters } from "@/lib/admin-tickets";
import { StatusBadge } from "@/components/StatusBadge";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { TICKET_CATEGORIES, TICKET_STATUSES } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export default async function AdminTicketsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdminPage();
  const locale = await getLocale();
  const zh = getDict(locale);
  const params = await searchParams;
  const filters = readTicketFilters(params, session.userId);
  const staging = isStaging();
  const groups = staging
    ? await prisma.ticket.groupBy({
        by: ["status"],
        where: adminTicketWhere({ ...filters, status: undefined }),
        _count: { _all: true },
      })
    : [];
  const count = (key?: string) =>
    groups.reduce((n, g) => n + (!key || key === g.status ? g._count._all : 0), 0);
  const list = listing("/admin/tickets", params, count(filters.status));
  const tickets = await prisma.ticket.findMany({
    where: adminTicketWhere(filters),
    include: {
      user: { select: { email: true } },
      assignee: { select: { email: true, name: true } },
      order: { select: { orderNo: true } },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    ...(staging ? list.query : { take: 200, skip: 0 }),
  });
  const assigneeValue = filters.assignee === session.userId ? "me" : (filters.assignee ?? "");

  return (
    <div className="stack">
      <h1 className="page-title">{zh.admin.tickets}</h1>
      {staging && (
        <StatusFilters
          list={list}
          value={filters.status}
          entries={[
            ["", zh.admin.allStatuses, count()],
            ["OPEN", zh.ticket.status.OPEN, count("OPEN")],
            ["WAITING_CUSTOMER", zh.ticket.status.WAITING_CUSTOMER, count("WAITING_CUSTOMER")],
            ["RESOLVED", zh.ticket.status.RESOLVED, count("RESOLVED")],
            ["CLOSED", zh.ticket.status.CLOSED, count("CLOSED")],
          ]}
        />
      )}
      <form key={JSON.stringify(params)} className="card filter-bar ops-record-filters" method="get">
        <div>
          <label className="label" htmlFor="ticket-q">
            {zh.admin.ticketQuery}
          </label>
          <input id="ticket-q" className="input" name="q" defaultValue={filters.q ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor="ticket-filter-status">
            {zh.admin.filterStatus}
          </label>
          <select
            id="ticket-filter-status"
            className="select"
            name="status"
            defaultValue={filters.status ?? ""}
          >
            <option value="">{zh.admin.allStatuses}</option>
            {TICKET_STATUSES.map((status) => (
              <option key={status} value={status}>
                {zh.ticket.status[status]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ticket-filter-category">
            {zh.ticket.category}
          </label>
          <select
            id="ticket-filter-category"
            className="select"
            name="category"
            defaultValue={filters.category ?? ""}
          >
            <option value="">{zh.admin.allCategories}</option>
            {TICKET_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {zh.ticket.categories[category]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ticket-filter-assignee">
            {zh.ticket.assignee}
          </label>
          <select id="ticket-filter-assignee" className="select" name="assignee" defaultValue={assigneeValue}>
            <option value="">{zh.admin.allAssignees}</option>
            <option value="me">{zh.ticket.mine}</option>
            <option value="none">{zh.ticket.unassigned}</option>
          </select>
        </div>
        <div className="ops-bar">
          <button className="btn btn-primary" type="submit">
            {zh.admin.apply}
          </button>
          {staging && (
            <Link href="/admin/tickets" className="text-link">
              {locale === "zh" ? "重置" : "Reset"}
            </Link>
          )}
        </div>
      </form>
      <ResultList list={staging ? list : null} locale={locale} empty={zh.admin.empty}>
        {tickets.map((ticket) => (
          <Link key={ticket.id} href={`/admin/tickets/${ticket.id}`} className="ledger-row">
            <strong>{ticket.subject}</strong>
            <span className="muted">
              {ticket.user.email}
              {ticket.order ? ` · ${ticket.order.orderNo}` : ""}
              {" · "}
              {ticket.assignee ? ticket.assignee.name || ticket.assignee.email : zh.ticket.unassigned}
            </span>
            <span className="muted">
              {zh.ticket.categories[ticket.category as keyof typeof zh.ticket.categories] || ticket.category}
            </span>
            <StatusBadge status={ticket.status} kind="ticket" />
          </Link>
        ))}
      </ResultList>
    </div>
  );
}
