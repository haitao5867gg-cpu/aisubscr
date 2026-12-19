import { listing, StatusFilters, ResultList } from "@/components/admin/Lists";
import { isStaging } from "@/lib/site";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/admin-page";
import { formatShanghai } from "@/lib/admin-stats";
import { listHref } from "@/lib/list-page";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminPage();
  const locale = await getLocale();
  const zh = getDict(locale);
  const params = await searchParams;
  const query = params.q;
  const q = typeof query === "string" ? query.trim() : "";
  const staging = isStaging();
  const state =
    staging && ["ADMIN", "USER", "DISABLED"].includes(String(params.state)) ? String(params.state) : "";
  const base = q ? { OR: [{ email: { contains: q.toLowerCase() } }, { name: { contains: q } }] } : {};
  const groups = staging
    ? await prisma.user.groupBy({ by: ["role", "disabled"], where: base, _count: { _all: true } })
    : [];
  const count = (key: string) =>
    groups.reduce(
      (n, g) => n + (!key || (key === "DISABLED" ? g.disabled : g.role === key) ? g._count._all : 0),
      0,
    );
  const list = listing("/admin/users", { q, state, page: params.page }, count(state));
  const users = await prisma.user.findMany({
    where: { ...base, ...(state === "DISABLED" ? { disabled: true } : state ? { role: state } : {}) },
    select: { id: true, email: true, name: true, role: true, disabled: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(staging ? list.query : { take: 100, skip: 0 }),
  });

  return (
    <div className="stack">
      <h1 className="page-title">{zh.admin.users}</h1>
      {staging && (
        <StatusFilters
          list={list}
          field="state"
          value={state}
          entries={[
            ["", locale === "zh" ? "全部用户" : "All users", count("")],
            ["USER", zh.admin.userRoles.USER, count("USER")],
            ["ADMIN", zh.admin.userRoles.ADMIN, count("ADMIN")],
            ["DISABLED", zh.admin.disabled, count("DISABLED")],
          ]}
        />
      )}
      <form key={JSON.stringify(params)} className="card filter-bar ops-record-filters" method="get">
        {state && <input type="hidden" name="state" value={state} />}
        <div>
          <label className="label" htmlFor="user-q">
            {zh.admin.userSearch}
          </label>
          <input id="user-q" className="input" name="q" defaultValue={q} />
        </div>
        <div className="ops-bar">
          <button className="btn btn-primary" type="submit">
            {zh.admin.searchAction}
          </button>
          {staging && (
            <Link href="/admin/users" className="text-link">
              {locale === "zh" ? "重置" : "Reset"}
            </Link>
          )}
        </div>
      </form>
      <ResultList list={staging ? list : null} locale={locale} empty={zh.admin.empty}>
        {users.map((user) => (
          <Link
            key={user.id}
            href={
              staging
                ? list.link({ page: list.page > 1 ? String(list.page) : "" }, "/admin/users/" + user.id)
                : listHref(`/admin/users/${user.id}`, q, "")
            }
            className="ledger-row"
          >
            <strong>{user.email}</strong>
            <span className="muted">
              {user.name || "—"} ·{" "}
              {user.role === "ADMIN" ? zh.admin.userRoles.ADMIN : zh.admin.userRoles.USER} ·{" "}
              {formatShanghai(user.createdAt, locale)}
            </span>
            <span />
            <span className={user.disabled ? "badge badge-example" : "badge badge-paid"}>
              {user.disabled ? zh.admin.disabled : zh.admin.enabled}
            </span>
          </Link>
        ))}
      </ResultList>
    </div>
  );
}
