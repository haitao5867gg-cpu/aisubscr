"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDict } from "@/components/LocaleProvider";
import { useClientReady } from "./useClientReady";
import { normalizeEmail } from "@/lib/email";

export function ChangeEmailForm({ currentEmail }: { currentEmail: string }) {
  const t = useDict();
  const ready = useClientReady();
  const router = useRouter();
  const errorId = useId();
  const emailInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pendingEmail, setPendingEmail] = useState("");
  const [error, setError] = useState("");
  const [invalidField, setInvalidField] = useState<"email" | "code" | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function sendCode() {
    if (!ready || busy) return;
    setError("");
    setInvalidField(null);
    setMessage("");
    const target = pendingEmail || normalizeEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setError(t.auth.emailInvalid);
      setInvalidField("email");
      emailInput.current?.focus();
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/account/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: target }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data.error === "string" && data.error ? data.error : t.auth.sendFailed);
        return;
      }
      const address = normalizeEmail(typeof data.email === "string" && data.email ? data.email : target);
      setEmail(address);
      setPendingEmail(address);
      setCode("");
      setMessage(typeof data.message === "string" && data.message ? data.message : t.security.emailCodeSent.replace("{email}", address));
    } catch {
      setError(t.auth.sendFailed);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!ready || busy) return;
    if (!pendingEmail) {
      await sendCode();
      return;
    }

    setError("");
    setInvalidField(null);
    setMessage("");
    if (!/^\d{6}$/.test(code.trim())) {
      setError(t.auth.invalidCode);
      setInvalidField("code");
      codeInput.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/account/email/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: pendingEmail, code: code.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data.error === "string" && data.error ? data.error : t.auth.invalidCode);
        return;
      }
      setMessage(typeof data.message === "string" && data.message ? data.message : t.security.emailChanged);
      setCode("");
      setPendingEmail("");
      setEmail("");
      router.refresh();
    } catch {
      setError(t.common.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  function editEmail() {
    setPendingEmail("");
    setCode("");
    setError("");
    setInvalidField(null);
    setMessage("");
    emailInput.current?.focus();
  }

  return (
    <form method="post" className="card stack form-card" noValidate aria-busy={!ready || busy} onSubmit={submit}>
      <h2>{t.security.changeEmail}</h2>
      <p className="muted" style={{ margin: 0 }}>{t.security.changeEmailLead}</p>
      <p className="muted" style={{ margin: 0 }}>{t.security.currentEmail} {currentEmail}</p>
      <div>
        <label className="label" htmlFor="new-email">{t.security.newEmail}</label>
        <input
          id="new-email"
          name="new-email"
          className="input"
          type="email"
          autoComplete="email"
          required
          ref={emailInput}
          readOnly={Boolean(pendingEmail)}
          disabled={busy}
          aria-invalid={invalidField === "email" || undefined}
          aria-describedby={invalidField === "email" ? errorId : undefined}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        {pendingEmail && (
          <button className="btn btn-ghost auth-reset-secondary" type="button" disabled={busy} onClick={editEmail}>
            {t.security.editTargetEmail}
          </button>
        )}
      </div>
      {pendingEmail && (
        <div>
          <label className="label" htmlFor="email-code">{t.auth.code}</label>
          <input
            id="email-code"
            name="code"
            className="input"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            maxLength={6}
            ref={codeInput}
            disabled={busy}
            aria-invalid={invalidField === "code" || undefined}
            aria-describedby={invalidField === "code" ? errorId : undefined}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </div>
      )}
      {error && <div id={errorId} className="alert alert-danger" role="alert">{error}</div>}
      {message && <div className="alert alert-info" role="status">{message}</div>}
      <button className="btn btn-primary" type="submit" disabled={!ready || busy}>
        {busy ? t.common.loading : pendingEmail ? t.security.confirmEmail : t.security.sendEmailCode}
      </button>
      {pendingEmail && (
        <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => void sendCode()}>
          {t.auth.resendCode}
        </button>
      )}
    </form>
  );
}
