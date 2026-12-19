"use client";

import { useState, type FormEvent } from "react";
import { serviceFor } from "@/lib/mailbox-service";
import { useDict } from "@/components/LocaleProvider";
import { useClientReady } from "./useClientReady";
import type { AiAccountCheckStatus, AiAccountStockStatus } from "@/lib/ai-accounts";
import { RegistrationField } from "./admin/Registration";

async function saveAccount(path: string, method: "POST" | "PATCH", body: object, fallback: string) {
  const response = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const json = await response.json().catch(() => null);
    throw new Error(typeof json?.error === "string" ? json.error : fallback);
  }
}

type StockProduct = { id: string; name: string };

export function AdminAiAccountCreate({
  mailboxes,
  platforms,
  products,
  onSaved,
  staging = false,
}: {
  staging?: boolean;
  mailboxes: { email: string; accounts: { mailboxService: string | null }[] }[];
  platforms: string[];
  products: StockProduct[];
  onSaved: () => Promise<void>;
}) {
  const t = useDict();
  const messages = t.admin.aiAccounts;
  const [platform, setPlatform] = useState("");
  const service = serviceFor(platform);
  const ready = useClientReady();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    const form = event.currentTarget;
    const fields = new FormData(form);
    try {
      await saveAccount(
        "/api/admin/ai-accounts",
        "POST",
        {
          platform: fields.get("platform"),
          accountRef: fields.get("accountRef"),
          productId: fields.get("productId") || null,
          ...(staging
            ? {
                registrationIpId: fields.get("registrationIpId") || null,
                subscriptionStartsOn: fields.get("subscriptionStartsOn") || null,
                subscriptionEndsOn: fields.get("subscriptionEndsOn") || null,
              }
            : {}),
        },
        t.admin.actionFailed,
      );
      form.reset();
      setPlatform("");
      setSaved(true);
      await onSaved().catch(() => setError(t.admin.actionRefreshFailed));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t.common.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="card filter-bar ai-account-create"
      onSubmit={submit}
      method="post"
      aria-label={messages.newAccount}
    >
      <div>
        <label className="label" htmlFor="ai-new-platform">
          {messages.platform}
        </label>
        <input
          id="ai-new-platform"
          className="input"
          name="platform"
          onChange={(e) => setPlatform(e.target.value)}
          list="ai-platform-options"
          maxLength={60}
          required
        />
        <datalist id="ai-platform-options">
          {platforms.map((platform) => (
            <option key={platform} value={platform} />
          ))}
        </datalist>
      </div>
      <div>
        <label className="label" htmlFor="ai-new-reference">
          {messages.accountRef}
        </label>
        <input
          list={service ? "free-mailboxes" : undefined}
          id="ai-new-reference"
          className="input"
          name="accountRef"
          placeholder={messages.refPlaceholder}
          autoComplete="off"
          maxLength={180}
          required
        />
      </div>
      {service && (
        <datalist id="free-mailboxes">
          {mailboxes
            .filter((m) => !m.accounts.some((a) => a.mailboxService === service))
            .map((m) => (
              <option key={m.email} value={m.email} />
            ))}
        </datalist>
      )}
      {staging && <RegistrationField />}
      {products.length > 0 && (
        <label className="label">
          {messages.linkedProduct}
          <select className="input" name="productId">
            <option value="">{messages.noProduct}</option>
            {products.map((product) => (
              <option key={product.id} value={product.id}>
                {product.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {staging && (
        <>
          <label className="label">
            订阅开通日
            <input type="date" name="subscriptionStartsOn" className="input" />
          </label>
          <label className="label">
            平台订阅到期日
            <input type="date" name="subscriptionEndsOn" className="input" />
          </label>
        </>
      )}
      <button type="submit" className="btn btn-primary" disabled={!ready || busy}>
        {messages.newAccount}
      </button>
      {error && (
        <p className="ai-account-feedback" role="alert">
          {error}
        </p>
      )}
      {saved && (
        <p className="ai-account-feedback" role="status">
          {t.common.saved}
        </p>
      )}
    </form>
  );
}

type AccountStatus = {
  id: string;
  stockStatus: AiAccountStockStatus;
  checkStatus: AiAccountCheckStatus;
  productId: string | null;
  allocated: boolean;
  mailboxLinked?: boolean;
};

export function AdminAiAccountActions({
  account,
  products,
  onSaved,
}: {
  account: AccountStatus;
  products: StockProduct[];
  onSaved: () => Promise<void>;
}) {
  const t = useDict();
  const messages = t.admin.aiAccounts;
  const ready = useClientReady();
  const [draft, setDraft] = useState<AiAccountCheckStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function update(
    change:
      | { stockStatus: AiAccountStockStatus }
      | { checkStatus: AiAccountCheckStatus }
      | { productId: string | null },
  ) {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await saveAccount("/api/admin/ai-accounts/" + account.id, "PATCH", change, t.admin.actionFailed);
      setDraft(null);
      setSaved(true);
      await onSaved().catch(() => setError(t.admin.actionRefreshFailed));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t.common.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  const inStock = account.stockStatus === "IN_STOCK";
  const statusId = "check-status-" + account.id;
  return (
    <div className="ai-account-actions">
      {inStock && (
        <form
          className="ai-account-check"
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            void update({ checkStatus: draft ?? account.checkStatus });
          }}
        >
          <div>
            <label htmlFor={statusId} className="label">
              {messages.check}
            </label>
            <select
              id={statusId}
              className="input"
              disabled={!ready || busy}
              value={draft ?? account.checkStatus}
              onChange={(event) => setDraft(event.target.value as AiAccountCheckStatus)}
            >
              {Object.entries(messages.checkStatus).map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-secondary" disabled={!ready || busy}>
            {messages.saveCheck}
          </button>
        </form>
      )}
      {inStock && !account.allocated && products.length > 0 && (
        <form
          className="ai-account-check"
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            const value = new FormData(event.currentTarget).get("productId");
            void update({ productId: typeof value === "string" ? value || null : null });
          }}
        >
          <label className="label">
            {messages.linkedProduct}
            <select
              key={account.productId ?? ""}
              className="input"
              name="productId"
              defaultValue={account.productId ?? ""}
            >
              <option value="">{messages.noProduct}</option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn btn-secondary" disabled={!ready || busy}>
            {messages.saveProduct}
          </button>
        </form>
      )}
      {!account.allocated && !account.mailboxLinked && (
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!ready || busy}
          onClick={() => void update({ stockStatus: inStock ? "SOLD" : "IN_STOCK" })}
        >
          {inStock ? messages.markSold : messages.restock}
        </button>
      )}
      {error && (
        <p className="ai-account-feedback" role="alert">
          {error}
        </p>
      )}
      {saved && (
        <p className="ai-account-feedback" role="status">
          {t.common.saved}
        </p>
      )}
    </div>
  );
}
