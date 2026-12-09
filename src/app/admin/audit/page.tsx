import Link from "next/link";
import { requireAdminPage } from "@/lib/admin-page";
import { prisma } from "@/lib/db";
import { formatShanghai } from "@/lib/admin-stats";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { isStaging } from "@/lib/site";

export const dynamic = "force-dynamic";

function pretty(json: string | null) {
  if (!json) return null;
  try {
    return JSON.stringify(JSON.parse(json), null, 2);
  } catch {
    return json;
  }
}

export default async function AdminAuditPage({ searchParams }: {
  searchParams: Promise<{ paymentAccount?: string | string[] }>;
}) {
  await requireAdminPage();
  const { paymentAccount } = await searchParams;
  const accountId = isStaging() && typeof paymentAccount === "string" ? paymentAccount.slice(0, 80) : "";
  const locale = await getLocale();
  const zh = getDict(locale);
  const logs = await prisma.auditLog.findMany({
    where: accountId ? {
      targetType: "payment_account",
      targetId: accountId,
      action: { in: ["payment_account.bind", "payment_account.rebind", "payment_account.unbind"] },
    } : undefined,
    orderBy: { createdAt: "desc" },
    take: 200,
  });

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
