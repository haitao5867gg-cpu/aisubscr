"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDict } from "@/components/LocaleProvider";
import { useClientReady } from "./useClientReady";
import { accountReturnPath } from "@/lib/account-return";
import { normalizeEmail } from "@/lib/email";
import { PasswordInput } from "./PasswordInput";

const REDIRECT_DELAY_MS = 1400;

function registerHref(email: string, next: string) {
  const params = new URLSearchParams({ email, next: accountReturnPath(next) });
  return "/register?" + params.toString();
}

export function ForgotPasswordForm({ next }: { next: string }) {
  const t = useDict();
  const ready = useClientReady();
  const router = useRouter();
  const redirectTimer = useRef<number | null>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<"request" | "confirm" | "done">("request");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    return () => {
      if (redirectTimer.current !== null) window.clearTimeout(redirectTimer.current);
    };
  }, []);

  async function sendCode(event?: React.FormEvent) {
    event?.preventDefault();
    if (!ready || loading || redirecting) return;
    setError("");
    setInfo("");
    const requestedEmail = normalizeEmail(email);
    if (!requestedEmail) {
      setError(t.auth.emailInvalid);
      emailInput.current?.focus();
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: requestedEmail }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(typeof data.error === "string" && data.error ? data.error : t.auth.sendFailed);
        return;
      }

      const address = normalizeEmail(typeof data.email === "string" && data.email ? data.email : requestedEmail);
      if (data.status === "not_registered") {
        setInfo(typeof data.message === "string" && data.message ? data.message : t.auth.notRegistered);
        setRedirecting(true);
        redirectTimer.current = window.setTimeout(() => router.push(registerHref(address, next)), REDIRECT_DELAY_MS);
        return;
      }
      if (data.ok === true && data.status === "sent") {
        const fallback = t.auth.codeSent.replaceAll("{email}", address);
        setEmail(address);
        setCode("");
        setInfo(typeof data.message === "string" && data.message ? data.message : fallback);
        setStep("confirm");
        return;
      }
      setError(t.auth.sendFailed);
    } catch {
      setError(t.auth.sendFailed);
    } finally {
      setLoading(false);
    }
  }

  async function reset(event: React.FormEvent) {
    event.preventDefault();
    if (!ready || loading) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof data.error === "string" && data.error ? data.error : t.auth.invalidCode);
        return;
      }
      setInfo(typeof data.message === "string" && data.message ? data.message : t.auth.resetDone);
      setPassword("");
      setStep("done");
    } catch {
      setError(t.common.requestFailed);
    } finally {
      setLoading(false);
    }
  }

  function changeEmail() {
    setStep("request");
    setCode("");
    setPassword("");
    setInfo("");
    setError("");
    emailInput.current?.focus();
  }

  if (step === "done") return <div className="alert alert-info" role="status">{info}</div>;

  return (
    <form method="post" onSubmit={step === "request" ? sendCode : reset} noValidate aria-busy={!ready || loading} className="card stack auth-card">
      <div>
        <label className="label" htmlFor="reset-email">{t.auth.email}</label>
        <input
          id="reset-email"
          name="email"
          className="input"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          ref={emailInput}
          readOnly={step === "confirm"}
          disabled={redirecting}
        />
        {step === "confirm" && (
          <button className="btn btn-ghost auth-reset-secondary" type="button" disabled={loading} onClick={changeEmail}>
            {t.auth.changeResetEmail}
          </button>
        )}
      </div>
      {step === "confirm" && (
        <>
          <div>
            <label className="label" htmlFor="reset-code">{t.auth.code}</label>
            <input
              id="reset-code"
              name="code"
              className="input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="\d{6}"
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="reset-password">{t.auth.newPassword}</label>
            <PasswordInput
              id="reset-password"
              name="new-password"
              className="input"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
        </>
      )}
      {info && <div className="alert alert-info" role="status">{info}</div>}
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <button className="btn btn-primary" disabled={!ready || loading || redirecting} type="submit">
        {loading ? t.common.loading : step === "request" ? t.auth.sendCode : t.auth.resetAction}
      </button>
      {step === "confirm" && (
        <button className="btn btn-secondary" disabled={loading} type="button" onClick={() => sendCode()}>
          {t.auth.resendCode}
        </button>
      )}
    </form>
  );
}
