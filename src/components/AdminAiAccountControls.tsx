"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useDict } from "@/components/LocaleProvider";
import type { AiAccountCheckStatus, AiAccountStockStatus } from "@/lib/ai-accounts";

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

export function AdminAiAccountCreate({ platforms }: { platforms: string[] }) {
  const t = useDict();
  const messages = t.admin.aiAccounts;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSaved(false);
    const form = event.currentTarget;
    const fields = new FormData(form);
    try {
      await saveAccount("/api/admin/ai-accounts", "POST", {
        platform: fields.get("platform"),
        accountRef: fields.get("accountRef"),
      }, t.admin.actionFailed);
      form.reset();
      setSaved(true);
      router.refresh();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t.common.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card filter-bar ai-account-create" onSubmit={submit} aria-label={messages.newAccount}>
      <div>
        <label className="label" htmlFor="ai-new-platform">{messages.platform}</label>
        <input id="ai-new-platform" className="input" name="platform" list="ai-platform-options" maxLength={60} required />
        <datalist id="ai-platform-options">
          {platforms.map((platform) => <option key={platform} value={platform} />)}
        </datalist>
      </div>
      <div>
        <label className="label" htmlFor="ai-new-reference">{messages.accountRef}</label>
        <input
          id="ai-new-reference" className="input" name="accountRef" placeholder={messages.refPlaceholder}
          autoComplete="off" maxLength={180} required
        />
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>{messages.newAccount}</button>
      {error && <p className="ai-account-feedback" role="alert">{error}</p>}
      {saved && <p className="ai-account-feedback" role="status">{t.common.saved}</p>}
    </form>
  );
}

type AccountStatus = {
  id: string;
  stockStatus: AiAccountStockStatus;
  checkStatus: AiAccountCheckStatus;
};

export function AdminAiAccountActions({ account }: { account: AccountStatus }) {
  const t = useDict();
  const messages = t.admin.aiAccounts;
  const router = useRouter();
  const [draft, setDraft] = useState<AiAccountCheckStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function update(change: { stockStatus: AiAccountStockStatus } | { checkStatus: AiAccountCheckStatus }) {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await saveAccount("/api/admin/ai-accounts/" + account.id, "PATCH", change, t.admin.actionFailed);
      setDraft(null);
      setSaved(true);
      router.refresh();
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
          onSubmit={(event) => {
            event.preventDefault();
            void update({ checkStatus: draft ?? account.checkStatus });
          }}
        >
          <div>
            <label htmlFor={statusId} className="label">{messages.check}</label>
            <select
              id={statusId} className="input" disabled={busy} value={draft ?? account.checkStatus}
              onChange={(event) => setDraft(event.target.value as AiAccountCheckStatus)}
            >
              {Object.entries(messages.checkStatus).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </div>
          <button type="submit" className="btn btn-secondary" disabled={busy}>{messages.saveCheck}</button>
        </form>
      )}
      <button
        type="button" className="btn btn-secondary" disabled={busy}
        onClick={() => void update({ stockStatus: inStock ? "SOLD" : "IN_STOCK" })}
      >
        {inStock ? messages.markSold : messages.restock}
      </button>
      {error && <p className="ai-account-feedback" role="alert">{error}</p>}
      {saved && <p className="ai-account-feedback" role="status">{t.common.saved}</p>}
    </div>
  );
}
