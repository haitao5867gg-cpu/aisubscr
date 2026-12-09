import Link from "next/link";
import { notFound } from "next/navigation";
import { PaginationControls } from "@/components/PaginationControls";
import { getDict } from "@/i18n";
import { getLocale } from "@/i18n/server";
import { requireAdminPage } from "@/lib/admin-page";
import { listPaymentAccounts } from "@/lib/payment-accounts";
import { isStaging } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function AdminPaymentAccountsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!isStaging()) notFound();
  await requireAdminPage();
  const [inventory, locale] = await Promise.all([searchParams.then(listPaymentAccounts), getLocale()]);
  const t = getDict(locale);
  const m = t.admin.paymentAccounts;

  return (
    <div className="stack">
      <header className="row payment-account-heading">
        <h1 className="page-title">{m.title}</h1>
        <Link className="btn btn-primary" href="/admin/payment-accounts/new">{m.newAccount}</Link>
      </header>
      <form className="card filter-bar ai-account-filters" method="get">
        <label className="label">
          {m.email}
          <input className="input" name="q" type="search" maxLength={254} defaultValue={inventory.query} />
        </label>
        <label className="label">
          {m.provider}
          <select className="input" name="provider" defaultValue={inventory.providerFilter ?? ""}>
            <option value="">{m.allProviders}</option>
            {Object.entries(m.providers).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label className="label">
          {m.statusLabel}
          <select className="input" name="status" defaultValue={inventory.statusFilter ?? ""}>
            <option value="">{m.allStatuses}</option>
            {Object.entries(m.statuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <button className="btn btn-primary" type="submit">{t.admin.searchAction}</button>
      </form>
      {inventory.accounts.length === 0 && <p className="muted">{t.admin.empty}</p>}
      {inventory.accounts.map((account) => (
        <article className="card payment-account-card" key={account.id} aria-label={account.email}>
          <div className="row payment-account-heading">
            <h2>{account.email}</h2>
            <div className="row">
              <span className="badge badge-example">{m.providers[account.provider]}</span>
              <span className={"badge " + (account.status === "ACTIVE" ? "badge-paid" : account.status === "ISSUE" ? "badge-failed" : "badge-example")}>
                {m.statuses[account.status]}
              </span>
            </div>
          </div>
          <dl className="payment-account-summary">
            <div><dt>{m.balance}</dt><dd>{account.balance === null ? "—" : `${account.balance} ${account.currency}`}</dd></div>
            <div><dt>{m.region}</dt><dd>{account.region ?? "—"}</dd></div>
            <div><dt>{m.registration}</dt><dd>{account.registeredAt?.replace("T", " ") ?? "—"}</dd></div>
            {(["CLAUDE", "GPT"] as const).map((service) => (
              <div key={service}>
                <dt>{m.services[service]}</dt>
                <dd>{account.bindings.find((binding) => binding.service === service)?.aiAccount.accountRef ?? m.unbound}</dd>
              </div>
            ))}
          </dl>
          <Link className="text-link" href={`/admin/payment-accounts/${account.id}`}>{m.edit}</Link>
        </article>
      ))}
      <PaginationControls
        label={m.title} page={inventory.page} previousHref={inventory.previousHref} nextHref={inventory.nextHref}
        labels={t.storefront}
      />
    </div>
  );
}
