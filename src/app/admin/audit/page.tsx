import Link from "next/link";
import { requireAdminPage } from "@/lib/admin-page";
import { prisma } from "@/lib/db";
import { formatShanghai } from "@/lib/admin-stats";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { isStaging } from "@/lib/site";
import { listing, ResultList } from "@/components/admin/Lists";
import { resourceActions, resourceNames, resourceUrl, type ResourceKind } from "@/lib/operations/shared";
import { aiLink, appleLink, mailboxLink } from "@/lib/operations/impact";

export const dynamic = "force-dynamic";

function pretty(json: string | null) {
  if (!json) return null;
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminPage();
  const params = await searchParams;
  const { paymentAccount } = params;
  const types: Record<string, string> = {
    ...resourceNames,
    mailbox: "邮箱",
    payment_account: "支付账号",
    ai_account: "AI 账号",
    order: "订单",
    ticket: "工单",
    product: "商品",
    user: "用户",
    settings: "设置",
    blog: "文章",
    faq: "帮助中心",
    coupon: "优惠码",
  };
  const q = isStaging() && typeof params.q === "string" ? params.q.trim().slice(0, 128) : "";
  const type = typeof params.type === "string" && Object.hasOwn(types, params.type) ? params.type : "";
  const accountId = isStaging() && typeof paymentAccount === "string" ? paymentAccount.slice(0, 80) : "";
  const locale = await getLocale();
  const zh = getDict(locale);
  const where = accountId
    ? {
        targetType: "payment_account",
        targetId: accountId,
        action: { in: ["payment_account.bind", "payment_account.rebind", "payment_account.unbind"] },
      }
    : isStaging()
      ? {
          targetType: type || undefined,
          OR: q
            ? [
                { actorEmail: { contains: q } },
                { targetId: { contains: q } },
                { action: { contains: q } },
                {
                  action: {
                    in: Object.keys(resourceActions).filter((key) => resourceActions[key].includes(q)),
                  },
                },
              ]
            : undefined,
        }
      : undefined;
  const list = listing("/admin/audit", params, isStaging() ? await prisma.auditLog.count({ where }) : 0);
  const logs = await prisma.auditLog.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(isStaging() ? list.query : { take: 200, skip: 0 }),
  });

  if (isStaging()) {
    function record(kind: string, id: string) {
      if (Object.hasOwn(resourceNames, kind)) return resourceUrl(kind as ResourceKind, id);
      if (kind === "mailbox") return mailboxLink(id);
      if (kind === "payment_account") return appleLink(id);
      if (kind === "ai_account") return aiLink(id);
      if (["user", "ticket", "order"].includes(kind)) return "/admin/" + kind + "s/" + encodeURIComponent(id);
      return "";
    }
    return (
      <div className="stack">
        <div className="ops-heading">
          <h1 className="page-title">
            {accountId ? zh.admin.paymentAccounts.bindingHistory : zh.admin.audit}
          </h1>
          {accountId && (
            <Link className="text-link" href={"/admin/payment-accounts/" + encodeURIComponent(accountId)}>
              {zh.admin.paymentAccounts.accountDetails}
            </Link>
          )}
        </div>
        {!accountId && (
          <form className="ops-box ops-filter" method="get" key={q + type}>
            <input
              className="input"
              type="search"
              name="q"
              aria-label="搜索日志"
              defaultValue={q}
              placeholder="搜索操作人、事件或记录 ID"
            />
            <select aria-label="日志类型" className="input" name="type" defaultValue={type}>
              <option value="">全部类型</option>
              {Object.entries(types).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
            <button className="btn btn-primary" type="submit">
              {zh.admin.searchAction}
            </button>
            <Link className="text-link" href="/admin/audit">
              重置
            </Link>
          </form>
        )}
        <ResultList locale={locale} list={list} empty={zh.admin.auditEmpty}>
          {logs.map((log) => {
            const href = record(log.targetType, log.targetId);
            return (
              <details key={log.id} className="ops-audit">
                <summary>
                  <span>{types[log.targetType] ?? log.targetType}</span>
                  <strong>{resourceActions[log.action] ?? log.action}</strong>
                  <span>{log.actorEmail}</span>
                  <time>{formatShanghai(log.createdAt, locale)}</time>
                </summary>
                <div className="ops-padded stack">
                  <div className="ops-spread">
                    <span className="muted">
                      {log.action} · {log.targetId}
                    </span>
                    {href && (
                      <Link href={href} className="text-link">
                        查看关联记录 ›
                      </Link>
                    )}
                  </div>
                  {log.note && <p>{log.note}</p>}
                  {log.beforeJson && (
                    <div>
                      {zh.admin.before}
                      <pre className="audit-json">{pretty(log.beforeJson)}</pre>
                    </div>
                  )}
                  {log.afterJson && (
                    <div>
                      {zh.admin.after}
                      <pre className="audit-json">{pretty(log.afterJson)}</pre>
                    </div>
                  )}
                </div>
              </details>
            );
          })}
        </ResultList>
      </div>
    );
  }

  return (
    <div className="stack">
      {accountId && (
        <Link href={`/admin/payment-accounts/${encodeURIComponent(accountId)}`} className="text-link">
          {zh.admin.paymentAccounts.accountDetails}
        </Link>
      )}
      <h1 className="page-title">{accountId ? zh.admin.paymentAccounts.bindingHistory : zh.admin.audit}</h1>
      {!logs.length && <p className="muted">{zh.admin.auditEmpty}</p>}
      {logs.map((log) => (
        <article key={log.id} className="card" style={{ padding: "0.95rem 1rem" }}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong>{log.action}</strong>
            <span className="muted">{formatShanghai(log.createdAt, locale)}</span>
          </div>
          <div className="muted">
            {zh.admin.actor} {log.actorEmail} · {zh.admin.target} {log.targetType}/{log.targetId}
          </div>
          {log.note && <p style={{ margin: "0.45rem 0 0" }}>{log.note}</p>}
          {pretty(log.beforeJson) && (
            <>
              <div className="label">{zh.admin.before}</div>
              <pre className="audit-json">{pretty(log.beforeJson)}</pre>
            </>
          )}
          {pretty(log.afterJson) && (
            <>
              <div className="label">{zh.admin.after}</div>
              <pre className="audit-json">{pretty(log.afterJson)}</pre>
            </>
          )}
        </article>
      ))}
    </div>
  );
}
