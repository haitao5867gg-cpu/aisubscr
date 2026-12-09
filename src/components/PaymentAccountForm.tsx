"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { paymentAccountRequest } from "@/lib/payment-account-client";
import type { PaymentAccountDetails } from "@/lib/payment-accounts";
import { useDict } from "./LocaleProvider";

export function PaymentAccountForm({ account }: { account?: PaymentAccountDetails }) {
  const t = useDict();
  const m = t.admin.paymentAccounts;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [visiblePassword, setVisiblePassword] = useState("");
  const [revealing, setRevealing] = useState(false);
  const [refreshing, refresh] = useTransition();
  const registrationDateRef = useRef<HTMLInputElement>(null);
  const registrationTimeRef = useRef<HTMLInputElement>(null);
  const [date, time] = account?.registeredAt?.split("T") ?? [];
  const path = account ? `/api/admin/payment-accounts/${account.id}` : "/api/admin/payment-accounts";

  useEffect(() => {
    const dateInput = registrationDateRef.current;
    const timeInput = registrationTimeRef.current;
    if (account || !dateInput || !timeInput || dateInput.value || timeInput.value) return;

    // Both inputs use the browser's local date and time without a UTC offset.
    const now = new Date();
    const localTime = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString();
    dateInput.value = localTime.slice(0, 10);
    timeInput.value = localTime.slice(11, 16);
  }, [account]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (key: string) => String(data.get(key) ?? "");
    const optional = (key: string) => text(key).trim() || null;
    const registrationDate = text("registrationDate");
    const registrationTime = text("registrationTime");
    const password = text("password");
    setError("");
    setMessage("");
    setVisiblePassword("");
    if (registrationTime && !registrationDate) {
      setError(m.registrationDateRequired);
      return;
    }

    setBusy(true);
    try {
      const response = await paymentAccountRequest(path, t.admin.actionFailed, account ? "PATCH" : "POST", {
        provider: text("provider"),
        email: text("email"),
        status: text("status"),
        region: optional("region"),
        registeredAt: registrationTime ? `${registrationDate}T${registrationTime}` : registrationDate || null,
        balance: optional("balance"),
        currency: optional("currency"),
        note: optional("note"),
        password: !account || password ? password : undefined,
        expectedUpdatedAt: account?.updatedAt,
      });
      const passwordField = form.elements.namedItem("password");
      if (passwordField instanceof HTMLInputElement) passwordField.value = "";
      if (account) {
        setMessage(t.common.saved);
        refresh(() => router.refresh());
      } else {
        const { id } = await response.json();
        router.push(`/admin/payment-accounts/${id}`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.admin.actionFailed);
    } finally {
      setBusy(false);
    }
  }

  async function reveal() {
    if (!account) return;
    if (visiblePassword) {
      setVisiblePassword("");
      return;
    }
    setRevealing(true);
    setError("");
    try {
      const response = await paymentAccountRequest(`/api/admin/payment-accounts/${account.id}/password`, t.admin.actionFailed, "POST");
      setVisiblePassword((await response.json()).password);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t.admin.actionFailed);
    } finally {
      setRevealing(false);
    }
  }

  return (
    <form className="card form-card stack" aria-label={account ? m.accountDetails : m.newAccount} method="post" onSubmit={save}>
      <div className="payment-account-fields">
        <label className="label">
          {m.provider}
          <select className="input" name="provider" defaultValue={account?.provider ?? "APPLE"}>
            {Object.entries(m.providers).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label className="label">
          {m.statusLabel}
          <select className="input" name="status" defaultValue={account?.status ?? "UNKNOWN"}>
            {Object.entries(m.statuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label className="label">
          {m.email}
          <input className="input" type="email" name="email" defaultValue={account?.email} autoComplete="off" maxLength={254} required />
        </label>
        <label className="label">
          {m.region}
          <input className="input" name="region" defaultValue={account?.region ?? ""} maxLength={80} />
        </label>
        <label className="label">
          {m.balance}
          <input className="input" name="balance" inputMode="decimal" defaultValue={account?.balance ?? ""} maxLength={17} />
        </label>
        <label className="label">
          {m.currency}
          <input className="input" name="currency" defaultValue={account?.currency ?? ""} pattern="[A-Za-z]{3}" maxLength={3} />
        </label>
      </div>
      <fieldset className="payment-account-registration payment-account-fields">
        <legend>{m.registration}</legend>
        <label className="label">
          {m.registrationDate}
          <input ref={registrationDateRef} className="input" type="date" name="registrationDate" defaultValue={date} max="9999-12-31" />
        </label>
        <label className="label">
          {m.registrationTime}
          <input ref={registrationTimeRef} className="input" type="time" name="registrationTime" defaultValue={time} />
        </label>
      </fieldset>
      <label className="label">
        {m.note}
        <textarea className="input textarea" name="note" defaultValue={account?.note ?? ""} rows={2} maxLength={1000} />
      </label>
      <label className="label">
        {account ? m.newPassword : m.password}
        <input
          className="input" type="password" name="password" autoComplete="new-password" maxLength={512}
          placeholder={account ? m.keepPassword : undefined} required={!account}
        />
      </label>
      <div className="row">
        <button className="btn btn-primary" type="submit" disabled={busy || revealing || refreshing}>{t.admin.save}</button>
        {account && (
          <button className="btn btn-secondary" type="button" disabled={busy || revealing || refreshing} onClick={reveal}>
            {visiblePassword ? m.hidePassword : m.showPassword}
          </button>
        )}
      </div>
      {visiblePassword && <code className="payment-account-secret">{visiblePassword}</code>}
      {message && <p className="muted" role="status">{message}</p>}
      {error && <p className="alert alert-error" role="alert">{error}</p>}
    </form>
  );
}
