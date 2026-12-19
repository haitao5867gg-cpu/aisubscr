import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/admin-page";
import { formatRmb } from "@/lib/money";
import { formatShanghai } from "@/lib/admin-stats";
import { parseListPage } from "@/lib/list-page";
import { isStaging } from "@/lib/site";
import { aiLink, mailboxLink } from "@/lib/operations/impact";
import { AdminUserActions } from "@/components/AdminUserActions";
import { StatusBadge } from "@/components/StatusBadge";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function AdminUserDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdminPage();
  const [locale, { id }, { q, state, page }] = await Promise.all([getLocale(), params, searchParams]);
  const back = new URLSearchParams();
  if (typeof q === "string" && q.trim()) back.set("q", q.trim());
  if (isStaging() && typeof state === "string" && ["ADMIN", "USER", "DISABLED"].includes(state))
    back.set("state", state);
  if (isStaging() && parseListPage(page) > 1) back.set("page", String(parseListPage(page)));
  const zh = getDict(locale);
  const user = await prisma.user.findUnique({
    where: { id },
    include: {
      ownedMailbox: {
        select: {
          id: true,
          email: true,
          deliveredAt: true,
          accounts: { select: { id: true, platform: true } },
        },
      },
      orders: {
        include: { items: true },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!user) notFound();
  const canChangeRole = session.userId !== user.id;

  return (
    <div className="stack">
      <AdminUserActions
        key={user.id}
        userId={user.id}
        role={user.role}
        disabled={user.disabled}
        canChangeRole={canChangeRole}
        profile={{ email: user.email, name: user.name, createdAt: formatShanghai(user.createdAt, locale) }}
      />
      {isStaging() && user.ownedMailbox && (
        <section className="ops-box ops-padded stack">
          <div className="ops-spread">
            <h2 className="ops-subtitle">关联邮箱与服务</h2>
            <span className="muted">{user.ownedMailbox.deliveredAt ? "已模拟交付" : "尚未模拟交付"}</span>
          </div>
          <div className="ops-bar">
            <Link className="text-link" href={mailboxLink(user.ownedMailbox.id)}>
              {user.ownedMailbox.email}
            </Link>
            {user.ownedMailbox.accounts.map((a) => (
              <Link key={a.id} className="btn btn-secondary" href={aiLink(a.id)}>
                {a.platform} ›
              </Link>
            ))}
          </div>
        </section>
      )}
      <section className="stack">
        <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{zh.admin.ordersOfUser}</h2>
        {!user.orders.length && <p className="muted">{zh.admin.empty}</p>}
        {user.orders.length > 0 && (
          <div className="card">
            {user.orders.map((order) => (
              <Link key={order.id} href={`/admin/orders/${order.id}`} className="ledger-row">
                <strong>{order.orderNo}</strong>
                <span className="muted">
                  {order.items.map((item) => item.productName).join(zh.common.listSep)}
                </span>
                <span>{formatRmb(order.totalCents)}</span>
                <StatusBadge status={order.status} />
              </Link>
            ))}
          </div>
        )}
      </section>
      <Link href={"/admin/users" + (back.size ? "?" + back : "")} className="btn btn-secondary">
        {zh.common.back}
      </Link>
    </div>
  );
}
