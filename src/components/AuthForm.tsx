"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { useDict } from "@/components/LocaleProvider";
import { useClientReady } from "./useClientReady";
import { accountReturnPath } from "@/lib/account-return";
import { PasswordInput } from "./PasswordInput";

type Field = "email" | "password" | "totp";
type FormError = { message: string; field?: Field };

export function AuthForm({
  mode,
  next = "/",
  initialEmail = "",
}: {
  mode: "login" | "register";
  next?: string;
  initialEmail?: string;
}) {
  const t = useDict();
  const ready = useClientReady();
  const errorId = useId();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [totp, setTotp] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  const [loading, setLoading] = useState(false);
  const destination = accountReturnPath(next);

  function fieldError(field: Field, message: string) {
    setError({ field, message });
    if (field === "email") emailRef.current?.focus();
    if (field === "password") passwordRef.current?.focus();
  }

  function fieldAttributes(field: Field) {
    return {
      "aria-invalid": error?.field === field || undefined,
      "aria-describedby": error?.field === field ? errorId : undefined,
    };
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!ready || loading) return;
    setError(null);
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      fieldError("email", t.auth.emailInvalid);
      return;
    }
    if (!password) {
      fieldError("password", t.common.fieldRequired);
      return;
    }
    if (mode === "register" && password.length < 6) {
      fieldError("password", t.auth.passwordShort);
      return;
    }

    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const credentials = mode === "login"
        ? { email: trimmed, password, ...(needsTotp ? { totp: totp.trim() } : {}) }
        : { email: trimmed, password, name };
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
      });
      const data = await response.json().catch(() => ({}));

      if (data.totpRequired) {
        setNeedsTotp(true);
        setError({ field: "totp", message: typeof data.error === "string" ? data.error : t.auth.totpPrompt });
        return;
      }
      if (!response.ok) {
        setError({ message: typeof data.error === "string" && data.error ? data.error : t.common.requestFailed });
        return;
      }

      window.location.assign(destination);
    } catch {
      setError({ message: t.common.requestFailed });
    } finally {
      setLoading(false);
    }
  }

  return (
    <form method="post" onSubmit={onSubmit} noValidate aria-busy={!ready || loading} className="card stack auth-card">
      {mode === "register" && (
        <div>
          <label className="label" htmlFor="auth-name">{t.auth.nicknameOptional}</label>
          <input id="auth-name" name="name" className="input" autoComplete="nickname" value={name} onChange={(event) => setName(event.target.value)} />
        </div>
      )}
      <div>
        <label className="label" htmlFor="auth-email">{t.auth.email}</label>
        <input
          id="auth-email"
          name="email"
          className="input"
          type="email"
          autoComplete="email"
          required
          ref={emailRef}
          {...fieldAttributes("email")}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <div>
        <label className="label" htmlFor="auth-password">{t.auth.password}</label>
        <PasswordInput
          id="auth-password"
          name="password"
          className="input"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          ref={passwordRef}
          {...fieldAttributes("password")}
          minLength={mode === "register" ? 6 : undefined}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        {mode === "login" && (
          <p className="auth-forgot">
            <Link className="text-link" href={"/forgot-password?next=" + encodeURIComponent(destination)}>
              {t.auth.forgotPassword}
            </Link>
          </p>
        )}
      </div>
      {mode === "login" && needsTotp && (
        <div>
          <label className="label" htmlFor="auth-totp">{t.auth.totpCode}</label>
          <input
            id="auth-totp"
            name="totp"
            className="input"
            autoFocus
            autoComplete="one-time-code"
            autoCapitalize="off"
            spellCheck={false}
            {...fieldAttributes("totp")}
            aria-describedby={error?.field === "totp" ? errorId + " auth-totp-hint" : "auth-totp-hint"}
            value={totp}
            onChange={(event) => setTotp(event.target.value)}
          />
          <p id="auth-totp-hint" className="auth-field-hint">{t.auth.totpHint}</p>
        </div>
      )}
      {error && <div id={errorId} className="alert alert-danger" role="alert">{error.message}</div>}
      <button className="btn btn-primary" disabled={!ready || loading} type="submit">
        {loading ? t.common.loading : mode === "login" ? t.auth.loginTitle : t.auth.registerTitle}
      </button>
    </form>
  );
}
