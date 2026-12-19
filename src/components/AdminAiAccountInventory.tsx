"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { AdminAiAccountInventoryData } from "@/lib/admin-ai-account-inventory";
import { formatShanghai } from "@/lib/admin-stats";
import { AdminAiAccountActions, AdminAiAccountCreate } from "./AdminAiAccountControls";
import { useDict, useLocale } from "./LocaleProvider";
import { PaginationControls } from "./PaginationControls";
import { AiConsole } from "./admin/AiConsole";

export function AdminAiAccountInventory({ initial }: { initial: AdminAiAccountInventoryData }) {
  const t = useDict();
  const locale = useLocale();
  const messages = t.admin.aiAccounts;
  const [inventory, setInventory] = useState(initial);
  const latestRequest = useRef(0);
  const {
    platform, stockFilter, checkFilter, query, platforms, products, accounts, page,
    previousHref, nextHref, checkerEnabled,
  } = inventory;

  async function refreshInventory() {
    const request = ++latestRequest.current;
    const response = await fetch("/api/admin/ai-accounts?" + initial.requestQuery, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load the account inventory");
    const data: AdminAiAccountInventoryData = await response.json();
    if (request === latestRequest.current) setInventory(data);
  }

  if(inventory.staging) return <AiConsole data={inventory} refresh={refreshInventory}/>;
  return (
    <div className="stack">
      <header className="row ai-account-heading">
        <h1 className="page-title">{messages.title}</h1>
        <div className="stack">
          <span className="muted">{checkerEnabled ? messages.integrationEnabled : messages.integrationDisabled}</span>
          <a className="text-link" href="/ai-account-check.openapi.json">{messages.integration}</a>
        </div>
      </header>
      {platforms.length > 0 && (
        <div className="ai-platform-summary">
          {platforms.map(([key, stats]) => (
            <section key={key} className="card ai-platform-card">
              <h2>{stats.platform}</h2>
              <dl>
                <div><dt>{messages.stockStatus.IN_STOCK}</dt><dd>{stats.IN_STOCK}</dd></div>
                <div><dt>{messages.ready}</dt><dd>{stats.ACTIVE}</dd></div>
                <div><dt>{messages.waiting}</dt><dd>{stats.UNKNOWN}</dd></div>
                <div><dt>{messages.blocked}</dt><dd>{stats.BANNED}</dd></div>
                <div><dt>{messages.reserveStatus}</dt><dd>{stats.RESERVED}</dd></div>
                <div><dt>{messages.stockStatus.SOLD}</dt><dd>{stats.SOLD}</dd></div>
              </dl>
            </section>
          ))}
        </div>
      )}
      <AdminAiAccountCreate mailboxes={inventory.mailboxOptions} platforms={platforms.map(([, item]) => item.platform)} products={products} onSaved={refreshInventory} />

      <form className="card filter-bar ai-account-filters" method="get">
        <div>
          <label className="label" htmlFor="ai-list-platform">{messages.platform}</label>
          <select className="input" id="ai-list-platform" name="platform" defaultValue={platform}>
            <option value="">{messages.allPlatforms}</option>
            {platforms.map(([key, item]) => <option key={key} value={key}>{item.platform}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ai-list-stock">{messages.stock}</label>
          <select className="input" id="ai-list-stock" name="stock" defaultValue={stockFilter}>
            <option value="">{messages.allStock}</option>
            <option value="RESERVED">{messages.reserveStatus}</option>
            {Object.entries(messages.stockStatus).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ai-list-check">{messages.check}</label>
          <select className="input" id="ai-list-check" name="check" defaultValue={checkFilter}>
            <option value="">{messages.allChecks}</option>
            {Object.entries(messages.checkStatus).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ai-list-reference">{messages.filterRef}</label>
          <input id="ai-list-reference" className="input" name="q" defaultValue={query} maxLength={180} />
        </div>
        <button className="btn btn-primary" type="submit">{t.admin.searchAction}</button>
      </form>

      {!accounts.length && <p className="muted">{t.admin.empty}</p>}
      {accounts.map((account) => {
        const { stockStatus, checkStatus } = account;
        const paymentAccount = account.paymentAccount;
        const paymentMessages = t.admin.paymentAccounts;
        return (
          <article key={account.id} className="card ai-account-row" aria-label={account.accountRef}>
            <div className="ai-account-identity">
              <h2>{account.accountRef}</h2>
              {account.mailboxId && <Link className="text-link" href={"/admin/mailboxes?item="+account.mailboxId}>查看邮箱</Link>}
              <div className="row">
                <span className="muted">{account.platform}</span>
                <span className="badge badge-example">{stockStatus === "IN_STOCK" && account.orderItemId ? messages.reserveStatus : messages.stockStatus[stockStatus]}</span>
                <span className={"badge " + (checkStatus === "ACTIVE" ? "badge-paid" : checkStatus === "BANNED" ? "badge-failed" : "badge-example")}>
                  {messages.checkStatus[checkStatus]}
                </span>
              </div>
              {(account.product || account.orderItem) && (
                <div className="row">
                  {account.product && <span className="muted">{account.product.name}</span>}
                  {account.orderItem && <a className="text-link" href={"/admin/orders/" + account.orderItem.orderId}>{t.admin.orders}</a>}
                </div>
              )}
              {paymentAccount && (
                <div className="row">
                  <span className="muted">{paymentMessages.paymentAccount}</span>
                  <Link className="text-link payment-account-reference" href={`/admin/payment-accounts/${paymentAccount.id}`}>
                    {paymentAccount.provider === "APPLE" ? paymentMessages.providers.APPLE : paymentMessages.providers.GOOGLE} · {paymentAccount.email}
                  </Link>
                </div>
              )}
              <p className="muted">
                {account.checkedAt && account.checkSource
                  ? <>{messages.lastChecked} {formatShanghai(new Date(account.checkedAt), locale)} · {account.checkSource === "TOOL" ? messages.sourceTool : messages.sourceAdmin}</>
                  : messages.neverChecked}
              </p>
            </div>
            <AdminAiAccountActions
              account={{ id: account.id, stockStatus, checkStatus, productId: account.productId, allocated: Boolean(account.orderItemId) }}
              products={products}
              onSaved={refreshInventory}
            />
          </article>
        );
      })}
      <PaginationControls
        label={messages.title}
        page={page}
        previousHref={previousHref}
        nextHref={nextHref}
        labels={t.storefront}
      />
    </div>
  );
}
