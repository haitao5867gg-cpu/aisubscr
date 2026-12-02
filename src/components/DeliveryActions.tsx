"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useDict } from "@/components/LocaleProvider";
import { useClientReady } from "./useClientReady";

const checkNames = ["login", "plan", "use"] as const;

export function DeliveryActions({ orderId, mode, version, demo }: {
  orderId: string;
  mode: "demo" | "confirm";
  version: number;
  demo: boolean;
}) {
  const t = useDict();
  const router = useRouter();
  const ready = useClientReady();
  const [working, setWorking] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [checks, setChecks] = useState({ login: false, plan: false, use: false });
  const [error, setError] = useState("");
  const valid = checkNames.every((name) => checks[name]);
  const busy = working || refreshing;
  const labels = demo ? t.delivery.demoChecks : t.delivery.checks;

  async function submit() {
    if (!ready || busy || (mode === "confirm" && !valid)) return;
    setWorking(true);
    setError("");
    try {
      const response = await fetch("/api/orders/" + encodeURIComponent(orderId) + "/delivery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "demo" ? { action: "demo" } : { action: "confirm", version, checks }),
        signal: AbortSignal.timeout(12_000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || t.common.requestFailed);
        return;
      }
      refresh(() => router.refresh());
    } catch {
      setError(t.common.requestFailed);
    } finally {
      setWorking(false);
    }
  }

  return (
    <div className="stack">
      {mode === "confirm" && (
        <fieldset className="delivery-checklist" disabled={!ready || busy}>
          <legend>{t.delivery.checklist}</legend>
          {checkNames.map((name) => (
            <label key={name}>
              <input
                type="checkbox"
                checked={checks[name]}
                onChange={(event) => setChecks({ ...checks, [name]: event.target.checked })}
              />
              <span>{labels[name]}</span>
            </label>
          ))}
        </fieldset>
      )}
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <button
        className="btn btn-primary"
        disabled={!ready || busy || (mode === "confirm" && !valid)}
        type="button"
        onClick={submit}
      >
        {busy ? t.common.loading : mode === "demo" ? t.delivery.demoAction : t.delivery.confirmAction}
      </button>
    </div>
  );
}
