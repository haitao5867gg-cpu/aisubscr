"use client";

import Link from "next/link";
import { useStoreRefresh } from "./StoreFields";
import { useState, useTransition, type FormEvent } from "react";
import { paymentAccountRequest } from "@/lib/payment-account-client";
import type { PaymentBindingCandidate, PaymentBindingService } from "@/lib/payment-accounts";
import { useDict } from "./LocaleProvider";

export function PaymentAccountBindingControl({
  accountId,
  service,
  current: initial,
}: {
  accountId: string;
  service: PaymentBindingService;
  current?: PaymentBindingCandidate;
}) {
  const t = useDict();
  const m = t.admin.paymentAccounts;
  const refreshStore = useStoreRefresh();
  // The parent keys each slot by its bound ID. Reflect the confirmed PUT here
  // while the fresh server tree invalidates the inventory and audit views.
  const [current, setCurrent] = useState(initial);
  const [candidates, setCandidates] = useState<PaymentBindingCandidate[] | null>(null);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, refresh] = useTransition();
  const disabled = busy || refreshing;
  const endpoint = `/api/admin/payment-accounts/${accountId}/bindings`;

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get("q") ?? "");
    setSelected("");
    setCandidates(null);
    setError("");
    setBusy(true);
    try {
      const query = new URLSearchParams({ service, q });
      const response = await paymentAccountRequest(`${endpoint}?${query}`, t.admin.actionFailed);
      setCandidates((await response.json()).candidates);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.admin.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  async function bind(id: string | null) {
    setError("");
    setBusy(true);
    try {
      await paymentAccountRequest(endpoint, t.admin.actionFailed, "PUT", {
        service,
        aiAccountId: id,
        expectedAiAccountId: current?.id ?? null,
      });
      setCurrent(id ? candidates?.find((candidate) => candidate.id === id) : undefined);
      setCandidates(null);
      setSelected("");
      refresh(() => refreshStore());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.admin.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card form-card stack" aria-label={m.services[service]}>
      <div className="row payment-account-heading">
        <h3>{m.services[service]}</h3>
        {current && (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={disabled}
            onClick={() => {
              if (window.confirm(m.unbind + " · " + current.accountRef + "?")) void bind(null);
            }}
          >
            {m.unbind}
          </button>
        )}
      </div>
      {current ? (
        <Link
          className="text-link payment-account-reference"
          href={
            "/admin/ai-accounts?" + new URLSearchParams({ q: current.accountRef, platform: current.platform })
          }
        >
          {current.accountRef}
        </Link>
      ) : (
        <p className="muted">{m.unbound}</p>
      )}
      <form onSubmit={search}>
        <label className="label" htmlFor={`binding-search-${service}`}>
          {m.searchAi}
        </label>
        <div className="row payment-account-search">
          <input className="input" id={`binding-search-${service}`} type="search" name="q" maxLength={180} />
          <button className="btn btn-secondary" type="submit" disabled={disabled}>
            {t.admin.searchAction}
          </button>
        </div>
      </form>
      {candidates?.length === 0 && (
        <p className="muted" role="status">
          {m.noCandidates}
        </p>
      )}
      {candidates && candidates.length > 0 && (
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (selected) void bind(selected);
          }}
        >
          <label className="label">
            {m.selectAi}
            <select
              className="input"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              required
            >
              <option value="">{m.selectAi}</option>
              {candidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.accountRef} · {candidate.platform}
                </option>
              ))}
            </select>
          </label>
          <div>
            <button className="btn btn-primary" type="submit" disabled={disabled || !selected}>
              {current ? m.rebind : m.bind}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="alert alert-error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
