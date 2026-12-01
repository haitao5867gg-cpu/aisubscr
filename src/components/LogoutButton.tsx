"use client";

import { useState } from "react";
import { useDict } from "@/components/LocaleProvider";

export function LogoutButton({ compact = false }: { compact?: boolean }) {
  const t = useDict();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function logout() {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        setError(true);
        return;
      }
      window.location.assign("/");
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={compact ? "btn btn-ghost" : "btn btn-secondary"}
        onClick={logout}
        disabled={busy}
      >
        {busy ? t.common.loading : t.nav.logout}
      </button>
      {error && <span className="logout-error" role="alert">{t.common.requestFailed}</span>}
    </>
  );
}
